// PINNED BEHAVIOR — the professor's probe design session (lib/probe-design-chat.js).
//
// WHAT THIS PROTECTS. Written BEFORE the model-stream border refactor (2026-09-26),
// against the code as it stood. This consumer is the odd one out today: it walks the
// SDK stream with `for await` instead of toReadableStream(). Pins, from the outside:
//
//   * prose reaches the professor as 'delta' frames as it arrives; tool JSON NEVER does
//   * intake_complete advances the session to the Architect phase, and the Architect
//     runs in the same request
//   * a tool call cut off mid-JSON is reported as turn_truncated and NOT persisted —
//     reading it as "the model chose to chat" would loop forever at cost
//   * a tool-only turn persists a placeholder, never an empty assistant message
//   * TWO tool calls in one turn are also reported as turn_truncated (today's quirk:
//     the two JSON inputs are concatenated and never parse)
//   * this path writes NO token_usage rows (pre-existing: these calls are billed but
//     uncounted)
//
// HOW THE STREAM IS FAKED: the real SDK builds it (helpers/stream-fakes.js). Both
// `callModel` and `streamModel` are injected so the same test runs before and after.
//
// Run: node --test tests/contracts/stream-consumers-probe-design.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  sseOf, turnEvents, errorFrame, sdkStream, streamModelFrom, makeRes, captureTokenUsage, quietly,
} = require('./helpers/stream-fakes.js');

const chat = require('../../lib/probe-design-chat.js');
const { PHASES } = require('../../lib/probe-design-session.js');

const INTAKE_INPUT = '{"probe_mode":"gapfinder","coverage":"load_bearing","minutes_estimate":15}';

function harness(streams, { session = null } = {}) {
  const rec = { modelCalls: [], phases: [], exchanges: [], configs: [] };
  const queue = streams.slice();
  const callModel = async (sys, messages, opts) => {
    rec.modelCalls.push({ sys, messages, opts });
    return queue.shift() || sdkStream(turnEvents({ text: ['(no more scripted turns)'] }));
  };
  const deps = {
    isValidSessionId: () => true,
    loadPrompt: () => 'SYSTEM PROMPT',
    logger: { warn() {}, error() {}, log() {} },
    callModel,
    streamModel: streamModelFrom(callModel),
    db: {
      getSessionMeta: async () => session,
      mintProbeDesignSession: async () => true,
      updateSessionPhase: async ({ phase }) => { rec.phases.push(phase); return true; },
      recordChatExchange: async (a) => { rec.exchanges.push(a); return true; },
      getProbeMaterialConfig: async () => ({ payload: { decomposition: [], depth_target: 'd' }, status: 'ready', probeConfig: {}, title: 'M' }),
      setProbeConfig: async (m, u, c) => { rec.configs.push(c); return true; },
      publishProbeMaterial: async () => true,
      getProbeMaterialSourceText: async () => 'SOURCE',
      replaceProbePayload: async () => true,
    },
  };
  return { deps, rec };
}

async function run(streams, { messages = [{ role: 'user', content: 'hello' }], session = null } = {}) {
  const h = harness(streams, { session });
  const res = makeRes();
  const usage = captureTokenUsage();
  try {
    await quietly(() => chat.handleProbeDesignChat(
      { user_id: 'prof1', body: { sessionId: 's1', materialId: 'm1', messages } }, res, h.deps,
    ));
    return { ...h, res, usage: usage.rows };
  } finally { usage.restore(); }
}

const deltas = (res) => res.sse.filter((e) => e.type === 'delta').map((e) => e.text);

test('probe design: prose streams as it arrives and is persisted; nothing is billed', async () => {
  const r = await run([sdkStream(turnEvents({ text: ['How long ', 'do you have?'] }))]);
  assert.deepEqual(deltas(r.res), ['How long ', 'do you have?']);
  assert.equal(r.rec.exchanges.length, 1);
  assert.equal(r.rec.exchanges[0].agent, 'probe_intake');
  assert.equal(r.rec.exchanges[0].assistantContent, 'How long do you have?');
  assert.deepEqual(r.rec.phases, []);
  assert.equal(r.usage.length, 0, 'probe design writes no token_usage rows (pre-existing)');
  assert.equal(r.res.sse[r.res.sse.length - 1].type, 'done');
});

test('probe design: intake_complete advances to the Architect, which runs in the same request', async () => {
  const r = await run([
    sdkStream(turnEvents({ text: null, tools: [{ name: 'intake_complete', json: [INTAKE_INPUT.slice(0, 30), INTAKE_INPUT.slice(30)] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: ['Tell me which principles matter most.'] })),
  ]);
  assert.deepEqual(r.rec.phases, [PHASES.ARCHITECT]);
  assert.ok(r.res.sse.some((e) => e.type === 'phase' && e.phase === PHASES.ARCHITECT));
  assert.equal(r.rec.modelCalls.length, 2, 'the Architect ran without waiting for another message');
  // The settled intake is stashed for a resumed session.
  assert.deepEqual(r.rec.configs[0].pending_intake,
    { probe_mode: 'gapfinder', coverage: 'load_bearing', minutes_estimate: 15 });
  // A tool-only turn persists a placeholder, never ''.
  const intake = r.rec.exchanges.find((x) => x.agent === 'probe_intake');
  assert.equal(intake.assistantContent, '(intake_complete tool call — no prose this turn)');
  // Tool JSON never reached the professor.
  assert.ok(!deltas(r.res).some((t) => t.includes('probe_mode')));
  assert.deepEqual(deltas(r.res), ['Tell me which principles matter most.']);
});

test('probe design: a tool call cut off mid-JSON is turn_truncated and is not persisted', async () => {
  const r = await run([
    sdkStream(turnEvents({ text: ['Settling that now.'], tools: [{ name: 'intake_complete', json: ['{"probe_mode":"gapfin'], stop: false }] })),
  ]);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.deepEqual(r.rec.phases, []);
  assert.equal(r.rec.exchanges.length, 0);
  // COUNTER-EXAMPLE: treat unparseable tool JSON as "no tool" and the turn is persisted
  // as chat — the professor re-sends and the session loops at cost.
});

test('probe design: a tool call whose JSON is malformed (block closed) is also turn_truncated', async () => {
  const r = await run([
    sdkStream(turnEvents({ text: null, tools: [{ name: 'intake_complete', json: ['{"probe_mode":'] }], stop: 'tool_use' })),
  ]);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.deepEqual(r.rec.phases, []);
});

test('probe design: TWO tool calls in one Architect turn are reported as turn_truncated (today)', async () => {
  const r = await run([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'propose_scan', json: ['{"scope":"s"}'] },
        { name: 'recarve_flag', json: ['{"missing":"x"}'] },
      ],
      stop: 'tool_use',
    })),
  ], { session: { phase: PHASES.ARCHITECT, materialId: 'm1' } });
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.equal(r.rec.exchanges.length, 0);
  assert.equal(r.rec.configs.length, 0, 'nothing stashed, nothing re-carved');
});

test('probe design: a mid-stream API error ends the turn with handler_failed', async () => {
  const r = await run([sdkStream(sseOf(turnEvents({ text: ['Half'], endEarly: true })) + errorFrame())]);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'handler_failed'));
  assert.equal(r.rec.exchanges.length, 0);
});
