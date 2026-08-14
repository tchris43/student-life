'use strict';

// =====================================================================
// replay-decompose-diff.js — the queue path for the Master-Decomposer diff.
// =====================================================================
// PHASE 2 of the "Scott can see what his edit did" loop (Taylor ruled 2026-08-14).
//
// Scott is non-technical. He does not open a terminal, does not know a project id,
// and should not have to. What he has is Claude Desktop with an MCP connection to
// the shared-todos database — the same one he already reads the wiki and the todo
// list through. So the interaction is:
//
//   Scott:  "compare my decomposer draft against the live one"
//   his Claude → INSERT INTO replay_runs (agent='master_decomposer', target={...})
//   this file  → picks it up, carves, diffs, writes replay_runs.report
//   his Claude → reads the report back to him in plain English
//
// He never sees a uuid. The only thing he has to have done first is save a draft in
// the prompt editor, which is already how he works.
//
// WHY IT IS A SEPARATE FILE from replay-worker.js: the worker's executeRun is built
// around CASES — a fixture, a cut point, an expectation, pass/fail. A decompose diff
// has none of those. It has one source, two prompts and a report nobody scores. Bolting
// it into executeRun would mean threading "unless it's a diff run" through every stage
// of a function whose whole shape is the case loop. The worker keeps ONE branch at the
// top instead, and the two paths stay legible.
//
// WHAT IT DELIBERATELY DOES NOT DO: score. There is no `passed` on these rows. Whether
// a unit boundary belongs where the draft put it is Scott's judgment and nobody else's;
// a harness that returned a green tick would be manufacturing agreement it cannot have.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const db = require('../db.js');
const masterGameplanSchema = require('./master-gameplan-schema.js');
const { DECOMPOSE_SOURCE_TOOL_SCHEMA } = require('./decompose-tool-schema.js');
const {
  runDecomposeDiff, formatDiffReport, DEFAULT_SLICE_CHARS,
} = require('./decompose-diff.js');
const cost = require('../experiments/gapfinder/cost.js');

const PROMPTS_DIR = path.join(__dirname, '..', 'prompts');
const PROMPT_FILE = 'agent_master_decomposer.md';
const DRAFT_KEY = 'agent_master_decomposer';
const MODEL = 'claude-opus-5';        // what production's carve runs on (ecd5dc0)
const MAX_TOKENS = 128000;            // Opus 5's ceiling; caps thinking AND text

