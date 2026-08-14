#!/usr/bin/env node
'use strict';

// =====================================================================
// decompose_diff.js — CLI for the Master-Decomposer prompt comparison.
// =====================================================================
// Phase 1 of the "Scott can see what his edit did" loop (Taylor 2026-08-14).
// Phase 2 puts the same engine behind the replay queue so Scott drives it himself
// from Claude Desktop; this exists first because the engine is the hard part and a
// CLI proves it end-to-end against the real API before a queue adapter is written
// on top of something unproven. (The replay worker itself has still never made a
// live call — see the harness memory. This is deliberately NOT built on it yet.)
//
// USAGE
//   node scripts/decompose_diff.js --list
//   node scripts/decompose_diff.js --project <uuid> [options]
//
// OPTIONS
//   --project <uuid>     project whose uploaded source gets carved (required)
//   --chunk <n>          which chunk to carve, 0-based (default 0)
//   --baseline <src>     default `live`. One of:
//                          live          the published prompts/agent_master_decomposer.md
//                          draft         the prompt_drafts row (what Scott's browser serves)
//                          file:<path>   a local file
//   --candidate <src>    default `draft`. Same forms.
//   --noise              ALSO run the baseline a second time, to show run-to-run
//                        variance. ON by default; --no-noise turns it off.
//   --slice <chars>      how much source to carve (default 20000). Cost is linear
//                        in this number. Boundary decisions are visible at 20k.
//   --full               carve a production-sized 75k chunk instead (~4x the cost)
//   --no-cache           re-carve the baseline instead of reusing a stored one
//   --out <path>         write the report here as well as stdout
//   --json <path>        write the raw result object (for later re-formatting)
//   --yes                skip the cost confirmation prompt
//
// ⚠ COST, and the two things that keep it small.
// Opus 5 is $5/$25 per Mtok and measured carve density is 595-740 output tokens per
// 1k source chars, so cost is essentially linear in how much source gets carved:
// a production-sized 75k chunk is ~$1.40 a run, and three of those is ~$4.50.
// That is too expensive for a tool meant to run on every edit, so:
//   1. DEFAULT SLICE 20k chars → ~$0.40 a run. The judgment being made (where unit
//      boundaries fall, how many leaves per unit, what merged) is fully visible at
//      20k; 75k buys more of the same evidence, not different evidence.
//   2. THE BASELINE IS CACHED, keyed on its prompt text. The published prompt does
//      not change between Scott's drafts, so its carve is paid for ONCE and reused
//      until someone publishes.
// Steady state per edit: ONE new call, ~$0.40 — the candidate. The first run of the
// day also pays for the baseline and the noise rerun (~$1.20 total).
// The noise rerun is never cached: a cached rerun would report a noise floor of
// zero, which is worse than having no noise floor at all.
// The script prints its own estimate and asks before spending anything.

// Load .env exactly the way server.js does. Without this the script sees no
// SUPABASE_URL / ANTHROPIC_API_KEY and reports "not configured" on a box where both
// are sitting in .env — a confusing failure for something meant to be run by hand.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const Anthropic = require('@anthropic-ai/sdk').default;
const { createClient } = require('@supabase/supabase-js');

const db = require('../db.js');
const masterGameplanSchema = require('../lib/master-gameplan-schema.js');
const { DECOMPOSE_SOURCE_TOOL_SCHEMA } = require('../lib/decompose-tool-schema.js');
const {
  runDecomposeDiff, formatDiffReport, carveCacheKey, DEFAULT_SLICE_CHARS,
} = require('../lib/decompose-diff.js');
const { planChunks } = require('../lib/source-truncate.js');

const PROMPTS_DIR = path.join(__dirname, '..', 'prompts');
const PROMPT_FILE = 'agent_master_decomposer.md';
const DRAFT_KEY = 'agent_master_decomposer';

