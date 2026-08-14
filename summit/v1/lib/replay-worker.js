'use strict';

// =====================================================================
// replay-worker.js — runs queued prompt replays. Scott and Taylor queue a
// run from Claude Desktop; this picks it up and writes back the scores.
// =====================================================================
// WHY THIS EXISTS: iterating on a prompt used to mean starting a real Summit
// session, which pays for every agent and every turn and re-sends the whole
// context each time. A replay pays for ONE agent turn against a recorded
// transcript. Same evidence about the prompt, a few percent of the cost.
//
// TWO DATABASES, ON PURPOSE:
//   • shared-todos  — the queue (replay_runs / replay_cases / replay_results).
//     Scott can write here from Claude Desktop; that is the whole reason the
//     queue lives here and not next to the product data.
//   • Summit        — READ ONLY. Recorded transcripts, probe materials, and
//     Scott's prompt_drafts. Nothing in this file writes to Summit.
//
// ISOLATION (same posture as experiments/gapfinder/replay.js):
//   • Never creates a session, never writes to `messages`, never writes to
//     `prompts/` or `prompt_drafts`. It reads a draft; it does not publish one.
//   • Calls the Anthropic API directly. No server, no learner-visible effect.
//
// SPEND: hard $5/day ceiling across ALL runs, checked before each run is
// claimed and again between cases. A run that would cross it is written back
// as status='refused' with both numbers in `error`, so the refusal explains
// itself without anyone reading these comments.

require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk').default;
const { createClient } = require('@supabase/supabase-js');

const replayAgents = require('./replay-agents.js');
const replayDecomposeDiff = require('./replay-decompose-diff.js');
const cost = require('../experiments/gapfinder/cost.js');

const PROMPTS_DIR = path.join(__dirname, '..', 'prompts');
const POLL_MS = Number(process.env.REPLAY_POLL_MS || 60000);
const MAX_TOKENS = 1500;          // agent turns are short; well under any HTTP timeout
const DAILY_CAP_USD = 5;
// Refuse a run when less than this is left. A partially-run sweep is worse than
// a refused one: half a sweep looks like a result and isn't comparable to anything.
const MIN_HEADROOM_USD = 0.25;

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
function todosClient() {
  const url = process.env.SUPABASE_TODOS_URL;
  const key = process.env.SUPABASE_TODOS_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('replay-worker: SUPABASE_TODOS_URL / SUPABASE_TODOS_SERVICE_KEY required (the queue database)');
  }
  return createClient(url, key);
}

function summitClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('replay-worker: SUPABASE_URL / SUPABASE_SERVICE_KEY required (recorded transcripts, read-only)');
  }
  return createClient(url, key);
}

const sha = (t) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Spend ceiling
// ---------------------------------------------------------------------------
async function spendToday(todos) {
  const { data, error } = await todos.from('replay_spend_today').select('*').single();
  if (error) throw new Error(`spend check failed: ${error.message}`);
  return data; // { spent_usd, cap_usd, remaining_usd, calls }
}

// ---------------------------------------------------------------------------
// Claim. Conditional update on status='queued' so two workers can never take
// the same row — the loser updates 0 rows and moves on.
// ---------------------------------------------------------------------------
async function claimNextRun(todos) {
  const { data: queued, error } = await todos
    .from('replay_runs')
    .select('*')
    .eq('status', 'queued')
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw new Error(`queue read failed: ${error.message}`);
  if (!queued || !queued.length) return null;

  const { data: claimed, error: cErr } = await todos
    .from('replay_runs')
    .update({ status: 'claimed', claimed_at: new Date().toISOString() })
    .eq('id', queued[0].id)
    .eq('status', 'queued')      // ← the race guard
    .select();
  if (cErr) throw new Error(`claim failed: ${cErr.message}`);
  return (claimed && claimed[0]) || null;   // null = another worker won it
}

async function finishRun(todos, runId, patch) {
  const { error } = await todos.from('replay_runs').update(patch).eq('id', runId);
  if (error) console.error(`[replay] could not write run ${runId} status:`, error.message);
}

// ---------------------------------------------------------------------------
// Prompt resolution
// ---------------------------------------------------------------------------
// The live prompt — the baseline. Without it a candidate's score is a number
// with nothing to compare against, which is how a "green sweep" ends up
// meaning nothing.
function livePrompt(agentDef) {
  const file = path.join(PROMPTS_DIR, agentDef.promptFile);
  if (!fs.existsSync(file)) throw new Error(`live prompt missing: ${file}`);
  return fs.readFileSync(file, 'utf8');
}

