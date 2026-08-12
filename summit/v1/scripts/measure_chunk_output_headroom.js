#!/usr/bin/env node
// measure_chunk_output_headroom.js — does any real source produce a chunk whose carve
// could blow the 21,000-token non-streaming ceiling?
//
// Context: the headless Decomposer's model call is NON-STREAMING, so the Anthropic SDK
// refuses any max_tokens above 21,333 (3600 * max_tokens / 128000 > 600). We set 21000.
// planChunks caps INPUT at CHUNK_MAX chars — but nothing has ever measured what a chunk
// of that size produces on the OUTPUT side. This does, from prod data, with no API calls.
//
// Method:
//   1. Read every project source from Supabase and run the REAL planChunks over it.
//   2. Establish an output-tokens-per-1k-source-chars ratio from token_usage rows for
//      the decompose turns that actually ran (architect-decompose / decompose-runner),
//      joined back to the source size that produced them.
//   3. Project each chunk's carve size = chunk_chars * ratio, and flag anything within
//      reach of 21,000.
//
// Read-only. Run: node scripts/measure_chunk_output_headroom.js
'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { createClient } = require('@supabase/supabase-js');
const { planChunks } = require('../lib/source-truncate.js');

// Updated 2026-08-12: the decompose call now STREAMS, which removes the SDK's
// non-streaming ceiling (21,333) entirely. The budget is the model's output cap.
const CEILING = 64000;          // what the runner sends as max_tokens
const HARD_CEILING = 64000;     // Haiku 4.5's output ceiling — the model this runs on

function pct(n, d) { return d ? ((100 * n) / d).toFixed(1) + '%' : 'n/a'; }

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    console.error('SUPABASE_URL / SUPABASE_SERVICE_KEY not set — run from summit/v1 with .env present.');
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false } });

  // ---- 1. Every project's source text, concatenated the way the runner sees it -------
  const { data: files, error: fErr } = await db
    .from('project_source_files')
    .select('project_id, filename, parsed_text');
  if (fErr) throw new Error(`source read failed: ${fErr.message}`);

  const byProject = new Map();
  for (const f of files || []) {
    if (typeof f.parsed_text !== 'string' || !f.parsed_text.trim()) continue;
    const cur = byProject.get(f.project_id) || [];
    cur.push(f.parsed_text);
    byProject.set(f.project_id, cur);
  }

  // ---- 2. The observed output-tokens-per-1k-chars ratio ------------------------------
  // Only the decompose turns. Each row's session -> project -> source size gives one
  // (chars in, tokens out) pair. Rows we can't attribute to a source are skipped rather
  // than guessed at.
  const { data: usage, error: uErr } = await db
    .from('token_usage')
    .select('endpoint, output_tokens, session_id, created_at')
    .in('endpoint', ['architect-decompose', 'decompose-runner', 'decompose'])
    .order('created_at', { ascending: false })
    .limit(200);
  if (uErr) throw new Error(`token_usage read failed: ${uErr.message}`);

  const sessionIds = (usage || []).map((u) => u.session_id).filter(Boolean);
  const sessionToProject = new Map();
  if (sessionIds.length) {
    const { data: sessions } = await db
      .from('sessions')
      // NOTE: public.sessions keys on `session_id`, not `id` (`id` belongs to
      // auth.sessions). Joining on `id` silently returns nothing.
      .select('session_id, project_id')
      .in('session_id', sessionIds);
    for (const s of sessions || []) sessionToProject.set(s.session_id, s.project_id);
  }

  const ratios = [];
  for (const u of usage || []) {
    const projectId = sessionToProject.get(u.session_id);
    const texts = projectId ? byProject.get(projectId) : null;
    if (!texts) continue;
    const chars = texts.join('\n\n').length;
    if (!chars || !u.output_tokens) continue;
    ratios.push({ endpoint: u.endpoint, chars, tokens: u.output_tokens, per1k: (1000 * u.output_tokens) / chars });
  }

  console.log('=== observed carves (source chars -> carve output tokens) ===');
  if (!ratios.length) {
    console.log('  none attributable — no decompose turn joins back to a stored source.');
  }
  for (const r of ratios) {
    console.log(`  ${String(r.chars).padStart(7)} chars -> ${String(r.tokens).padStart(6)} tok`
      + `  (${r.per1k.toFixed(1)} tok/1k chars)  [${r.endpoint}]`);
  }
  // Use the WORST observed ratio, not the mean: the question is whether any chunk can
  // blow the cap, and a mean would hide the densest source, which is the one that fails.
  const worstPer1k = ratios.length ? Math.max(...ratios.map((r) => r.per1k)) : null;
  console.log(`\n  worst observed density: ${worstPer1k ? worstPer1k.toFixed(1) : 'n/a'} tok/1k chars`);
  if (worstPer1k) {
    console.log(`  => a chunk stays under ${CEILING} tok while its input stays under `
      + `${Math.floor((CEILING / worstPer1k) * 1000).toLocaleString()} chars`);
  }

  // ---- 3. Chunk plan over every real source ------------------------------------------
  console.log('\n=== chunk plan over every prod source ===');
  let projects = 0;
  let biggestChunk = 0;
  const atRisk = [];
  for (const [projectId, texts] of byProject.entries()) {
    const text = texts.join('\n\n');
    const plan = planChunks(text);
    projects += 1;
    const sizes = plan.map((c) => c.end - c.start);
    const max = Math.max(...sizes);
    if (max > biggestChunk) biggestChunk = max;
    const projected = worstPer1k ? (max / 1000) * worstPer1k : null;
    if (projected && projected > CEILING * 0.8) {
      atRisk.push({ projectId, chars: text.length, chunks: plan.length, max, projected });
    }
  }
  console.log(`  ${projects} projects with source, largest single chunk = ${biggestChunk.toLocaleString()} chars`);
  if (worstPer1k) {
    const projectedWorst = (biggestChunk / 1000) * worstPer1k;
    console.log(`  worst-case projected carve = ${Math.round(projectedWorst).toLocaleString()} tokens`
      + `  (${pct(projectedWorst, CEILING)} of the ${CEILING} cap, hard ceiling ${HARD_CEILING})`);
  }
  if (atRisk.length) {
    console.log(`\n  ⚠ ${atRisk.length} project(s) project past 80% of the cap:`);
    for (const p of atRisk) {
      console.log(`    ${p.projectId}  ${p.chars.toLocaleString()} chars / ${p.chunks} chunks`
        + `  biggest chunk ${p.max.toLocaleString()} -> ~${Math.round(p.projected).toLocaleString()} tok`);
    }
  } else if (worstPer1k) {
    console.log('\n  ✅ no prod source projects past 80% of the cap at the current CHUNK_TARGET.');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