// Opus 5, per Mtok. Kept here rather than imported from experiments/gapfinder/cost.js
// because this is a pre-flight ESTIMATE for a confirmation prompt, not billing.
const PRICE_IN = 5;
const PRICE_OUT = 25;
// Measured, scripts/measure_chunk_output_headroom.js — real carves ran 595-740
// output tokens per 1k source chars. Estimate with the top of the range, so the
// number shown before spending is a ceiling and never a pleasant surprise in reverse.
const OUT_TOKENS_PER_1K_CHARS = 740;

// db.js keeps its Supabase client private, so this script builds its own — the same
// thing lib/replay-worker.js does, and for the same reason: a read-only side tool
// should not force a new export onto the module every route depends on.
// AUDIT: service key. This script reads any project's source regardless of owner,
// which is correct for an operator tool and is why it is a CLI and not an endpoint.
let _client = null;
function supa() {
  if (_client) return _client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('Supabase not configured — need SUPABASE_URL / SUPABASE_SERVICE_KEY in .env');
  }
  _client = createClient(url, key);
  return _client;
}

// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const a = {
    chunk: 0, baseline: 'live', candidate: 'draft', noise: true,
    slice: DEFAULT_SLICE_CHARS, cache: true,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[i += 1];
    if (k === '--list') a.list = true;
    else if (k === '--project') a.project = next();
    else if (k === '--chunk') a.chunk = Number(next());
    else if (k === '--baseline') a.baseline = next();
    else if (k === '--candidate') a.candidate = next();
    else if (k === '--noise') a.noise = true;
    else if (k === '--no-noise') a.noise = false;
    else if (k === '--slice') a.slice = Number(next());
    else if (k === '--full') a.slice = null;
    else if (k === '--no-cache') a.cache = false;
    else if (k === '--out') a.out = next();
    else if (k === '--json') a.json = next();
    else if (k === '--yes' || k === '-y') a.yes = true;
    else if (k === '--help' || k === '-h') a.help = true;
    else throw new Error(`unknown argument: ${k}`);
  }
  return a;
}

// ---------------------------------------------------------------------------
// prompt sources
// ---------------------------------------------------------------------------
function livePrompt() {
  const file = path.join(PROMPTS_DIR, PROMPT_FILE);
  if (!fs.existsSync(file)) throw new Error(`published prompt missing: ${file}`);
  return fs.readFileSync(file, 'utf8');
}

// Scott's working copy — the one his own browser serves (see the
// scott-runs-draft-prompts memory). READ ONLY: nothing here writes or publishes.
async function draftPrompt() {
  const { data, error } = await supa()
    .from('prompt_drafts').select('content').eq('agent', DRAFT_KEY).maybeSingle();
  if (error) throw new Error(`draft read failed: ${error.message}`);
  if (!data || !data.content) {
    throw new Error(
      `no prompt_drafts row for "${DRAFT_KEY}" — save a draft in the prompt editor first, `
      + 'or point --candidate at a local file with file:<path>',
    );
  }
  return data.content;
}

async function resolvePrompt(spec) {
  if (spec === 'live') return { text: livePrompt(), label: 'live (published file)' };
  if (spec === 'draft') return { text: await draftPrompt(), label: 'draft (prompt_drafts)' };
  if (spec.startsWith('file:')) {
    const p = spec.slice(5);
    if (!fs.existsSync(p)) throw new Error(`prompt file not found: ${p}`);
    return { text: fs.readFileSync(p, 'utf8'), label: `file ${path.basename(p)}` };
  }
  throw new Error(`bad prompt source "${spec}" — expected live | draft | file:<path>`);
}