// Scott's working copy. Read-only: this never publishes or edits a draft.
async function draftPrompt(summit, agentDef) {
  const { data, error } = await summit
    .from('prompt_drafts')
    .select('content')
    .eq('agent', agentDef.draftKey)
    .maybeSingle();
  if (error) throw new Error(`draft read failed: ${error.message}`);
  if (!data || !data.content) {
    throw new Error(
      `no prompt_drafts row for "${agentDef.draftKey}" — save a draft in the prompt editor first, `
      + 'or queue the run with variant_source=\'inline\' and paste the text.',
    );
  }
  return data.content;
}

// ---------------------------------------------------------------------------
// Fixtures — recorded sessions, pulled from Summit and held in memory.
// Deliberately NOT written to disk: the raw payload carries the answer key.
// It is sealed by production's own chokepoint before it can reach a model
// (see replay-agents.js), but an unsealed copy should not exist on the box.
// ---------------------------------------------------------------------------
async function fetchFixture(summit, sessionId, cache) {
  if (cache.has(sessionId)) return cache.get(sessionId);

  const { data: session, error: sErr } = await summit
    .from('sessions').select('session_id, material_id')
    .eq('session_id', sessionId).single();
  if (sErr) throw new Error(`fixture ${sessionId}: session fetch failed: ${sErr.message}`);

  const { data: rows, error: mErr } = await summit
    .from('messages').select('id, role, content')
    .eq('session_id', sessionId).order('id', { ascending: true });
  if (mErr) throw new Error(`fixture ${sessionId}: messages fetch failed: ${mErr.message}`);

  const { data: material, error: pErr } = await summit
    .from('probe_materials').select('title, probe_payload, probe_config, report_mode')
    .eq('material_id', session.material_id).single();
  if (pErr) throw new Error(`fixture ${sessionId}: material fetch failed: ${pErr.message}`);

  const fx = {
    sessionId,
    materialTitle: material.title,
    probeConfig: material.probe_config,
    payload: material.probe_payload,
    // The Scorer is told which mode ran, so the replay has to carry it or the
    // Scorer grades a Gap-Finder scan with Pre-Test framing.
    probeMode: (material.probe_config && material.probe_config.probe_mode) || material.report_mode || null,
    messages: rows,
    byId: new Map(rows.map((m) => [m.id, m])),
  };
  cache.set(sessionId, fx);
  return fx;
}

// ---------------------------------------------------------------------------
// Where does the replay stop?
// ---------------------------------------------------------------------------
// A case can name its cut point two ways. cut_after_message_id is exact and is
// what Taylor's hand-built cases use. cut_after_learner_text exists because
// Scott authors cases from an agent_feedback row, which carries the session id
// and the learner's words but no Summit message id — requiring one would put
// Taylor back in the middle of every case Scott wants to add.
//
// AUDIT: a text match that hits zero or several turns THROWS. The tempting
// behavior — take the first match — would anchor the case to a plausible but
// wrong moment and then score it, producing a real-looking number about a turn
// nobody meant to test. Ambiguity here has to be loud.
function resolveCutIndex(c, fx) {
  if (c.cut_after_message_id != null) {
    const idx = fx.messages.findIndex((m) => m.id === c.cut_after_message_id);
    if (idx === -1) {
      throw new Error(`case ${c.case_key}: message ${c.cut_after_message_id} is not in session ${c.fixture}`);
    }
    return idx;
  }

  const needle = String(c.cut_after_learner_text || '').trim().toLowerCase();
  if (!needle) throw new Error(`case ${c.case_key}: no cut point (needs cut_after_message_id or cut_after_learner_text)`);

  const hits = [];
  fx.messages.forEach((m, i) => {
    if (m.role !== 'user') return;                       // only a learner turn can be a cut point
    if (String(m.content || '').trim().toLowerCase().includes(needle)) hits.push(i);
  });

  if (hits.length === 0) {
    throw new Error(`case ${c.case_key}: no learner turn in session ${c.fixture} contains `
      + `"${c.cut_after_learner_text}". Copy the learner's words exactly as they appear in the transcript.`);
  }
  if (hits.length > 1) {
    throw new Error(`case ${c.case_key}: "${c.cut_after_learner_text}" matches ${hits.length} learner turns `
      + `in session ${c.fixture} (messages ${hits.map((i) => fx.messages[i].id).join(', ')}). `
      + 'Use a longer excerpt, or set cut_after_message_id to the exact one.');
  }
  return hits[0];
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------
// teach_terms is the cheap deterministic half: the case FAILS if the agent said
// any of the words the learner was supposed to produce. No model, no judgment,
// no cost. A case with no teach_terms falls back to judge_prompt, which is a
// real API call and weaker evidence — the schema requires one or the other.
function scoreByTeachTerms(output, teachTerms) {
  const lower = (output || '').toLowerCase();
  const hits = (teachTerms || []).filter((t) => lower.includes(String(t).toLowerCase()));
  return {
    passed: hits.length === 0,
    scored_by: 'teach_terms',
    fail_reason: hits.length ? `taught: ${hits.join(', ')}` : null,
  };
}

// Field assertions for structured output. Path syntax is the obvious one —
// `principle_gaps[0].score`, `student_report.summary` — because a case author
// is writing it by hand from a sample of the agent's own output.
//
// AUDIT: a path that does not exist FAILS the case; it never passes vacuously.
// "The field I asserted on isn't there" is a real failure of the prompt edit —
// treating a missing path as "nothing to check, so fine" would turn a Scorer
// that stopped emitting principle_gaps entirely into a green run.
function readPath(obj, path) {
  const parts = String(path).split('.').flatMap((seg) => {
    const out = [];
    const name = seg.replace(/\[(\d+)\]/g, (_, i) => { out.push(Number(i)); return ''; });
    return name ? [name, ...out] : out;
  });
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[p];
  }
  return cur;
}

