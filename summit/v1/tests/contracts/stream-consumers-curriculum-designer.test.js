// PINNED BEHAVIOR — the Curriculum Designer's streamed design turns
// (lib/curriculum-designer.js handleDesignChat).
//
// WHAT THIS PROTECTS. Written BEFORE the model-stream border refactor (2026-09-26),
// against the code as it stood. Pins, from the outside:
//
//   * what the learner sees (SSE 'token' frames) and what the transcript records
//   * what moves the session: intake_complete flips the phase to design_architect; a
//     valid propose_curriculum persists a draft and shows the Approve card
//   * the empty-turn diagnostics row (its token counts come straight off the stream)
//   * the IDLE WATCHDOG on the forced re-commit call: a stream that goes silent is
//     aborted, fails the turn loudly as recommit_failed, and writes NO token_usage row
//     (Taylor ruled 2026-09-15: a missing row is findable, a zero-output row lies)
//   * token_usage rows per call
//
// The watchdog value is the runner's MODEL_STREAM_IDLE_TIMEOUT_MS, read LAZILY per call
// from decompose-runner.js's exports — so a test can shrink it to 60ms by setting the
// property, and the refactor must keep reading that one value (ruling #58 moves the
// timer into the border; it does not add a second number).
//
// HOW THE STREAM IS FAKED: the real SDK builds it (helpers/stream-fakes.js). Both
// `callModel` and `streamModel` are injected so the same test runs before and after.
//
// Run: node --test tests/contracts/stream-consumers-curriculum-designer.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  turnEvents, sdkStream, streamModelFrom, makeRes, tokensOf, captureTokenUsage, quietly,
} = require('./helpers/stream-fakes.js');

const designer = require('../../lib/curriculum-designer.js');
const runner = require('../../lib/decompose-runner.js');

const SID = '11111111-2222-4333-8444-555555555555';

function harness({ phase, streams }) {
  const rec = { modelCalls: [], phases: [], sessionUpdates: [], exchanges: [], diags: [] };
  const queue = streams.slice();
  const callModel = async (sys, messages, opts) => {
    rec.modelCalls.push({ sys, messages, opts });
    return queue.shift();
  };
  const deps = {
    isValidSessionId: () => true,
    validateMaster: () => ({ valid: true }),
    PROPOSE_CURRICULUM_TOOL_SCHEMA: { type: 'object', properties: {} },
    callModel,
    streamModel: streamModelFrom(callModel),
    db: {
      isEnabled: () => true,
      getSessionMeta: async () => ({ phase, userId: 'owner', projectId: 'proj1', gameplan: null }),
      getProfile: async () => ({ consentResearch: false }),
      getProject: async (u, p) => ({ id: p, scopeDescription: 's' }),
      getProjectSourceText: async () => 'SRC',
      updateSessionPhase: async (a) => { rec.phases.push(a.phase); },
      updateSession: async (a) => { rec.sessionUpdates.push(a); },
      recordChatExchange: (a) => { rec.exchanges.push(a); },
      recordEmptyTurnDiag: (a) => { rec.diags.push(a); },
      insertSessionStub: async () => {},
    },
  };
  return { deps, rec };
}

async function turn({ phase, streams, messages = [{ role: 'user', content: 'hi' }] }) {
  const h = harness({ phase, streams });
  const res = makeRes();
  const usage = captureTokenUsage();
  try {
    const { logged } = await quietly(() => designer.handleDesignChat(
      { body: { messages, sessionId: SID, projectId: 'proj1' }, user_id: 'owner' }, res, h.deps,
    ));
    return { ...h, res, usage: usage.rows, logged };
  } finally { usage.restore(); }
}

const MASTER = {
  scope: 'x',
  decomposition: [{ unit_id: 'p1', label: 'A', depends_on: [] }],
  curriculum: [{ session_index: 1, units: ['p1'], focus: 'f', rationale: 'r' }],
};

// ── intake ──────────────────────────────────────────────────────────────────────────

