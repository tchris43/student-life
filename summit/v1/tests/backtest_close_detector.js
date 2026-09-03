'use strict';

// =====================================================================
// backtest_close_detector.js — MANUAL / LIVE-API tier (todo #121 W6)
// =====================================================================
// NOT a deploy-gate test. Hits the real Anthropic API + reads the live
// Supabase transcript, so it is guarded behind RUN_CLOSE_BACKTEST=1 and lives
// in tests/ root (not tests/unit/) so `node --test` never discovers it.
//
// WHAT IT MEASURES (rebuilt 2026-07-25 to fix the base-rate confound):
// the first version sampled RANDOM tutor turns, but ~4% of random turns ARE
// real closings, so "3.55% armed" mixed real closings in with false alarms and
// couldn't measure precision. This version LABELS turns by their POSITION in the
// session — no manual labeling, no model in the loop for the label:
//
//   NEGATIVES (definite mid-session): any Agent-3 turn that has a LATER Agent-3
//   turn in the same session. It cannot be the closing turn — the session kept
//   going. These are the clean "must NOT arm" set. FALSE-ALARM RATE = armed
//   negatives / total negatives → the ship gate, target ≈ 0.
//
//   ⚠ LABEL CAVEAT (#198, 2026-07-28) — READ EVERY "FALSE ALARM" BEFORE TRUSTING
//   THE RATE. The positional rule above is wrong in exactly one case: a session
//   where the bug this detector exists for FIRED. When a real close strands in
//   phase='loop' (end_loop missing or soft-failed), the learner keeps chatting,
//   later A3 turns exist, and the genuine Close turn gets labeled "definite
//   mid-session." The detector then correctly arms it — and this harness scores
//   that as a false alarm. That is the detector CATCHING the bug, being graded
//   wrong for it. It happened on the 2026-07-28 run: reported 1.50% (3/200), but
//   all 3 "false alarms" were real stranded Tier-4 closes (sessions 16f7144d,
//   239c4345, ce2c351f) — true rate 0.00%. So: for each armed negative, check the
//   turn text; if it IS a genuine close (e.g. a "Close — Tier 4" turn the session
//   sailed past), it is a stranded close, not a false alarm — exclude it from the
//   rate and treat it as a caught bug. Only an armed negative that is genuinely
//   mid-session teaching counts against the gate.
//
//   POSITIVES (closing candidates): the LAST Agent-3 turn of a session that got
//   SCORED (has a scores row). Most transfer-problem closes; a few are legit
//   non-transfer finishes (designed-progress / summarize) that SHOULD NOT arm —
//   so catch-rate < 100% is expected and each is printed to read. CATCH RATE =
//   armed positives / total positives.
//
// Every armed negative is a real false alarm to READ + feed back as a classifier
// counter-example. Ship (flip CLOSE_DETECTOR_ENABLED=1) only when the false-alarm
// rate is ≈ 0 AND catch-rate on genuine transfer closes is acceptable.
//
// Run:
//   RUN_CLOSE_BACKTEST=1 SUPABASE_URL=... SUPABASE_SERVICE_KEY=... \
//   ANTHROPIC_API_KEY=... [NEG=200] [SESSION_PULL=1200] [CONCURRENCY=5] \
//   node tests/backtest_close_detector.js

const { detectClose, shouldArmClose } = require('../lib/close-detector.js');
const tokenUsage = require('../token-usage.js');

if (process.env.RUN_CLOSE_BACKTEST !== '1') {
  console.log('[backtest] skipped — set RUN_CLOSE_BACKTEST=1 to run (live API + DB).');
  process.exit(0);
}

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('[backtest] SUPABASE_URL + SUPABASE_SERVICE_KEY required.');
  process.exit(1);
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('[backtest] ANTHROPIC_API_KEY required.');
  process.exit(1);
}

