#!/usr/bin/env node
// =====================================================================
// jev-scorer-replay.js — run stored probe sessions through the Jev scorer (#378)
// =====================================================================
// IN ONE LINE: read real sessions, score them the Jev way, print the Jev numbers
// beside the numbers the live (Aug 3) scorer stored. WRITES NOTHING to the database.
//
// USAGE
//   node scripts/jev-scorer-replay.js --session probe-v2-7a609910 [--session ...]
//   node scripts/jev-scorer-replay.js --recent 20
//   flags: --live  (real Jev; see the privacy lock below)   --out <file>
//   An id may be a prefix (Scott quotes them as "probe-v2-7a609910…").
//
// FAKE BY DEFAULT. Without --live, Jev is lib/jev.js's mock: every answer is 0.5, so
// every step lands "uncertain" and every score is 0. That run proves the PLUMBING
// (slicing, question building, schema tolerance, the comparison table) and nothing
// about scoring. Never read a fake run's numbers as a result.
//
// PRIVACY LOCK. --live sends each principle's learner turns (text only, no names or
// ids — ruling #152) to TypeSafe. These are REAL STUDENTS' transcripts, and ruling
// #153 deferred TypeSafe's retention answer only "until the first real student"
// (ticket A3, still open). So --live refuses unless JEV_REPLAY_REAL_STUDENTS_OK=1 is
// set, and that variable should only be set after Taylor has ruled on it.
// It also costs money (Jev bills per input token).
//
// READS: SUPABASE_URL + SUPABASE_SERVICE_KEY from .env — the PRODUCTION database
// unless pointed elsewhere. Read-only queries.
// =====================================================================
'use strict';

require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env') });
const fs = require('node:fs');
const path = require('node:path');

function parseArgs(argv) {
  const out = { sessions: [], recent: null, live: false, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--session') out.sessions.push(argv[++i]);
    else if (a === '--recent') out.recent = Number(argv[++i]);
    else if (a === '--live') out.live = true;
    else if (a === '--out') out.out = argv[++i];
    else throw new Error(`unknown flag ${a}`);
  }
  if (!out.sessions.length && !out.recent) throw new Error('give --session <id> or --recent <n>');
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.live) {
    if (process.env.JEV_REPLAY_REAL_STUDENTS_OK !== '1') {
      console.error('REFUSED: --live sends real students\' transcripts to TypeSafe. Set JEV_REPLAY_REAL_STUDENTS_OK=1 only after Taylor rules on it (ticket A3 / ruling #153).');
      process.exit(2);
    }
  } else {
    process.env.TEST_MOCK_ANTHROPIC = '1';   // lib/jev.js mock: no network, no key
  }

  const { createClient } = require('@supabase/supabase-js');
  const supa = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  const { jevAsk } = require('../lib/jev.js');
  const { scoreSessionWithJev } = require('../lib/probe/jev-score-session.js');
  const { loadScorerBank, readJevScorerConfig } = require('../lib/probe/jev-scorer.js');
  const bank = loadScorerBank();
  const cfg = readJevScorerConfig(process.env);

  // ── which sessions ──
  const cols = 'session_id, material_id, probe_lecture_score, probe_principle_gaps, created_at';
  let rows = [];
  for (const id of args.sessions) {
    const { data, error } = await supa.from('sessions').select(cols).like('session_id', `${id}%`).limit(5);
    if (error) throw new Error(`session lookup ${id}: ${error.message}`);
    if (!data.length) console.error(`no session matches ${id}`);
    if (data.length > 1) console.error(`${id} matches ${data.length} sessions — using all of them`);
    rows.push(...data);
  }
  if (args.recent) {
    const { data, error } = await supa.from('sessions').select(cols)
      .not('probe_lecture_score', 'is', null).order('created_at', { ascending: false }).limit(args.recent);
    if (error) throw new Error(`recent lookup: ${error.message}`);
    rows.push(...data);
  }

  // ── score each ──
  const results = [];
  for (const s of rows) {
    const out = { session_id: s.session_id, stored_lecture_score: s.probe_lecture_score, stored_principle_gaps: s.probe_principle_gaps };
    try {
      const { data: mat } = await supa.from('probe_materials').select('probe_payload').eq('material_id', s.material_id).maybeSingle();
      const { data: msgs } = await supa.from('messages').select('*').eq('session_id', s.session_id)
        .order('timestamp', { ascending: true }).order('id', { ascending: true });
      const transcript = (msgs || []).map((m) => ({ id: m.id, role: m.role, content: m.content, principleId: m.principle_id ?? null }));
      const r = await scoreSessionWithJev({ sessionId: s.session_id, transcript, payload: mat && mat.probe_payload }, { jevAsk, bank, cfg });
      if (r.fallback) out.fallback = r.fallback;
      else {
        out.jev_lecture_score = r.lecture.lecture_score;
        out.jev_principle_gaps = r.lecture.principle_gaps;
        out.omitted = r.lecture.omitted;
        out.principles = r.principleResults.map((p) => ({
          unit_id: p.unit_id, k: p.k, n: p.n, j: p.j, m: p.m, score: p.score,
          uncertain: p.stepVerdicts.filter((v) => v.verdict === 'uncertain').length,
          steps: p.stepVerdicts,
        }));
        out.slice = r.slice;
        out.jev_calls = r.jevCalls;
      }
    } catch (e) {
      out.error = e && e.message;
    }
    results.push(out);
  }

  // ── report ──
  const mode = args.live ? `LIVE Jev (${cfg.model})` : 'FAKE Jev — plumbing only, numbers mean nothing';
  console.log(`\nJev scorer replay — ${mode} — θ ${cfg.theta}\n`);
  console.log('session                                   stored  jev   untagged  note');
  for (const r of results) {
    const note = r.error ? `ERROR ${r.error}` : r.fallback ? `fallback: ${r.fallback}` : (r.slice.wholeTranscript ? 'no tags → whole transcript' : '');
    console.log(`${r.session_id.padEnd(42)}${String(r.stored_lecture_score ?? '—').padEnd(8)}${String(r.jev_lecture_score ?? '—').padEnd(6)}${String(r.slice ? r.slice.untagged : '—').padEnd(10)}${note}`);
  }
  const outFile = args.out || path.join(__dirname, '..', 'experiments', 'jev-scorer', 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}${args.live ? '' : '-FAKE'}.json`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  // No transcript text is written: steps, probabilities and turn ids only.
  fs.writeFileSync(outFile, JSON.stringify({ mode, cfg, results }, null, 2));
  console.log(`\nwrote ${outFile}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
