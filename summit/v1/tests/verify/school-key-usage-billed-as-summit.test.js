// @covers M10
//
// SYMPTOM: a school running Summit on its OWN AI key gets usage rows that look exactly
// like Summit-paid usage, so anything that bills or caps on token_usage would charge
// the school (or its learners) for spend that landed on the school's own account.
//
// RULE (#117): a school on its own vendor pays only the subscription — no usage
// billing. This step does NOT build billing; it FLAGS the rows so billing can exclude
// them. A Summit-key row must stay byte-identical to today's.
//
// WHAT THIS PINS:
//   1. a school-key tool call is metered with schoolOwnKey: true; a Summit call is not
//   2. a school-key streamed turn carries the flag, and the probe's stream reader
//      (probe-chat streamWithToolDetection) passes it into its usage row
//   3. the DB insert writes school_own_key = true for a flagged row, and a Summit row's
//      insert has NO school_own_key field at all (unchanged until migration 109 lands)
//
// COUNTER-EXAMPLE: drop the flag anywhere on the path (gateway meter, turn, probe-chat
// row, buildUsageRow, db insert) and the matching test goes red.
//
// Run: node --test tests/verify/school-key-usage-billed-as-summit.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sdkStream, turnEvents, makeRes } = require('../contracts/helpers/stream-fakes.js');

const SCHOOL_KEY = 'sk-ant-school-billing-xyz';
delete process.env.TEST_MOCK_ANTHROPIC;
const gateway = require('../../lib/ai-gateway.js');
const anthropic = require('../../lib/vendors/anthropic.js');
const tokenUsage = require('../../token-usage.js');
const probeChat = require('../../lib/probe-chat.js');
const db = require('../../db.js');

const TOOL = { name: 'emit_x', description: 'd', input_schema: { type: 'object' } };
const MESSAGE = { id: 'm', type: 'message', role: 'assistant', model: 'claude-x',
  content: [{ type: 'tool_use', id: 't', name: 'emit_x', input: {} }], stop_reason: 'tool_use',
  usage: { input_tokens: 3, output_tokens: 4 } };

function client() {
  return {
    messages: {
      async create(body) { return body.stream ? sdkStream(turnEvents({ text: ['hi'] })) : MESSAGE; },
      stream() { throw new Error('unused'); },
    },
  };
}

const ORIGINAL = { recordFromResponse: tokenUsage.recordFromResponse, recordTokenUsage: tokenUsage.recordTokenUsage };
test.beforeEach(() => {
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS = JSON.stringify({ schools: [
    { id: 'bill-school', vendor: 'anthropic', apiKeyEnv: 'SCHOOL_AI_KEY_BILL', userIds: ['u-school'] }] });
  process.env.SCHOOL_AI_KEY_BILL = SCHOOL_KEY;
  gateway.__setMockAnthropicClient(client());
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, client());
});
test.afterEach(() => {
  Object.assign(tokenUsage, ORIGINAL);
  gateway.__setMockAnthropicClient(null);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, null);
  db.__setMockClient(null);
  for (const k of ['SCHOOL_AI_SETTINGS_ENABLED', 'SCHOOL_AI_SETTINGS', 'SCHOOL_AI_KEY_BILL']) delete process.env[k];
});

test('1. a school-key tool call is metered with schoolOwnKey: true; a Summit call carries no flag', async () => {
  const metas = [];
  tokenUsage.recordFromResponse = (_r, meta) => { metas.push(meta); return true; };
  await gateway.callModelWithTool('S', [], TOOL, { userId: 'u-school', endpoint: 'e1' });
  await gateway.callModelWithTool('S', [], TOOL, { userId: 'u-plain', endpoint: 'e2' });
  assert.equal(metas[0].schoolOwnKey, true, 'school-key usage is flagged');
  assert.equal('schoolOwnKey' in metas[1], false, "a Summit row's metadata is unchanged");
  // and the row builder carries the flag through
  assert.equal(tokenUsage.buildUsageRow(MESSAGE, metas[0]).schoolOwnKey, true);
  assert.equal('schoolOwnKey' in tokenUsage.buildUsageRow(MESSAGE, metas[1]), false);
});

test('2. a school-key streamed turn carries the flag into the probe stream reader\'s usage row', async () => {
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
  const schoolTurn = await gateway.streamModel('S', [], { userId: 'u-school' });
  await probeChat.streamWithToolDetection(schoolTurn, makeRes(), 'end_probe',
    { endpoint: 'probe-prober', sessionId: null, startedAt: Date.now() });
  const summitTurn = await gateway.streamModel('S', [], { userId: 'u-plain' });
  await probeChat.streamWithToolDetection(summitTurn, makeRes(), 'end_probe',
    { endpoint: 'probe-prober', sessionId: null, startedAt: Date.now() });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].schoolOwnKey, true);
  assert.equal('schoolOwnKey' in rows[1], false);
});

test('3. the DB insert writes school_own_key=true for a flagged row and omits the column otherwise', async () => {
  const inserts = [];
  db.__setMockClient({ from: () => ({ insert: async (payload) => { inserts.push(payload); return { error: null }; } }) });
  const base = { sessionId: null, endpoint: 'e', model: 'm', inputTokens: 1, outputTokens: 1,
    cacheCreationInputTokens: 0, cacheReadInputTokens: 0, latencyMs: 1, ttftMs: null, effort: null,
    isTest: false, costUsd: null, createdAt: new Date().toISOString() };
  db.recordTokenUsage({ ...base, schoolOwnKey: true });
  db.recordTokenUsage({ ...base });
  await new Promise((r) => setImmediate(r));
  assert.equal(inserts.length, 2);
  assert.equal(inserts[0].school_own_key, true);
  assert.equal('school_own_key' in inserts[1], false, 'Summit rows are byte-identical to today');
});
