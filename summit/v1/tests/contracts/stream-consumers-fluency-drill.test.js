// PINNED BEHAVIOR — the Fluency drill's tool-hop loop (lib/fluency-drill.js runDrill).
//
// WHAT THIS PROTECTS. The drill is the one consumer that calls tools MID-TURN and keeps
// talking: the model streams prose, calls log_rep (etc.), the server runs the tool,
// sends the result back, and the model continues. Written BEFORE the model-stream
// border refactor (2026-09-26) against the code as it stood, these pin what comes out:
//
//   * the prose the learner sees, in order, across hops (SSE 'token' frames)
//   * the 'tool' SSE frame naming what ran
//   * the follow-up request: the assistant turn rebuilt with each tool call's id, name
//     and input, and ONE user message of tool_results keyed by those ids — Anthropic
//     rejects a follow-up whose ids do not match, so this is the silent-expensive half
//   * the tools actually executed, with the inputs the model sent
//   * one token_usage row per hop
//
// HOW THE STREAM IS FAKED: the real SDK builds it (helpers/stream-fakes.js). Both
// `callModel` and `streamModel` are injected so the same test runs before and after
// the migration.
//
// Run: node --test tests/contracts/stream-consumers-fluency-drill.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  sseOf, turnEvents, errorFrame, sdkStream, streamModelFrom,
  makeRes, tokensOf, captureTokenUsage, quietly,
} = require('./helpers/stream-fakes.js');

const fluency = require('../../lib/fluency-drill.js');

const SID = 'fluency-contract-session-01';

function harness(streams) {
  const rec = { modelCalls: [], reps: [] };
  const queue = streams.slice();
  const callModel = async (sys, messages, opts) => {
    // Snapshot: runDrill mutates its conversation array between hops.
    rec.modelCalls.push({ sys, messages: JSON.parse(JSON.stringify(messages)), opts });
    return queue.shift();
  };
  const deps = {
    callModel,
    streamModel: streamModelFrom(callModel),
    db: {
      appendFluencyRep: async (row) => { rec.reps.push(row); return { ok: true, id: rec.reps.length }; },
    },
  };
  const nodeIndex = new Map([['n1', { id: 'node-uuid-1' }], ['n2', { id: 'node-uuid-2' }]]);
  return { deps, rec, nodeIndex };
}

async function drill(streams) {
  const h = harness(streams);
  const res = makeRes();
  const usage = captureTokenUsage();
  try {
    const { value } = await quietly(() => fluency.runDrill(h.deps, res, {
      sessionId: SID, systemPrompt: 'DRILL', messages: [{ role: 'user', content: 'go' }], nodeIndex: h.nodeIndex,
    }));
    return { ...h, res, text: value, usage: usage.rows };
  } finally { usage.restore(); }
}

test('fluency: prose + a tool call → the tool runs, the result goes back by id, the model continues', async () => {
  const r = await drill([
    sdkStream(turnEvents({
      text: ['Nice recall. '],
      tools: [{ name: 'log_rep', id: 'toolu_rep_A', json: ['{"node_key":"n1",', '"assistance_level":"none","outcome":"pass"}'] }],
      stop: 'tool_use',
    })),
    sdkStream(turnEvents({ text: ['Next one: define elasticity.'] })),
  ]);
  // Screen and return value: both hops' prose, in order.
  assert.equal(tokensOf(r.res), 'Nice recall. Next one: define elasticity.');
  assert.equal(r.text, 'Nice recall. Next one: define elasticity.');
  assert.deepEqual(r.res.sse.find((e) => e.type === 'tool'), { type: 'tool', names: ['log_rep'] });
  // The tool ran with the model's input.
  assert.equal(r.rec.reps.length, 1);
  assert.deepEqual(r.rec.reps[0], {
    nodeId: 'node-uuid-1', drillSessionId: SID, assistanceLevel: 'none', latencyMs: null, outcome: 'pass',
  });
  // The follow-up request: assistant turn rebuilt, then tool_results by id.
  assert.equal(r.rec.modelCalls.length, 2);
  const follow = r.rec.modelCalls[1].messages;
  assert.deepEqual(follow[1], {
    role: 'assistant',
    content: [
      { type: 'text', text: 'Nice recall. ' },
      { type: 'tool_use', id: 'toolu_rep_A', name: 'log_rep', input: { node_key: 'n1', assistance_level: 'none', outcome: 'pass' } },
    ],
  });
  assert.equal(follow[2].role, 'user');
  assert.equal(follow[2].content.length, 1);
  assert.equal(follow[2].content[0].type, 'tool_result');
  assert.equal(follow[2].content[0].tool_use_id, 'toolu_rep_A');
  assert.deepEqual(JSON.parse(follow[2].content[0].content), { ok: true, id: 1 });
  // Billing: one row per hop.
  assert.deepEqual(r.usage.map((u) => u.endpoint), ['fluency-drill', 'fluency-drill']);
  assert.equal(r.usage[0].outputTokens, 81);
  assert.equal(r.usage[0].model, 'claude-haiku-4-5-20251001');
  // COUNTER-EXAMPLE: drop the tool id from the rebuilt turn and tool_use_id is undefined —
  // Anthropic 400s the follow-up and the drill dies after its first logged rep.
});

