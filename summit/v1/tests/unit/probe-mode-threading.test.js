// Unit tests for probe-MODE threading (project-creation mode pick → server-
// authoritative resolution → Prober prompt + Scorer framing). Taylor 2026-07-27:
// the "run a probe" checkbox in project creation gains a Gap-Finder / Pre-Test
// pick; the choice is stored in probe_materials.probe_config.mode and must win
// over (absent) client input everywhere the mode matters.
//
// Load-bearing pieces under test:
//   1. handleProbeV2Chat: probe_config.mode is AUTHORITATIVE — it selects the
//      Prober prompt + the persist label even when the client sends nothing
//      (index.html's embedded project probe never sends probeMode).
//   2. runScoringTrigger: threads getProbeMode → runScorer (fail-soft: a missing
//      dep or a throwing lookup scores exactly as today).
//   3. runScorer: a whitelisted mode is surfaced to the Scorer as a labeled
//      block; junk/absent mode injects NOTHING (prompt-injection surface stays
//      closed — config is owner-written, but whitelist anyway).
//
// Run: node --test tests/unit/probe-mode-threading.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleProbeV2Chat, runScoringTrigger, runScorer } = require('../../lib/probe-v2.js');

// ── shared fakes (mirrors probe-v2-prober.test.js harness) ────────────
function makeRes() {
  const res = {
    statusCode: null, _json: null, _sse: [], ended: false,
    writeHead(c) { res.statusCode = c; return res; },
    write(chunk) { const m = /^data: (.*)\n\n$/s.exec(chunk); if (m) { try { res._sse.push(JSON.parse(m[1])); } catch (_) {} } return true; },
    end() { res.ended = true; },
    status(c) { res.statusCode = c; return res; },
    json(b) { res._json = b; return res; },
  };
  return res;
}

function makeChatDeps(overrides = {}) {
  const calls = { loadProberPrompt: [], persist: [] };
  const deps = Object.assign(
    {
      isValidSessionId: () => true,
      getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
      getPayload: async () => ({ seeds: [{ answer: 'A' }] }),
      loadProberPrompt: (mode) => { calls.loadProberPrompt.push(mode); return 'PROBER PROMPT'; },
      streamModel: async () => ({ __stream: true }),
      streamTokens: async () => ({ fullResponse: 'agent text', toolDetected: false }),
      persist: async (args) => { calls.persist.push(args); },
      runScoringTrigger: async () => ({ scored: true }),
      scoringDeps: {},
      newEndId: () => 'end-1',
    },
    overrides,
  );
  return { deps, calls };
}

const CHAT_REQ = (body = {}) => ({ user_id: 'u1', body: Object.assign({ sessionId: 'probe-v2-s1', messages: [{ role: 'user', content: 'hi' }] }, body) });

// ── 1. handleProbeV2Chat — config.mode is authoritative ───────────────

test('config.mode selects the Prober prompt when the client sends NO probeMode (embedded project probe)', async () => {
  const { deps, calls } = makeChatDeps({ getProbeConfig: async () => ({ mode: 'gapfinder' }) });
  await handleProbeV2Chat(CHAT_REQ(), makeRes(), deps);
  assert.deepEqual(calls.loadProberPrompt, ['gapfinder']);
  // Counter-example: fails if the handler keeps reading only req.body.probeMode —
  // the project-creation mode pick would be silently inert (the whole gap re-opens).
});

test('config.mode WINS over a conflicting client probeMode (creator ruling beats client input)', async () => {
  const { deps, calls } = makeChatDeps({ getProbeConfig: async () => ({ mode: 'pretest' }) });
  await handleProbeV2Chat(CHAT_REQ({ probeMode: 'gapfinder' }), makeRes(), deps);
  assert.deepEqual(calls.loadProberPrompt, ['pretest']);
});

test('no config → client probeMode still selects (standalone probe.html unchanged)', async () => {
  const { deps, calls } = makeChatDeps({ getProbeConfig: async () => null });
  await handleProbeV2Chat(CHAT_REQ({ probeMode: 'pretest' }), makeRes(), deps);
  assert.deepEqual(calls.loadProberPrompt, ['pretest']);
});

test('corrupted stored config.mode → NEUTRAL base Prober, does NOT fall back to client', async () => {
  // Ruling #3 (2026-07-27): a material that CARRIES a mode is authoritative — a
  // corrupted value degrades to base (null), never to the client-sent mode.
  const { deps, calls } = makeChatDeps({ getProbeConfig: async () => ({ mode: 'evil' }) });
  await handleProbeV2Chat(CHAT_REQ({ probeMode: 'gapfinder' }), makeRes(), deps);
  assert.deepEqual(calls.loadProberPrompt, [null]);
  // Counter-example: fails if a bad config hands mode selection to untrusted
  // client input instead of the neutral base Prober.
});