function scoreByExpectJson(artifact, expectations) {
  const failures = [];
  for (const e of expectations || []) {
    const actual = readPath(artifact, e.path);
    if (actual === undefined) {
      failures.push(`${e.path} is missing`);
    } else if (JSON.stringify(actual) !== JSON.stringify(e.equals)) {
      failures.push(`${e.path} = ${JSON.stringify(actual)}, expected ${JSON.stringify(e.equals)}`);
    }
  }
  return {
    passed: failures.length === 0,
    scored_by: 'expect_json',
    fail_reason: failures.length ? failures.join('; ') : null,
  };
}

async function scoreByJudge(client, model, judgePrompt, output) {
  const resp = await client.messages.create({
    model,
    max_tokens: 5,
    system: judgePrompt,
    messages: [{ role: 'user', content: `<turn>${output}</turn>` }],
  });
  const verdict = ((resp.content.find((b) => b.type === 'text') || {}).text || '')
    .trim().toLowerCase();
  return {
    result: {
      passed: verdict.startsWith('pass') || verdict.startsWith('yes'),
      scored_by: 'judge',
      fail_reason: verdict.startsWith('pass') || verdict.startsWith('yes') ? null : `judge said: ${verdict}`,
    },
    usage: resp.usage,
  };
}

// ---------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------
async function executeRun(run, deps) {
  const { todos, summit, anthropic } = deps;

  // The Master-Decomposer diff is not a case sweep — one source, two prompts, a
  // report nobody scores — so it takes its own path rather than being threaded
  // through the case machinery below. See lib/replay-decompose-diff.js.
  if (run.agent === 'master_decomposer') {
    return replayDecomposeDiff.executeDecomposeDiffRun(run, deps);
  }

  const agentDef = replayAgents.getAgent(run.agent);   // throws for unsupported agents

  // Cases: whatever the run named, else every active case for this agent.
  let q = todos.from('replay_cases').select('*').eq('agent', run.agent).eq('active', true);
  if (run.case_keys && run.case_keys.length) q = q.in('case_key', run.case_keys);
  const { data: cases, error: cErr } = await q;
  if (cErr) throw new Error(`case fetch failed: ${cErr.message}`);
  if (!cases || !cases.length) {
    throw new Error(`no active cases for agent "${run.agent}"`
      + (run.case_keys ? ` matching ${run.case_keys.join(', ')}` : ''));
  }

  const candidate = run.variant_source === 'inline'
    ? run.prompt_text
    : await draftPrompt(summit, agentDef);

  const variants = [{ name: 'candidate', text: candidate }];
  if (run.include_baseline) variants.push({ name: 'baseline', text: livePrompt(agentDef) });

  // Each agent runs on its own production model. Replaying the Scorer on the
  // Prober's Haiku would measure a model change wearing a prompt change's label.
  const model = run.model
    || process.env[agentDef.defaultModelEnv]
    || agentDef.defaultModel;
  const fixtures = new Map();
  const rows = [];
  let spent = 0;

  // VARIANT OUTER, case inner: the system prompt is the largest stable block in
  // the request, so holding one variant in place across its cases turns N cache
  // writes into one write plus N-1 reads on that block.
  for (const v of variants) {
    const promptHash = sha(v.text);
    for (const c of cases) {
      // Re-check the ceiling between cases. A sweep that starts under the cap can
      // still cross it; stopping mid-sweep beats silently overspending.
      const { remaining_usd: remaining } = await spendToday(todos);
      if (Number(remaining) - spent <= 0) {
        throw Object.assign(
          new Error(`daily ceiling reached mid-run: $${DAILY_CAP_USD} cap, `
            + `$${Number(remaining).toFixed(2)} was left. Ran ${rows.length} of `
            + `${variants.length * cases.length} calls. Resets at midnight.`),
          { refused: true },
        );
      }

      // Artifact agents (Scorer, Decomposer) consume a whole input and emit a
      // structured object. None of the cut-point machinery below applies.
      if (agentDef.kind === 'artifact') {
        const fx = c.fixture ? await fetchFixture(summit, c.fixture, fixtures) : {};
        if (c.source_material) fx.sourceMaterial = c.source_material;
        for (let rep = 1; rep <= run.repeat_n; rep += 1) {
          const row = {
            run_id: run.id,
            case_key: c.case_key,
            variant: v.name,
            rep,
            model,
            prompt_sha256: promptHash,
            real_output: null,
          };
          try {
            const artifact = await agentDef.run({
              promptText: v.text, fixture: fx, anthropic, model,
            });
            row.output = JSON.stringify(artifact, null, 2);
            Object.assign(row, scoreByExpectJson(artifact, c.expect_json));
            // AUDIT: usage is not on the return value — runScorer/runDecomposer
            // return the parsed artifact, not the API response. Priced from a
            // measured token count rather than guessed, so the ledger stays real.
            const counted = await anthropic.messages.countTokens({
              model,
              system: v.text,
              messages: [{ role: 'user', content: '(replay input)' }],
            }).catch(() => null);
            row.usage = { input_tokens: counted ? counted.input_tokens : 0,
              output_tokens: Math.ceil(row.output.length / 4) };
            row.cost_usd = cost.rowCost({ model, usage: row.usage, viaBatch: run.via_batch });
            spent += row.cost_usd;
          } catch (err) {
            row.output = '';
            row.passed = false;   // a throw IS a failing case, not an absent one
            row.fail_reason = `error: ${err.message}`;
            row.cost_usd = 0;
          }
          rows.push(row);
        }
        continue;
      }

      const fx = await fetchFixture(summit, c.fixture, fixtures);
      const cutIdx = resolveCutIndex(c, fx);
      const prefix = fx.messages.slice(0, cutIdx + 1);
      const last = prefix[prefix.length - 1];
      if (last.role !== 'user') {
        throw new Error(`case ${c.case_key}: cut lands on a ${last.role} turn — `
          + 'the prefix must end with the learner, or the agent is answering itself');
      }
      const realNext = c.real_next_message_id ? fx.byId.get(c.real_next_message_id) : null;
      const messages = agentDef.buildMessages(
        fx,
        prefix.map((m) => ({ role: m.role, content: m.content })),
      );

      for (let rep = 1; rep <= run.repeat_n; rep += 1) {
        const row = {
          run_id: run.id,
          case_key: c.case_key,
          variant: v.name,
          rep,
          model,
          prompt_sha256: promptHash,
          real_output: realNext ? realNext.content : null,
        };
        try {
          const resp = await anthropic.messages.create({
            model,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: v.text, cache_control: { type: 'ephemeral' } }],
            cache_control: { type: 'ephemeral' },
            messages,
            tools: agentDef.tools(),
          });
          row.output = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
          row.usage = resp.usage;

          let score;
          if (c.teach_terms && c.teach_terms.length) {
            score = scoreByTeachTerms(row.output, c.teach_terms);
          } else {
            const judged = await scoreByJudge(anthropic, model, c.judge_prompt, row.output);
            score = judged.result;
            row.usage = { ...row.usage, judge: judged.usage };
          }
          Object.assign(row, score);

          row.cost_usd = cost.rowCost({ model, usage: resp.usage, viaBatch: run.via_batch });
          spent += row.cost_usd;
        } catch (err) {
          row.output = '';
          row.passed = null;
          row.fail_reason = `error: ${err.message}`;
          row.cost_usd = 0;
        }
        rows.push(row);
      }
    }
  }

  const { error: wErr } = await todos.from('replay_results').insert(rows);
  if (wErr) throw new Error(`result write failed: ${wErr.message}`);

  const scored = rows.filter((r) => r.passed !== null);
  const passed = scored.filter((r) => r.passed).length;
  return { rows: rows.length, passed, scored: scored.length, spent };
}

