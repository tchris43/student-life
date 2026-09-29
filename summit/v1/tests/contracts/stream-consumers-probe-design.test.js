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
//   * propose_scan + recarve_flag in one turn runs the recarve and discards the
//     proposal (ruling #65); any other two tool calls are still turn_truncated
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

// RULING #65 (2026-09-27) CHANGED THIS PIN. It used to assert that propose_scan +
// recarve_flag in one Architect turn was reported as turn_truncated. Now the
// recarve_flag is acted on and the proposal discarded, with no error.
test('probe design: propose_scan AND recarve_flag in one Architect turn → the recarve runs, the proposal is discarded (#65)', async () => {
  const r = await run([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'propose_scan', json: ['{"scope":"s"}'] },
        { name: 'recarve_flag', json: ['{"missing":"condition variables"}'] },
      ],
      stop: 'tool_use',
    })),
  ], { session: { phase: PHASES.ARCHITECT, materialId: 'm1' } });
  assert.ok(!r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'), 'no turn_truncated');
  assert.deepEqual(r.res.sse.find((e) => e.type === 'recarve_requested'),
    { type: 'recarve_requested', detail: { missing: 'condition variables' } });
  assert.ok(!r.res.sse.some((e) => e.type === 'plan'), 'the proposal is never shown');
  assert.ok(!r.rec.configs.some((c) => c && c.pending_scan_plan), 'the proposal is never stashed');
  // COUNTER-EXAMPLE: fall back to "two calls → turn_truncated" and the first assertion
  // goes red; act on the LAST call instead of recarve_flag and, with the calls in the
  // other order, the proposal is displayed.
});

test('probe design: the same pair in the OTHER order also recarves (#65)', async () => {
  const r = await run([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'recarve_flag', json: ['{"missing":"x"}'] },
        { name: 'propose_scan', json: ['{"scope":"s"}'] },
      ],
      stop: 'tool_use',
    })),
  ], { session: { phase: PHASES.ARCHITECT, materialId: 'm1' } });
  assert.ok(r.res.sse.some((e) => e.type === 'recarve_requested'));
  assert.ok(!r.res.sse.some((e) => e.type === 'plan'));
});

test('probe design: any OTHER two tool calls in one turn are still turn_truncated (#65 is narrow)', async () => {
  const r = await run([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'propose_scan', json: ['{"scope":"a"}'] },
        { name: 'propose_scan', json: ['{"scope":"b"}'] },
      ],
      stop: 'tool_use',
    })),
  ], { session: { phase: PHASES.ARCHITECT, materialId: 'm1' } });
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.equal(r.rec.configs.length, 0);
});

test('probe design: the pair with a TRUNCATED recarve_flag is still turn_truncated (#64 wins)', async () => {
  const r = await run([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'propose_scan', json: ['{"scope":"s"}'] },
        { name: 'recarve_flag', json: ['{"missing":'] },
      ],
      stop: 'tool_use',
    })),
  ], { session: { phase: PHASES.ARCHITECT, materialId: 'm1' } });
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.ok(!r.res.sse.some((e) => e.type === 'recarve_requested'));
});

test('probe design: a TRUNCATED propose_scan beside a clean recarve_flag is still turn_truncated (#64 wins over #65)', async () => {
  // #65 only applies when BOTH calls arrived complete; a cut-off data-carrying call
  // fails the turn under #64 even when its sibling is clean.
  const r = await run([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'propose_scan', json: ['{"scope":'] },
        { name: 'recarve_flag', json: ['{"missing":"x"}'] },
      ],
      stop: 'tool_use',
    })),
  ], { session: { phase: PHASES.ARCHITECT, materialId: 'm1' } });
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.ok(!r.res.sse.some((e) => e.type === 'recarve_requested'));
  // COUNTER-EXAMPLE: drop the "both complete" condition from #65 and the recarve runs
  // off a turn whose other call was cut off.
});

// RULING #67 (2026-09-28): the CHAINED Architect pass (run straight after the Intake
// settles) has no re-carve handling, so a recarve_flag there — as the #65 pair, or
// alone — fails the turn visibly. It must never fall through to a silent no-op.
test('probe design (chained pass): propose_scan + recarve_flag fails VISIBLY as turn_truncated (#67)', async () => {
  const r = await run([
    sdkStream(turnEvents({ text: null, tools: [{ name: 'intake_complete', json: ['{\"probe_mode\":\"gapfinder\",\"coverage\":\"load_bearing\",\"minutes_estimate\":15}'] }], stop: 'tool_use' })),
    sdkStream(turnEvents({
      text: ['Here is the scan, and one gap to add.'],
      tools: [
        { name: 'propose_scan', json: ['{"scope":"s"}'] },
        { name: 'recarve_flag', json: ['{"missing":"x"}'] },
      ],
      stop: 'tool_use',
    })),
  ]);
  assert.equal(r.rec.modelCalls.length, 2, 'the chained Architect pass ran');
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'), 'the failure is visible');
  assert.ok(!r.res.sse.some((e) => e.type === 'plan'), 'no plan shown');
  assert.ok(!r.res.sse.some((e) => e.type === 'recarve_requested'), 'no re-carve on this path');
  // COUNTER-EXAMPLE: drop the #67 guard and the pair falls through to decideDesignTurn's
  // 'recarve', which this pass does not handle — no error, no plan, a silent dead end.
});

test('probe design (chained pass): a LONE recarve_flag also fails visibly (#67)', async () => {
  const r = await run([
    sdkStream(turnEvents({ text: null, tools: [{ name: 'intake_complete', json: ['{\"probe_mode\":\"gapfinder\",\"coverage\":\"load_bearing\",\"minutes_estimate\":15}'] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: null, tools: [{ name: 'recarve_flag', json: ['{"missing":"x"}'] }], stop: 'tool_use' })),
  ]);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.ok(!r.res.sse.some((e) => e.type === 'recarve_requested'));
  assert.equal(r.res.sse[r.res.sse.length - 1].type, 'done');
  // COUNTER-EXAMPLE: the pre-#67 code — a lone recarve_flag here was dropped silently.
});

test('probe design: a mid-stream API error ends the turn with handler_failed', async () => {
  const r = await run([sdkStream(sseOf(turnEvents({ text: ['Half'], endEarly: true })) + errorFrame())]);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'handler_failed'));
  assert.equal(r.rec.exchanges.length, 0);
});