test('designer intake: a prose turn streams, is persisted, bills, and moves nothing', async () => {
  const r = await turn({ phase: 'design', streams: [sdkStream(turnEvents({ text: ['What are ', 'you learning?'] }))] });
  assert.equal(tokensOf(r.res), 'What are you learning?');
  assert.deepEqual(r.res.sse.filter((e) => e.type === 'token').map((e) => e.content), ['What are ', 'you learning?']);
  assert.deepEqual(r.rec.phases, []);
  assert.equal(r.rec.exchanges.length, 1);
  assert.equal(r.rec.exchanges[0].assistantContent, 'What are you learning?');
  assert.equal(r.usage.length, 1);
  assert.equal(r.usage[0].endpoint, 'architect');
  assert.equal(r.usage[0].inputTokens, 604);
  assert.equal(r.usage[0].outputTokens, 81);
});

test('designer intake: intake_complete flips the session to the Architect and signals the client', async () => {
  const r = await turn({
    phase: 'design',
    streams: [sdkStream(turnEvents({ text: ['Great, handing you over.'], tools: [{ name: 'intake_complete', json: ['{}'] }], stop: 'tool_use' }))],
  });
  assert.deepEqual(r.rec.phases, ['design_architect']);
  assert.ok(r.res.sse.some((e) => e.type === 'intake_complete'));
});

// RULING #64 (2026-09-27) CONFIRMS THIS PIN: the designer's intake_complete takes no
// arguments, so it is a pure signal and a truncated one may still hand over.
test('designer intake: a stream that ends mid-way through intake_complete STILL flips the phase (#64: no-argument tool)', async () => {
  // SESSION-STATE PIN. Today the intake branch reads only "was the tool detected", and
  // detection happens when the tool block STARTS. Ruling #57 surfaces a tool when its
  // block ends; if the border reads a block cut off by the stream closing as "never
  // happened", this goes red — a mandatory stop, not a test to adjust.
  const r = await turn({
    phase: 'design',
    streams: [sdkStream(turnEvents({ text: ['Handing over.'], tools: [{ name: 'intake_complete', json: ['{'], stop: false }] }))],
  });
  assert.deepEqual(r.rec.phases, ['design_architect']);
  assert.ok(r.res.sse.some((e) => e.type === 'intake_complete'));
});

// ── architect ───────────────────────────────────────────────────────────────────────

test('designer architect: a valid propose_curriculum persists the draft and shows the Approve card', async () => {
  const r = await turn({
    phase: 'design_architect',
    messages: [{ role: 'user', content: 'looks good' }],
    streams: [sdkStream(turnEvents({
      text: ['Here is the arc.'],
      tools: [{ name: 'propose_curriculum', json: [JSON.stringify(MASTER).slice(0, 20), JSON.stringify(MASTER).slice(20)] }],
      stop: 'tool_use',
    }))],
  });
  assert.ok(r.res.sse.some((e) => e.type === 'proposal_ready'));
  assert.equal(r.rec.sessionUpdates.length, 1);
  assert.deepEqual(r.rec.sessionUpdates[0].gameplan, MASTER);
  assert.equal(tokensOf(r.res), 'Here is the arc.');
});

test('designer architect: a propose_curriculum that does not parse is a loud proposal_error, not chat', async () => {
  const r = await turn({
    phase: 'design_architect',
    messages: [{ role: 'user', content: 'looks good' }],
    streams: [sdkStream(turnEvents({ text: ['Locking it.'], tools: [{ name: 'propose_curriculum', json: ['{"scope":'] }], stop: 'tool_use' }))],
  });
  assert.deepEqual(r.res.sse.find((e) => e.type === 'proposal_error'), { type: 'proposal_error', reason: 'unparsed' });
  assert.equal(r.rec.sessionUpdates.length, 0);
});

test('designer architect: an empty turn is a loud proposal_error and writes the diagnostics row from the stream', async () => {
  const r = await turn({
    phase: 'design_architect',
    messages: [{ role: 'user', content: 'looks good' }],
    streams: [sdkStream(turnEvents({ text: null, usage: { input: 900, output: 2 } }))],
  });
  assert.deepEqual(r.res.sse.find((e) => e.type === 'proposal_error'), { type: 'proposal_error', reason: 'empty_turn' });
  assert.equal(r.rec.diags.length, 1);
  const d = r.rec.diags[0];
  assert.equal(d.stopReason, 'end_turn');
  assert.equal(d.inputTokens, 900);
  assert.equal(d.outputTokens, 2);
  assert.equal(d.textDeltaCount, 0);
  // COUNTER-EXAMPLE: stop reading usage off message_delta and outputTokens is null —
  // the diagnostic that tells "model said nothing" from "text got lost" goes blind.
});

