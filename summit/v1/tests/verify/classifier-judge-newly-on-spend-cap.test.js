// @covers M5
//
// SYMPTOM: after the school-AI routing change (ruling #122) the Gap-Finder per-turn
// classifier and the fluency card judge started telling the gateway who the learner
// is — and the gateway wrote that identity onto their usage rows, so their cost began
// counting toward the learner's spend cap. Before, both rows had no session and no
// user, so they never counted. #122 changed ROUTING, not what counts toward the cap
// (and #27: the per-user ceiling is an alert, not a cut-off), so the cap inputs must
// stay exactly what they were.
//
// WHAT THIS PINS, through the real gateway with a fake client:
//   both calls still write their usage row, but with sessionId null and userId null
//   (as before), while the identity still reaches the routing (pinned elsewhere).
//
// COUNTER-EXAMPLE: let the gateway meter the call with options.sessionId / userId.
//
// Run: node --test tests/verify/classifier-judge-newly-on-spend-cap.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

delete process.env.TEST_MOCK_ANTHROPIC;
const gateway = require('../../lib/ai-gateway.js');
const tokenUsage = require('../../token-usage.js');
const gapTurn = require('../../lib/probe/modes/gapfinder/turn.js');
const fluencyCards = require('../../lib/fluency-cards.js');
const { quietly, makeRes } = require('../contracts/helpers/stream-fakes.js');

const SID = '11111111-2222-4333-8444-555555555555';
const MESSAGE = { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-4-5', content: [], stop_reason: 'tool_use', usage: { input_tokens: 3, output_tokens: 4 } };

const original = tokenUsage.recordFromResponse;
let metas;
test.beforeEach(() => {
  metas = [];
  tokenUsage.recordFromResponse = (_r, meta) => { metas.push(meta); return true; };
  gateway.__setMockAnthropicClient({ messages: { create: async () => MESSAGE } });
});
test.afterEach(() => { tokenUsage.recordFromResponse = original; gateway.__setMockAnthropicClient(null); });

test('the Gap-Finder classifier\'s usage row carries no session or user (not on the spend cap)', async () => {
  await gapTurn._classifyProbeTurn({ callModelWithTool: gateway.callModelWithTool },
    { sessionId: SID, principleList: 'p1', learnerTurn: 'l', agentTurn: 'a' });
  assert.equal(metas.length, 1);
  assert.equal(metas[0].sessionId, null);
  assert.equal(metas[0].userId, null);
});

test('the fluency card judge\'s usage row carries no session or user (not on the spend cap)', async () => {
  const prev = process.env.FLUENCY_ENCODING_ENABLED;
  process.env.FLUENCY_ENCODING_ENABLED = '1';
  const deps = {
    callModelWithTool: gateway.callModelWithTool,
    db: {
      getProject: async () => ({ id: 'proj1' }),
      listFluencyNodes: async () => [{ id: 'n-1', nodeKey: 'k1', label: 'L', canonicalText: 'truth', kind: 'conceptual' }],
      getFluencyTracesByNodeIds: async () => ({}),
      appendFluencyRep: async () => ({ ok: true }),
    },
  };
  try {
    await quietly(() => fluencyCards.handleCardSubmit(
      { user_id: 'u-learner', body: { scope: { projectId: 'proj1' }, node_key: 'k1', answer: 'a' } }, makeRes(), deps));
  } finally { if (prev === undefined) delete process.env.FLUENCY_ENCODING_ENABLED; else process.env.FLUENCY_ENCODING_ENABLED = prev; }
  assert.equal(metas.length, 1);
  assert.equal(metas[0].endpoint, 'fluency-judge');
  assert.equal(metas[0].sessionId, null);
  assert.equal(metas[0].userId, null);
});