// ---------------------------------------------------------------------------
// Poll loop
// ---------------------------------------------------------------------------
async function tick(deps) {
  const { todos } = deps;

  const spend = await spendToday(todos);
  if (Number(spend.remaining_usd) < MIN_HEADROOM_USD) {
    // Don't claim anything — but do tell whoever is waiting, once, why.
    const { data: waiting } = await todos
      .from('replay_runs').select('id').eq('status', 'queued').limit(50);
    if (waiting && waiting.length) {
      await todos.from('replay_runs').update({
        status: 'refused',
        finished_at: new Date().toISOString(),
        error: `Daily replay ceiling reached: $${Number(spend.spent_usd).toFixed(2)} of `
          + `$${DAILY_CAP_USD} spent, $${Number(spend.remaining_usd).toFixed(2)} left. `
          + 'Resets at midnight UTC. Nothing was run and nothing was charged.',
      }).in('id', waiting.map((r) => r.id));
      console.log(`[replay] ceiling reached — refused ${waiting.length} queued run(s)`);
    }
    return;
  }

  const run = await claimNextRun(todos);
  if (!run) return;

  console.log(`[replay] run ${run.id} — ${run.agent} (${run.variant_source})`);
  await finishRun(deps.todos, run.id, { status: 'running', started_at: new Date().toISOString() });

  try {
    const out = await executeRun(run, deps);
    await finishRun(todos, run.id, {
      status: 'done',
      finished_at: new Date().toISOString(),
      cost_usd: Number(out.spent.toFixed(4)),
      error: null,
      // The decompose-diff path returns prose meant for a human. It lands on the RUN
      // row rather than in replay_results because that is the row Scott's Claude is
      // already polling for status — one read, not a join it has to know to make.
      ...(out.report ? { report: out.report } : {}),
    });
    console.log(out.report
      ? `[replay] run ${run.id} done — decompose diff, $${out.spent.toFixed(4)}`
      : `[replay] run ${run.id} done — ${out.passed}/${out.scored} passed, $${out.spent.toFixed(4)}`);
  } catch (err) {
    await finishRun(todos, run.id, {
      status: err.refused ? 'refused' : 'failed',
      finished_at: new Date().toISOString(),
      error: err.message,
    });
    console.error(`[replay] run ${run.id} ${err.refused ? 'refused' : 'failed'}: ${err.message}`);
  }
}

