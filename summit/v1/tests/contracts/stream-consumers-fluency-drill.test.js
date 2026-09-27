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

test('fluency: a tool call whose JSON does not parse runs with an EMPTY input', async () => {
  // Today a parse failure becomes {} — the dispatcher then answers unknown_node, and
  // the model is told so rather than the turn dying.
  const r = await drill([
    sdkStream(turnEvents({ text: null, tools: [{ name: 'log_rep', id: 'toolu_bad', json: ['{"node_key": "n1'] }], stop: 'tool_use' })),
    sdkStream(turnEvents({ text: ['Carry on.'] })),
  ]);
  assert.equal(r.rec.reps.length, 0);
  const follow = r.rec.modelCalls[1].messages;
  assert.deepEqual(follow[1].content[0], { type: 'tool_use', id: 'toolu_bad', name: 'log_rep', input: {} });
  assert.deepEqual(JSON.parse(follow[2].content[0].content), { ok: false, error: 'unknown_node' });
  // COUNTER-EXAMPLE: pass null through as the input and the rebuilt turn carries
  // input:null, which Anthropic rejects on the follow-up.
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