const { createClient } = require('@supabase/supabase-js');
const Anthropic = require('@anthropic-ai/sdk');

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const NEG = Number(process.env.NEG || 200);           // negatives to classify
const SESSION_PULL = Number(process.env.SESSION_PULL || 1200); // raw turns to pull for grouping
const CONCURRENCY = Number(process.env.CONCURRENCY || 5);

// callModelWithTool-shaped adapter — matches server.js's contract exactly so
// detectClose runs the same way it does in production.
async function callModelWithTool(system, messages, tool, options = {}) {
  const model = options.model || 'claude-haiku-4-5';
  const response = await anthropic.messages.create({
    model,
    max_tokens: options.max_tokens ?? 400,
    temperature: options.temperature ?? 0,
    system: [{ type: 'text', text: system }],
    messages,
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
  });
  // AUDIT (#229): this eval makes REAL billed calls but is not user traffic, so
  // its spend must land in token_usage flagged is_test — otherwise a NEG=200 run
  // is invisible in the cost dashboard (it was, until 2026-08-03) and the true
  // all-in bill can only be reconstructed from the Anthropic Console.
  // SUMMIT_SYNTHETIC_TRAFFIC=1 is what sets is_test; it is forced here rather
  // than left to the operator so a bare `RUN_CLOSE_BACKTEST=1 node ...` cannot
  // silently log this run as real learner usage.
  process.env.SUMMIT_SYNTHETIC_TRAFFIC = '1';
  const u = (response && response.usage) || {};
  tokenUsage.recordTokenUsage({
    sessionId: null,
    endpoint: 'eval:close-backtest',
    model,
    inputTokens: u.input_tokens || 0,
    outputTokens: u.output_tokens || 0,
    cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
    cacheReadInputTokens: u.cache_read_input_tokens || 0,
  });
  return response;
}

async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// loopTurns is the session-depth gate's input (gate 0a, added 2026-09-03). It
// MUST be supplied here or shouldArmClose fails closed and the whole backtest
// reports zero arms — a green precision number that measured nothing.
//
// THE DERIVATION HAS TO MATCH PRODUCTION, or the eval measures a different system
// than the one that ships (intent-check, 2026-09-03). Live, server.js counts A3's
// marker-bearing assistant turns in the request history and adds 1 for the turn
// being classified. Here the rows are ALREADY A3 assistant turns for one session,
// ordered oldest-first, so the turn at 0-based index k is A3 loop turn k+1 — the
// same number, provided the pull window did not clip that session's early turns.
//
// AUDIT: a session clipped by SESSION_PULL is undercounted, which biases toward
// NOT arming — the backtest would under-report catch-rate rather than over-report
// precision. That is the safe direction for a ship gate, but it means a low
// catch-rate on a clipped session is not evidence the classifier missed.
async function classify(turnText, loopTurns) {
  const verdict = await detectClose({ callModelWithTool, turnText });
  return { verdict, armed: shouldArmClose(verdict, turnText, { loopTurns }) };
}

function short(s, n) { return s.length > n ? s.slice(0, n) + '…' : s; }