// ---------------------------------------------------------------------------
// the model call
// ---------------------------------------------------------------------------
// A narrow re-implementation of server.js's callModelWithTool, for the same reason
// lib/replay-agents.js has one: importing server.js would boot Express, its timers
// and the replay worker as a side effect of running a script.
//
// ⚠ The parts that are NOT optional, because dropping any of them makes the
// comparison measure something other than production's carve:
//   stream: true      — without it the SDK throws client-side above max_tokens
//                       21,333 (see decompose-runner.js:528). This is the #256 bug
//                       that failed every carve for two weeks.
//   max_tokens        — 128000, and it caps thinking AND text together on Opus 5.
//   output_config     — effort must sit INSIDE it; top-level is ignored silently.
//   no temperature    — removed from the API on Opus 4.7+; sending it is a hard 400.
// AUDIT: this deliberately does NOT write token_usage. Those rows attribute
// LEARNER cost; a rig's spend landing in the same table would quietly inflate every
// cost analysis run against endpoint='decompose-runner'. Spend is reported to the
// operator on stdout instead.
function makeToolCaller(anthropic, spend) {
  return async function callModelWithTool(systemPrompt, messages, tool, options = {}) {
    const params = {
      model: options.model || 'claude-opus-5',
      max_tokens: options.max_tokens || 128000,
      system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
      messages,
      tools: [tool],
      tool_choice: options.tool_choice || { type: 'tool', name: tool.name },
    };
    if (options.output_config !== undefined) params.output_config = options.output_config;
    if (options.thinking !== undefined) params.thinking = options.thinking;

    const stream = anthropic.messages.stream(params);
    const response = await stream.finalMessage();
    const u = response && response.usage;
    if (u) {
      spend.inputTokens += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      spend.outputTokens += u.output_tokens || 0;
      // The model the API ACTUALLY served. The installed SDK is 0.80.0, which
      // predates output_config — if it strips the field the carve silently runs at
      // default effort, and this line is the only place that would ever show it.
      spend.models.add(response.model || 'unknown');
    }
    return response;
  };
}

// ---------------------------------------------------------------------------
// baseline carve cache — on disk, deliberately dumb
// ---------------------------------------------------------------------------
// The published prompt does not change between Scott's drafts, so its carve of a
// given slice is the same artifact every time and paying Opus for it again on every
// comparison is pure waste. Keyed on the prompt TEXT (see carveCacheKey), so
// publishing a new prompt invalidates it automatically — there is no staleness
// window and nothing to remember to clear.
//
// AUDIT: a plain directory of JSON, not a database. Phase 2 (the queue Scott drives)
// will want this in Postgres so a cache warmed on Taylor's laptop is warm for Scott
// too — that is a `cache` object with the same get/set shape, which is why the engine
// takes it as a dependency instead of reaching for the filesystem itself.
// AUDIT: nothing prunes it. A carve is a few hundred KB and keys are content-addressed,
// so it grows only when prompts or slices change. Delete the directory to reset.
const CACHE_DIR = path.join(__dirname, '..', '.decompose-cache');