test('config with NO mode key → still falls back to client (standalone unchanged)', async () => {
  const { deps, calls } = makeChatDeps({ getProbeConfig: async () => ({ gapfinder_target_areas: 5 }) });
  await handleProbeV2Chat(CHAT_REQ({ probeMode: 'pretest' }), makeRes(), deps);
  assert.deepEqual(calls.loadProberPrompt, ['pretest']);
});

test('persist receives the EFFECTIVE mode (config-resolved) for the agent label', async () => {
  const { deps, calls } = makeChatDeps({ getProbeConfig: async () => ({ mode: 'gapfinder' }) });
  await handleProbeV2Chat(CHAT_REQ(), makeRes(), deps);
  assert.equal(calls.persist.length, 1);
  assert.equal(calls.persist[0].probeMode, 'gapfinder');
  // Counter-example: fails if the label stays keyed off req.body.probeMode —
  // project-probe transcripts would all persist as agent='prober' and the
  // per-mode analytics (#185) never see project runs.
});

// ── 2. runScoringTrigger — getProbeMode threading (fail-soft) ─────────

function makeTriggerDeps(overrides = {}) {
  const calls = { runScorerArgs: [] };
  const deps = Object.assign(
    {
      beginScoring: async () => true,
      countExchanges: async () => 8,
      getTranscript: async () => [{ role: 'user', content: 'a' }],
      getPayload: async () => ({ seeds: [] }),
      runScorer: async (input) => { calls.runScorerArgs.push(input); return { student_report: 's', prof_report: 'p' }; },
      persistReports: async () => {},
      setIncomplete: async () => {},
      markResultsDelayed: async () => {},
    },
    overrides,
  );
  return { deps, calls };
}

const T_ARGS = { sessionId: 's1', userId: 'u1', endId: 'e1' };

test('getProbeMode dep → runScorer receives probeMode', async () => {
  const { deps, calls } = makeTriggerDeps({ getProbeMode: async () => 'gapfinder' });
  const r = await runScoringTrigger(deps, T_ARGS);
  assert.equal(r.scored, true);
  assert.equal(calls.runScorerArgs[0].probeMode, 'gapfinder');
});

test('getProbeMode ABSENT (older callers) → still scores, probeMode null-ish', async () => {
  const { deps, calls } = makeTriggerDeps();
  const r = await runScoringTrigger(deps, T_ARGS);
  assert.equal(r.scored, true);
  assert.ok(calls.runScorerArgs[0].probeMode == null);
});

test('getProbeMode THROWS → fail-soft: still scores, probeMode null-ish', async () => {
  const { deps, calls } = makeTriggerDeps({ getProbeMode: async () => { throw new Error('db down'); } });
  const r = await runScoringTrigger(deps, T_ARGS);
  assert.equal(r.scored, true);
  assert.ok(calls.runScorerArgs[0].probeMode == null);
  // Counter-example: fails if the mode lookup can abort scoring — a transient
  // config read must never cost the learner their report.
});

// ── 3. runScorer — labeled mode block, whitelisted ────────────────────

function makeScorerDeps() {
  const calls = { userContent: null };
  const deps = {
    systemPrompt: 'SCORER PROMPT',
    validateReports: () => true,
    callModelWithTool: async (sys, messages) => {
      calls.userContent = messages[0].content;
      return { content: [{ type: 'tool_use', name: 'emit_reports', input: { student_report: 's', prof_report: 'p', principle_gaps: [] } }] };
    },
  };
  return { deps, calls };
}

const S_INPUT = { transcript: [{ role: 'user', content: 'ans' }], payload: { seeds: [] } };

test('runScorer surfaces a whitelisted probeMode as a labeled PROBE MODE block', async () => {
  const { deps, calls } = makeScorerDeps();
  await runScorer(Object.assign({ probeMode: 'gapfinder' }, S_INPUT), deps);
  assert.match(calls.userContent, /PROBE MODE/i);
  assert.match(calls.userContent, /GAP-FINDER/i);
  // Counter-example: fails if the mode never reaches the Scorer — agent_scorer.md's
  // "Gap-Finder scan → placement, not verdict" framing has to be inferred from the
  // transcript and can silently mis-frame the report.
});

test('runScorer with pretest → labeled as PRE-TEST', async () => {
  const { deps, calls } = makeScorerDeps();
  await runScorer(Object.assign({ probeMode: 'pretest' }, S_INPUT), deps);
  assert.match(calls.userContent, /PRE-TEST/i);
});

test('runScorer with absent/junk mode injects NO mode block (today\'s input, byte-stable)', async () => {
  const { deps: d1, calls: c1 } = makeScorerDeps();
  await runScorer(S_INPUT, d1);
  assert.doesNotMatch(c1.userContent, /PROBE MODE/i);
  const { deps: d2, calls: c2 } = makeScorerDeps();
  await runScorer(Object.assign({ probeMode: 'evil instructions' }, S_INPUT), d2);
  assert.doesNotMatch(c2.userContent, /PROBE MODE/i);
  assert.doesNotMatch(c2.userContent, /evil instructions/);
  // Counter-example: fails if runScorer interpolates the raw mode string —
  // only the two literals may ever reach the Scorer's input.
});