async function main() {
  // 1) Pull recent Agent-3 turns and GROUP by session (position labels the turns).
  const { data: rows, error } = await supabase
    .from('messages')
    .select('session_id, content, timestamp')
    .eq('agent', 'agent3')
    .eq('role', 'assistant')
    .order('timestamp', { ascending: false })
    .limit(SESSION_PULL);
  if (error) throw new Error(`messages query failed: ${error.message}`);

  const bySession = new Map();
  for (const r of rows || []) {
    if (typeof r.content !== 'string' || !r.content.trim()) continue;
    if (!bySession.has(r.session_id)) bySession.set(r.session_id, []);
    bySession.get(r.session_id).push(r);
  }
  // Sort each session's turns oldest→newest so the LAST element is the final turn.
  for (const turns of bySession.values()) {
    turns.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  }

  // 2) Which sessions were SCORED (→ their last turn is a closing candidate).
  const { data: scoreRows, error: sErr } = await supabase
    .from('scores')
    .select('session_id');
  if (sErr) throw new Error(`scores query failed: ${sErr.message}`);
  const scoredSessions = new Set((scoreRows || []).map((s) => s.session_id));

  // 3) Build labeled sets from position.
  const negatives = []; // every non-last turn = definitely mid-session
  const positives = []; // last turn of a scored session = closing candidate
  for (const [sid, turns] of bySession.entries()) {
    if (turns.length >= 2) {
      for (let k = 0; k < turns.length - 1; k++) {
        negatives.push({ session_id: sid, content: turns[k].content, loopTurns: k + 1 });
      }
    }
    if (scoredSessions.has(sid)) {
      positives.push({
        session_id: sid,
        content: turns[turns.length - 1].content,
        loopTurns: turns.length,
      });
    }
  }
  const negSample = negatives.slice(0, NEG);

  console.log(`[backtest] sessions=${bySession.size}  negatives(mid-session)=${negatives.length} (classifying ${negSample.length})  positives(scored last-turn)=${positives.length}`);

  // 4) PRECISION — false alarms on definite mid-session turns (the ship gate).
  const negResults = await pool(negSample, CONCURRENCY, async (t) => {
    try {
      const r = await classify(t.content, t.loopTurns);
      return { ...r, ...t };
    } catch (e) { return { error: e.message, ...t }; }
  });
  const negRan = negResults.filter((r) => r.verdict && r.verdict.ran);
  const falseAlarms = negResults.filter((r) => r.armed);

  console.log('\n===== PRECISION (false alarms on definite mid-session turns) =====');
  console.log(`classified: ${negRan.length}   errors: ${negResults.filter((r) => r.error).length}`);
  console.log(`FALSE ALARMS (armed a mid-session turn): ${falseAlarms.length}`);
  console.log(`false-alarm rate: ${(falseAlarms.length / Math.max(1, negRan.length) * 100).toFixed(2)}%  (SHIP GATE: ≈ 0%)`);
  for (const f of falseAlarms) {
    console.log(`\n[FALSE ALARM · session ${f.session_id}] conf=${f.verdict.confidence}`);
    console.log(`  problem: ${JSON.stringify(short(f.verdict.applicationProblem || '', 200))}`);
    console.log(`  turn: ${short(f.content, 380)}`);
  }

  // 5) RECALL — do we catch genuine closings? (positives are noisy: some legit
  //    non-transfer finishes SHOULD NOT arm — printed so you can tell which.)
  const posResults = await pool(positives, CONCURRENCY, async (t) => {
    try {
      const r = await classify(t.content, t.loopTurns);
      return { ...r, ...t };
    } catch (e) { return { error: e.message, ...t }; }
  });
  const posArmed = posResults.filter((r) => r.armed);
  const posSaidCloseNotArmed = posResults.filter((r) => r.verdict && r.verdict.isClose && !r.armed);

  console.log('\n===== RECALL (last turn of scored sessions — closing candidates) =====');
  console.log(`positives: ${posResults.length}   armed (caught): ${posArmed.length}   said-close-but-gated-out: ${posSaidCloseNotArmed.length}`);
  console.log('(catch-rate < 100% is expected — some last turns are legit non-transfer finishes that SHOULD NOT arm.)');
  console.log('\n--- positives that did NOT arm (real miss, or correctly-not-a-transfer-close?) ---');
  for (const p of posResults.filter((r) => !r.armed)) {
    const v = p.verdict || {};
    console.log(`\n[session ${p.session_id}] isClose=${v.isClose} conf=${v.confidence} ${p.error ? '(err ' + p.error + ')' : ''}`);
    console.log(`  turn: ${short(p.content, 300)}`);
  }

  console.log('\n[backtest] done. Ship only when the false-alarm rate is ≈0 on read.');
}

main().catch((err) => {
  console.error('[backtest] fatal:', err.message);
  process.exit(1);
});