function fileCache() {
  return {
    async get(key) {
      const f = path.join(CACHE_DIR, `${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
      if (!fs.existsSync(f)) return null;
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    },
    async set(key, carve) {
      if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
      const f = path.join(CACHE_DIR, `${key.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
      fs.writeFileSync(f, JSON.stringify(carve), 'utf8');
    },
  };
}

// ---------------------------------------------------------------------------
// --list
// ---------------------------------------------------------------------------
async function listProjects() {
  const client = supa();
  const { data, error } = await client
    .from('project_source_files')
    .select('project_id, filename, parsed_text, created_at')
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) throw new Error(`project list failed: ${error.message}`);

  const byProject = new Map();
  for (const f of data || []) {
    if (!byProject.has(f.project_id)) {
      byProject.set(f.project_id, { chars: 0, files: [], created: f.created_at });
    }
    const p = byProject.get(f.project_id);
    p.chars += (f.parsed_text || '').length;
    p.files.push(f.filename);
  }
  const ids = [...byProject.keys()];
  const { data: projects } = await client
    .from('projects').select('id, name, user_id, created_at').in('id', ids);
  const nameOf = new Map((projects || []).map((p) => [p.id, p]));

  console.log('\nProjects with uploaded source (most recent first):\n');
  for (const [id, p] of byProject) {
    const proj = nameOf.get(id);
    const chunks = planChunks(' '.repeat(p.chars));
    console.log(`  ${id}`);
    console.log(`    ${proj ? proj.name : '(project row not found)'} — ${p.chars} chars, `
      + `${Array.isArray(chunks) ? chunks.length : 1} chunk(s)`);
    console.log(`    files: ${p.files.slice(0, 4).join(', ')}${p.files.length > 4 ? ` +${p.files.length - 4}` : ''}`);
    console.log('');
  }
  console.log('Pick one and run:  node scripts/decompose_diff.js --project <uuid>\n');
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv);

  if (args.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n')
      .filter((l) => l.startsWith('//')).slice(0, 40).join('\n'));
    return;
  }
  if (args.list) { await listProjects(); return; }
  if (!args.project) {
    throw new Error('--project <uuid> is required. Run --list to see projects with source.');
  }

  const client = supa();
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set');

  // The project's owner. buildDesignContextBlock does an OWNERSHIP-CHECKED read
  // (getProject filters on user_id), so passing the wrong user silently yields a
  // context block with no scope — a difference that would be invisible in the
  // report and would apply to both runs equally, which is the worst kind.
  const { data: proj, error: pErr } = await client
    .from('projects').select('id, name, user_id').eq('id', args.project).maybeSingle();
  if (pErr) throw new Error(`project read failed: ${pErr.message}`);
  if (!proj) throw new Error(`no project ${args.project}`);

  const baseline = await resolvePrompt(args.baseline);
  const candidate = await resolvePrompt(args.candidate);
  if (baseline.text === candidate.text) {
    console.log('\n⚠ baseline and candidate are BYTE-IDENTICAL. Every difference the report');
    console.log('  shows will be pure sampling noise. That is a legitimate thing to measure');
    console.log('  on purpose — just know that is what you are measuring.\n');
  }

  const sourceText = await db.getProjectSourceText(args.project);
  if (!sourceText) throw new Error(`project ${args.project} has no uploaded source text`);
  // Plan the SAME way the engine will, or the estimate describes a different run
  // than the one about to happen — which is the one number a confirmation prompt
  // absolutely must get right.
  const plan = args.slice
    ? planChunks(sourceText, {
      target: args.slice, max: args.slice, min: Math.max(1, Math.floor(args.slice / 2)),
    })
    : planChunks(sourceText);
  const nChunks = Array.isArray(plan) ? plan.length : 1;
  const chunkChars = nChunks > 1
    ? plan[args.chunk].end - plan[args.chunk].start
    : sourceText.length;

  const variants = [
    // cacheable: the baseline is the one run whose carve is worth keeping — its
    // prompt is the published file, unchanged across a whole day of Scott's drafts.
    { name: `A · ${baseline.label}`, prompt: baseline.text, cacheable: true },
  ];
  // The noise floor is a SECOND independent sample of the same prompt (sample: 2), so
  // it gets its own cache slot rather than being handed the baseline's carve back.
  // Measured once per (prompt, source, slice) and reused: how much this prompt varies
  // run-to-run on this material is a property of the model, not of today's run — so
  // re-measuring it on every comparison is paying again for a number that did not move.
  if (args.noise) {
    variants.push({
      name: `A' · ${baseline.label} (2nd sample — noise floor)`,
      prompt: baseline.text,
      cacheable: true,
      sample: 2,
    });
  }
  variants.push({ name: `B · ${candidate.label}`, prompt: candidate.text });

  // Pre-flight. The whole point of printing this is that a chunk index typo or a
  // 5-chunk source turns a $3 run into a much bigger one, and the moment to find
  // that out is before the first call.
  const estOut = (chunkChars / 1000) * OUT_TOKENS_PER_1K_CHARS;
  const estIn = chunkChars / 3.5 + 8000;            // ~3.5 chars/token + the prompt
  const perRun = (estIn / 1e6) * PRICE_IN + (estOut / 1e6) * PRICE_OUT;

  // Is the baseline already carved? Asked here purely so the confirmation prompt
  // quotes what will actually be SPENT rather than what would be spent cold.
  const cache = args.cache ? fileCache() : null;
  let cachedCount = 0;
  if (cache) {
    for (const v of variants) {
      if (!v.cacheable) continue;
      const key = carveCacheKey({
        projectId: args.project, chunkIndex: args.chunk, sliceChars: args.slice,
        prompt: v.prompt, nonce: v.sample || 1,
      });
      if (await cache.get(key)) cachedCount += 1;
    }
  }
  const billableRuns = variants.length - cachedCount;

  console.log('');
  console.log(`project    ${proj.name} (${proj.id})`);
  console.log(`source     ${sourceText.length} chars`);
  console.log(`carving    ${chunkChars} chars — chunk ${args.chunk + 1}/${nChunks}`
    + `${args.slice ? ` at the ${args.slice}-char test slice (--full for a production 75k chunk)` : ' — FULL production chunk size'}`);
  console.log(`baseline   ${baseline.label}${cachedCount ? `  ✓ ${cachedCount} carve(s) reused from cache, free` : ''}`);
  console.log(`candidate  ${candidate.label}`);
  console.log(`runs       ${variants.length} total, ${billableRuns} billable`
    + `${args.noise ? ' · includes a baseline rerun for the noise floor' : ' · NO NOISE FLOOR (drop --no-noise to add one)'}`);
  console.log(`estimate   ~$${(perRun * billableRuns).toFixed(2)}, ceiling`);
  if (cachedCount < variants.length - 1 && args.cache) {
    console.log(`           (baseline + noise floor are cached after this — `
      + `every later comparison is ONE call, ~$${perRun.toFixed(2)})`);
  }
  if (args.chunk > 0) {
    console.log('');
    console.log('⚠ chunk > 0: production would hand this turn the earlier chunks\' units as');
    console.log('  carry-forward. The rig cannot (whichever prompt carved them would');
    console.log('  contaminate the comparison), so BOTH runs see less than production does.');
  }
  console.log('');

  if (!args.yes) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((r) => rl.question('spend it? [y/N] ', r));
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) { console.log('aborted, nothing spent.'); return; }
  }

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const spend = { inputTokens: 0, outputTokens: 0, models: new Set() };

  const deps = {
    db,
    callModelWithTool: makeToolCaller(anthropic, spend),
    DECOMPOSE_SOURCE_TOOL_SCHEMA,
    validateDecomposePayload: masterGameplanSchema.validateDecomposePayload,
    // runOneTurn itself does not read this, but buildDesignContextBlock's callers
    // do; kept true so the context block is shaped the way production shapes it.
    decomposeSplitEnabled: true,
  };

  const result = await runDecomposeDiff({
    projectId: args.project,
    userId: proj.user_id,
    deps,
    variants,
    chunkIndex: args.chunk,
    sliceChars: args.slice,
    cache,
  });

  const report = formatDiffReport(result);
  console.log('\n' + report + '\n');

  const actual = (spend.inputTokens / 1e6) * PRICE_IN + (spend.outputTokens / 1e6) * PRICE_OUT;
  console.log(`spent  ~$${actual.toFixed(2)}  (${spend.inputTokens} in / ${spend.outputTokens} out)`);
  console.log(`served by  ${[...spend.models].join(', ') || 'unknown'}`);
  console.log('  ↑ if that is not claude-opus-5, the carve you just compared is not the');
  console.log('    carve production runs.');

  if (args.out) { fs.writeFileSync(args.out, report, 'utf8'); console.log(`report → ${args.out}`); }
  if (args.json) { fs.writeFileSync(args.json, JSON.stringify(result, null, 2), 'utf8'); console.log(`json   → ${args.json}`); }
}

main().catch((e) => {
  console.error(`\n✗ ${e && e.message}\n`);
  process.exit(1);
});