test('fluency: two tool calls in one turn both run, in order, and return in ONE message', async () => {
  const r = await drill([
    sdkStream(turnEvents({
      text: null,
      tools: [
        { name: 'log_rep', id: 'toolu_1', json: ['{"node_key":"n1","assistance_level":"none","outcome":"pass"}'] },
        { name: 'log_rep', id: 'toolu_2', json: ['{"node_key":"n2","assistance_level":"cue","outcome":"fail"}'] },
      ],
      stop: 'tool_use',
    })),
    sdkStream(turnEvents({ text: ['Done.'] })),
  ]);
  assert.deepEqual(r.rec.reps.map((x) => x.nodeId), ['node-uuid-1', 'node-uuid-2']);
  const results = r.rec.modelCalls[1].messages[2].content;
  assert.deepEqual(results.map((x) => x.tool_use_id), ['toolu_1', 'toolu_2']);
  // A tool-only turn has no text block in the rebuilt assistant turn.
  assert.deepEqual(r.rec.modelCalls[1].messages[1].content.map((b) => b.type), ['tool_use', 'tool_use']);
  assert.deepEqual(r.res.sse.find((e) => e.type === 'tool'), { type: 'tool', names: ['log_rep', 'log_rep'] });
});

// RULING #64 (2026-09-27, refines #57) CHANGED THIS PIN. It used to assert that an
// unparseable call runs with an EMPTY input ({}). log_rep carries data, so now a
// truncated call fails the turn visibly and runs NOTHING — not even the complete call
// beside it — and the loop does not continue.
test('fluency: a truncated data-carrying tool call fails the turn visibly and runs nothing (#64)', async () => {
  const r = await drill([
    sdkStream(turnEvents({
      text: ['Logging that. '],
      tools: [
        { name: 'log_rep', id: 'toolu_ok', json: ['{"node_key":"n1","assistance_level":"none","outcome":"pass"}'] },
        { name: 'log_rep', id: 'toolu_bad', json: ['{"node_key": "n1'] },
      ],
      stop: 'tool_use',
    })),
    sdkStream(turnEvents({ text: ['(must never be requested)'] })),
  ]);
  assert.equal(r.rec.reps.length, 0, 'nothing from a cut-off batch is written');
  assert.equal(r.rec.modelCalls.length, 1, 'the loop does not continue');
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.equal(r.text, 'Logging that. ');
  // COUNTER-EXAMPLE: run the unparseable call with {} (the pre-#64 behavior) and the
  // complete call is written and the loop continues (verified 2026-09-27).
});

// RULING #64 (2026-09-27): new pin, the cut-off variant.
test('fluency: a stream that ends inside a data-carrying tool call also fails the turn (#64)', async () => {
  const r = await drill([
    sdkStream(turnEvents({ text: ['Logging. '], tools: [{ name: 'log_rep', json: ['{"node_key":'], stop: false }] })),
  ]);
  assert.equal(r.rec.reps.length, 0);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
});

test('fluency: stop_reason end_turn ends the loop even when a tool block arrived', async () => {
  const r = await drill([
    sdkStream(turnEvents({ text: ['All set.'], tools: [{ name: 'log_rep', json: ['{}'] }], stop: 'end_turn' })),
  ]);
  assert.equal(r.rec.modelCalls.length, 1);
  assert.equal(r.text, 'All set.');
});

test('fluency: a mid-stream API error propagates out of runDrill and still bills the hop', async () => {
  const h = harness([sdkStream(sseOf(turnEvents({ text: ['Half'], endEarly: true })) + errorFrame())]);
  const res = makeRes();
  const usage = captureTokenUsage();
  try {
    await assert.rejects(quietly(() => fluency.runDrill(h.deps, res, {
      sessionId: SID, systemPrompt: 'DRILL', messages: [{ role: 'user', content: 'go' }], nodeIndex: h.nodeIndex,
    })));
    assert.equal(usage.rows.length, 1);
    assert.equal(usage.rows[0].outputTokens, 0);
    assert.equal(tokensOf(res), 'Half', 'text already streamed stays streamed');
  } finally { usage.restore(); }
});