const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// The carve cache, backed by the shared-todos database.
// ---------------------------------------------------------------------------
// On Render the filesystem is ephemeral, so a file-backed cache would be cold after
// every deploy — and a cache that is cold whenever Scott asks is a cache that never
// saves him anything. In the database it also SHARES: a carve Taylor warms from the
// CLI is already warm for Scott, and vice versa.
//
// AUDIT: fail-soft in both directions. A cache read that errors carves fresh (costs
// money, still correct); a cache write that errors is dropped (costs money next time,
// still correct). Neither may fail the run — the cache is an optimization, and an
// optimization that can break the feature is not one.
function dbCache(todos, logger) {
  return {
    async get(key) {
      const { data, error } = await todos
        .from('decompose_carve_cache').select('carve').eq('cache_key', key).maybeSingle();
      if (error) { logger.log(`[decompose-diff] cache read failed: ${error.message}`); return null; }
      return data ? data.carve : null;
    },
    async set(key, carve) {
      const { error } = await todos
        .from('decompose_carve_cache').upsert({ cache_key: key, carve }, { onConflict: 'cache_key' });
      if (error) logger.log(`[decompose-diff] cache write failed: ${error.message}`);
    },
  };
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------
function livePrompt() {
  const file = path.join(PROMPTS_DIR, PROMPT_FILE);
  if (!fs.existsSync(file)) throw new Error(`published Decomposer prompt missing: ${file}`);
  return fs.readFileSync(file, 'utf8');
}

async function draftPrompt(summit) {
  const { data, error } = await summit
    .from('prompt_drafts').select('content').eq('agent', DRAFT_KEY).maybeSingle();
  if (error) throw new Error(`draft read failed: ${error.message}`);
  if (!data || !data.content) {
    // Written for Scott's Claude to read out loud, not for a developer — this is the
    // most likely failure and the message IS the user experience when it happens.
    throw new Error(
      'There is no saved Master Decomposer draft to compare. Open the prompt editor, '
      + 'make your edit and hit Save Draft, then ask again.',
    );
  }
  return data.content;
}

// ---------------------------------------------------------------------------
// Picking the source material when Scott didn't name one
// ---------------------------------------------------------------------------
// He won't have. He is asking "what did my edit do", not "carve project
// de4deae2-…". Default to the most recently uploaded source in the whole system,
// which is in practice the material he was just working with.
//
// AUDIT: "most recent upload" is a heuristic, and on a busy day it could pick up a
// learner's material rather than Scott's test file. That is not a privacy problem
// (the worker already holds a service key and reads every project's source to do its
// job) but it IS a confusing-report problem, so the report always names the project
// it carved. If it names something he doesn't recognise, that is the tell.
async function resolveTarget(target, summit, logger) {
  const explicit = target && target.project_id;
  if (explicit) return { projectId: explicit, chunk: (target && target.chunk) || 0 };

  // `summit` is the worker's existing service-role client for the Summit database
  // (replay-worker.js summitClient) — reused rather than building a second one, and
  // rather than forcing db.js to export its private client for one caller.
  const { data, error } = await summit
    .from('project_source_files')
    .select('project_id, created_at')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(`could not find recent source material: ${error.message}`);
  if (!data || !data.length) {
    throw new Error('No project in the system has uploaded source material to carve.');
  }
  logger.log(`[decompose-diff] no project named — defaulting to most recent upload ${data[0].project_id}`);
  return { projectId: data[0].project_id, chunk: 0 };
}

// ---------------------------------------------------------------------------
// The model call
// ---------------------------------------------------------------------------
// Narrow, like lib/replay-agents.js's — importing server.js would boot Express inside
// the worker. The four load-bearing parameters are documented in
// scripts/decompose_diff.js; the same four apply here and for the same reasons.
function makeToolCaller(anthropic, spend) {
  return async function callModelWithTool(systemPrompt, messages, tool, options = {}) {
    const params = {
      model: options.model || MODEL,
      max_tokens: options.max_tokens || MAX_TOKENS,
      system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
      messages,
      tools: [tool],
      tool_choice: options.tool_choice || { type: 'tool', name: tool.name },
    };
    if (options.output_config !== undefined) params.output_config = options.output_config;
    if (options.thinking !== undefined) params.thinking = options.thinking;
    const response = await anthropic.messages.stream(params).finalMessage();
    if (response && response.usage) {
      spend.usage.push({ model: response.model || MODEL, usage: response.usage });
    }
    return response;
  };
}

// ---------------------------------------------------------------------------
// executeDecomposeDiffRun — the whole queue path.
// ---------------------------------------------------------------------------
// Returns { rows, passed, scored, spent, report } so the worker's tick() can finish
// the run with the same shape it uses for every other agent. `scored` is 0 on
// purpose: nothing here is pass/fail, and reporting "0/0 passed" is the honest
// rendering of that rather than a suspicious 100%.
async function executeDecomposeDiffRun(run, deps) {
  const { todos, summit, anthropic } = deps;
  const logger = deps.logger || console;

  const target = run.target || {};
  const { projectId, chunk } = await resolveTarget(target, summit, logger);
  const sliceChars = Number.isFinite(target.slice_chars) ? target.slice_chars : DEFAULT_SLICE_CHARS;

  const baselineText = livePrompt();
  const candidateText = run.variant_source === 'inline' && run.prompt_text
    ? run.prompt_text
    : await draftPrompt(summit);

  if (baselineText.trim() === candidateText.trim()) {
    // Not an error — a legitimate thing to ask for, and Scott's most likely accident
    // (comparing before saving a change). Say so in words he can act on.
    throw new Error(
      'Your saved draft is identical to the published prompt, so there is nothing to '
      + 'compare. Make your edit in the prompt editor, hit Save Draft, then ask again.',
    );
  }

  // The project's owner — buildDesignContextBlock does an ownership-checked read, so
  // the wrong user silently yields a context block with no scope.
  const { data: proj, error: pErr } = await summit
    .from('projects').select('id, name, user_id').eq('id', projectId).maybeSingle();
  if (pErr) throw new Error(`project read failed: ${pErr.message}`);
  if (!proj) throw new Error(`No project ${projectId} — it may have been deleted.`);

  const variants = [
    { name: 'A · published prompt', prompt: baselineText, cacheable: true },
    // sample 2 — its own cache slot, so reusing it still reports real variance.
    { name: "A' · published prompt, 2nd sample (noise floor)", prompt: baselineText, cacheable: true, sample: 2 },
    { name: 'B · your saved draft', prompt: candidateText },
  ];

  const spend = { usage: [] };
  const engineDeps = {
    db,
    callModelWithTool: makeToolCaller(anthropic, spend),
    DECOMPOSE_SOURCE_TOOL_SCHEMA,
    validateDecomposePayload: masterGameplanSchema.validateDecomposePayload,
    decomposeSplitEnabled: true,
  };

  const result = await runDecomposeDiff({
    projectId,
    userId: proj.user_id,
    deps: engineDeps,
    variants,
    chunkIndex: chunk,
    sliceChars,
    cache: dbCache(todos, logger),
    logger,
  });

  const report = `Source material: ${proj.name}\n\n${formatDiffReport(result)}`;

  // Price every call that actually happened. cost.rowCost THROWS on an unpriced
  // model, which is the behavior we want — an Opus carve must never bill as $0
  // against the daily ceiling.
  let spent = 0;
  for (const u of spend.usage) spent += cost.rowCost({ model: u.model, usage: u.usage });

  // One result row per variant, so the carves survive the run and a later question
  // ("what did the published prompt produce that day?") is answerable.
  // passed=null throughout — see the header: nothing here is scored.
  const rows = result.runs.map((r, i) => ({
    run_id: run.id,
    case_key: `decompose-diff:${projectId}:chunk${chunk}`,
    variant: r.name,
    rep: i + 1,
    passed: null,
    scored_by: null,
    fail_reason: r.ok ? null : r.reason,
    output: JSON.stringify(r.carve || {}, null, 2),
    real_output: null,
    model: MODEL,
    prompt_sha256: sha(i === 2 ? candidateText : baselineText),
    usage: r.fromCache ? { cached: true } : null,
    cost_usd: 0,       // the run-level total is what the ledger reads; see below
  }));
  // Attribute the whole spend to the first row rather than splitting it evenly —
  // an even split would imply each variant cost the same, and a cached variant cost
  // nothing at all.
  if (rows.length) rows[0].cost_usd = Number(spent.toFixed(4));

  const { error: wErr } = await todos.from('replay_results').insert(rows);
  if (wErr) throw new Error(`result write failed: ${wErr.message}`);

  return { rows: rows.length, passed: 0, scored: 0, spent, report };
}

module.exports = { executeDecomposeDiffRun, resolveTarget, livePrompt, dbCache };