test('designer architect: a text delta count reaches the diagnostics row on a header-only turn', async () => {
  const r = await turn({
    phase: 'design_architect',
    messages: [{ role: 'user', content: 'looks good' }],
    streams: [sdkStream(turnEvents({ text: ['[Master — Architect — ', 'Draft]'] }))],
  });
  assert.equal(r.rec.diags.length, 1);
  assert.equal(r.rec.diags[0].textDeltaCount, 2);
});

// ── the idle watchdog (forced re-commit) ────────────────────────────────────────────

// A 5s ceiling: without it, a watchdog that never arms makes this test HANG rather than fail.
test('designer watchdog: a re-commit stream that goes silent is aborted, fails loudly, and bills nothing', { timeout: 5000 }, async () => {
  const saved = runner.MODEL_STREAM_IDLE_TIMEOUT_MS;
  runner.MODEL_STREAM_IDLE_TIMEOUT_MS = 60;
  const stalled = sdkStream(turnEvents({ text: null, tools: [{ name: 'propose_curriculum', json: ['{"scope":'], stop: false }] }), { stall: true });
  try {
    const r = await turn({
      phase: 'design_architect',
      messages: [{ role: 'user', content: 'looks good' }],
      streams: [
        // An Approval-header turn with no tool call → the forced re-commit fires.
        sdkStream(turnEvents({ text: ['[Master — Architect — Approval]\n\nLocking it in now.'] })),
        stalled,
      ],
    });
    assert.equal(r.rec.modelCalls.length, 2, 'the re-commit fired');
    assert.deepEqual(r.res.sse.find((e) => e.type === 'proposal_error'), { type: 'proposal_error', reason: 'recommit_failed' });
    assert.equal(stalled.wasAborted(), true, 'the silent request is cancelled, not abandoned');
    // The first (healthy) call bills; the aborted re-commit writes NO row.
    assert.deepEqual(r.usage.map((u) => u.endpoint), ['architect']);
    assert.ok(r.logged.some(([, line]) => /stream idle >60ms/.test(line)), 'the stall is named in the logs');
    assert.equal(r.rec.sessionUpdates.length, 0);
    // The learner saw the Approval prose, and the transcript keeps it.
    assert.equal(r.rec.exchanges[0].assistantContent, '[Master — Architect — Approval]\n\nLocking it in now.');
  } finally {
    runner.MODEL_STREAM_IDLE_TIMEOUT_MS = saved;
  }
  // COUNTER-EXAMPLE: abort without throwing and the stalled call reads as a clean
  // end-of-stream → recommit_no_tool, blaming the model for a stall the timer caused.
});

test('designer watchdog: a slow but LIVE re-commit is not cut short, and it bills', { timeout: 5000 }, async () => {
  const saved = runner.MODEL_STREAM_IDLE_TIMEOUT_MS;
  runner.MODEL_STREAM_IDLE_TIMEOUT_MS = 60;
  try {
    const r = await turn({
      phase: 'design_architect',
      messages: [{ role: 'user', content: 'looks good' }],
      streams: [
        sdkStream(turnEvents({ text: ['[Master — Architect — Approval]\n\nLocking it in now.'] })),
        sdkStream(turnEvents({ text: null, tools: [{ name: 'propose_curriculum', json: [JSON.stringify(MASTER)] }], stop: 'tool_use' })),
      ],
    });
    assert.ok(r.res.sse.some((e) => e.type === 'proposal_ready'));
    assert.deepEqual(r.usage.map((u) => u.endpoint), ['architect', 'architect-recommit']);
    assert.deepEqual(r.rec.sessionUpdates[0].gameplan, MASTER);
  } finally {
    runner.MODEL_STREAM_IDLE_TIMEOUT_MS = saved;
  }
});