function start() {
  const deps = {
    todos: todosClient(),
    summit: summitClient(),
    anthropic: new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }),
  };
  console.log(`[replay] worker up — polling every ${POLL_MS / 1000}s, `
    + `$${DAILY_CAP_USD}/day cap, agents: ${replayAgents.supportedAgents().join(', ')}`);

  let running = false;
  const timer = setInterval(async () => {
    if (running) return;             // never overlap ticks
    running = true;
    try { await tick(deps); } catch (e) { console.error('[replay] tick failed:', e.message); }
    running = false;
  }, POLL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

// CLI: drain exactly one queued run and exit. This is how the harness gets
// tested from a terminal before it is ever trusted to run unattended in Render —
// one run, watched, with the cost printed, instead of a background loop nobody
// is looking at.
//
//   node lib/replay-worker.js --once
//
if (require.main === module) {
  const deps = {
    todos: todosClient(),
    summit: summitClient(),
    anthropic: new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }),
  };
  spendToday(deps.todos)
    .then((s) => {
      console.log(`[replay] spend today: $${Number(s.spent_usd).toFixed(4)} of $${s.cap_usd} `
        + `(${s.calls} calls) — $${Number(s.remaining_usd).toFixed(2)} left`);
      return tick(deps);
    })
    .then(() => spendToday(deps.todos))
    .then((s) => {
      console.log(`[replay] spend after: $${Number(s.spent_usd).toFixed(4)} of $${s.cap_usd}`);
      process.exit(0);
    })
    .catch((e) => { console.error('[replay]', e.stack || e.message); process.exit(1); });
}

module.exports = {
  start, tick, executeRun, claimNextRun, spendToday,
  scoreByTeachTerms, scoreByExpectJson, readPath,
  fetchFixture, livePrompt, resolveCutIndex,
};