// ── RULING #69 (2026-09-29): a resend after a truncated turn cannot log a rep twice ──
// Driven through the real handler. The db fake emulates migration 084's partial unique
// index (drill_session_id, node_id, turn_index) + appendFluencyRep's ignoreDuplicates
// upsert — verified live on 2026-09-29 (fluency_reps_turn_dedupe_idx).
function dedupingDb() {
  const reps = [];
  const node = { id: 'node-uuid-1', nodeKey: 'n1', parentNodeKey: 'u1', type: 'leaf', isThin: false, isPartial: false, canonicalText: 'the banked kernel' };
  return {
    reps,
    isEnabled: () => false,
    async getProject(userId) { return userId === 'u' ? { id: 'p' } : null; },
    async getSessionMeta() { return { userId: 'u' }; },
    async getProfile() { return { consentResearch: false }; },
    async listFluencyNodes() { return [node]; },
    async getFluencyRepsByNodeIds() { return []; },
    async getFluencySpeedItemsByNodeIds() { return []; },
    async getSharpSentences() { return []; },
    async getFluencyTracesByNodeIds() { return { 'node-uuid-1': { reasoningTrace: 'built it' } }; },
    async getFluencySessionReps() { return []; },
    async mintFluencyDrillSession() {},
    async appendFluencyRep(row) {
      const keyed = row.turnIndex !== null && row.turnIndex !== undefined;
      if (keyed && reps.some((r) => r.drillSessionId === row.drillSessionId && r.nodeId === row.nodeId && r.turnIndex === row.turnIndex)) {
        return null; // ignored duplicate — the first write stands
      }
      reps.push(row);
      return { id: reps.length };
    },
  };
}

const LOG = '{"node_key":"n1","assistance_level":"none","outcome":"pass"}';

async function drillRequest(db, streams, messages) {
  const queue = streams.slice();
  const callModel = async () => queue.shift();
  const res = makeRes();
  const saved = process.env.FLUENCY_ENCODING_ENABLED;
  process.env.FLUENCY_ENCODING_ENABLED = '1';
  const usage = captureTokenUsage();
  try {
    await quietly(() => fluency.handleFluencyDrill(
      { user_id: 'u', body: { messages, sessionId: 'drill-sess-1', scope: { projectId: 'p' } } },
      res, { db, streamModel: streamModelFrom(callModel), isValidSessionId: () => true },
    ));
  } finally {
    usage.restore();
    if (saved === undefined) delete process.env.FLUENCY_ENCODING_ENABLED; else process.env.FLUENCY_ENCODING_ENABLED = saved;
  }
  return res;
}

test('#69: hop 1 logs a rep, hop 2 is truncated, the learner resends — the rep is banked ONCE', async () => {
  const db = dedupingDb();
  const history = [{ role: 'assistant', content: 'Recall n1.' }, { role: 'user', content: 'my answer' }];
  // First try: the rep lands, then the next hop is cut off inside a data-carrying call.
  const first = await drillRequest(db, [
    sdkStream(turnEvents({ text: ['Good. '], tools: [{ name: 'log_rep', json: [LOG] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: ['And '], tools: [{ name: 'log_rep', json: ['{"node_key":'], stop: false }] })),
  ], history);
  assert.ok(first.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.equal(db.reps.length, 1, 'the first write stands — nothing is undone');
  // The resend replays the same history (drill.html drops a failed turn), and the model
  // logs the same production again.
  const second = await drillRequest(db, [
    sdkStream(turnEvents({ text: ['Good. '], tools: [{ name: 'log_rep', json: [LOG] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: ['Next one.'] })),
  ], history);
  assert.ok(!second.sse.some((e) => e.type === 'error'));
  assert.equal(db.reps.length, 1, 'the resend cannot bank the same rep twice');
  assert.equal(db.reps[0].turnIndex, 1, 'keyed on the learner turn it answers (1st learner message)');
  // COUNTER-EXAMPLE: log reps with no turnIndex (the pre-#69 LLM drill) and the resend
  // inserts a second row — the learner's retention for n1 is silently overstated.
});

test('#69: the NEXT learner turn is a new production and logs its own rep', async () => {
  const db = dedupingDb();
  await drillRequest(db, [
    sdkStream(turnEvents({ text: null, tools: [{ name: 'log_rep', json: [LOG] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: ['Next.'] })),
  ], [{ role: 'user', content: 'a1' }]);
  await drillRequest(db, [
    sdkStream(turnEvents({ text: null, tools: [{ name: 'log_rep', json: [LOG] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: ['Next.'] })),
  ], [{ role: 'user', content: 'a1' }, { role: 'assistant', content: 'Next.' }, { role: 'user', content: 'a2' }]);
  assert.deepEqual(db.reps.map((r) => r.turnIndex), [1, 2], 'two learner turns, two reps');
  // COUNTER-EXAMPLE: key on the session and node alone and the second, genuine
  // production is swallowed as a duplicate.
});
