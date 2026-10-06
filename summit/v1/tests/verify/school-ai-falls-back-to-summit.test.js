// @covers X7
//
// SYMPTOM: a school that chose its OWN AI vendor (ruling #117) is quietly served by
// Summit's AI — either because nothing asked which vendor the school uses, or because
// the school's vendor failed and the call was retried on Summit's account.
//
// RULE (#117): each school uses Summit's AI by default, or its own vendor (Anthropic
// or OpenAI to start) with its own key. If a school's own vendor is down, the learner
// sees "try again shortly" and the call is NEVER retried against Summit's vendor.
//
// WHAT THIS PINS, through the AI gateway (the one door every agent uses):
//   1. default: a learner with no school setting runs on Summit's client — production
//      unchanged — and so does everyone while the setting flag is OFF
//   2. a learner whose school runs its own Anthropic key: tool calls AND streamed turns
//      go to the school's client; Summit's client is never touched
//   3. the school is found from the session too (callers that pass only sessionId)
//   4. the school's vendor fails (API error, missing key, or OpenAI not yet enabled):
//      the call rejects with a 503 'school_ai_unavailable' that the probe engine turns
//      into its "wait a moment, then send that again" message, and Summit's client is
//      NEVER called
//
// COUNTER-EXAMPLES: make the gateway ignore the school setting (always Summit), or
// catch the school failure and retry on summitClient(), and tests 2-5 go red.
//
// Run: node --test tests/verify/school-ai-falls-back-to-summit.test.js
'use strict';
/* global TextEncoder, AbortController, ReadableStream */

const test = require('node:test');
const assert = require('node:assert/strict');
const { sdkStream, turnEvents } = require('../contracts/helpers/stream-fakes.js');

const SCHOOL_KEY = 'sk-ant-school-demo-NEVER-LOG-ME-123';
const SETTINGS = JSON.stringify({
  schools: [
    { id: 'demo-school', vendor: 'anthropic', apiKeyEnv: 'SCHOOL_AI_KEY_DEMO', userIds: ['u-school'] },
    { id: 'nokey-school', vendor: 'anthropic', apiKeyEnv: 'SCHOOL_AI_KEY_MISSING', userIds: ['u-nokey'] },
    { id: 'oa-school', vendor: 'openai', apiKeyEnv: 'SCHOOL_AI_KEY_OA', userIds: ['u-openai'] },
  ],
});

delete process.env.TEST_MOCK_ANTHROPIC;
const gateway = require('../../lib/ai-gateway.js');
const anthropic = require('../../lib/vendors/anthropic.js');
const tokenUsage = require('../../token-usage.js');
const db = require('../../db.js');
const engine = require('../../lib/probe/engine.js');

const TOOL = { name: 'emit_x', description: 'd', input_schema: { type: 'object' } };
const MESSAGE = { id: 'm', type: 'message', role: 'assistant', model: 'claude-x',
  content: [{ type: 'tool_use', id: 't', name: 'emit_x', input: {} }], stop_reason: 'tool_use',
  usage: { input_tokens: 1, output_tokens: 1 } };

function recordingClient(behavior) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(body, opts) { calls.push({ body, opts }); return behavior(body); },
      stream() { throw new Error('not used'); },
    },
  };
}

const originalGetSessionMeta = db.getSessionMeta;
const originalRecord = tokenUsage.recordFromResponse;
let summit;
let school;

test.beforeEach(() => {
  delete process.env.TEST_MOCK_ANTHROPIC;
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS = SETTINGS;
  process.env.SCHOOL_AI_KEY_DEMO = SCHOOL_KEY;
  process.env.SCHOOL_AI_KEY_OA = 'sk-openai-school';
  delete process.env.SCHOOL_AI_KEY_MISSING;
  tokenUsage.recordFromResponse = () => true;
  summit = recordingClient((body) => (body.stream ? sdkStream(turnEvents({ text: ['summit'] })) : MESSAGE));
  school = recordingClient((body) => (body.stream ? sdkStream(turnEvents({ text: ['school'] })) : MESSAGE));
  gateway.__setMockAnthropicClient(summit);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, school);
});
test.afterEach(() => {
  gateway.__setMockAnthropicClient(null);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, null);
  db.getSessionMeta = originalGetSessionMeta;
  db.__setMockClient(null);
  tokenUsage.recordFromResponse = originalRecord;
  for (const k of ['SCHOOL_AI_SETTINGS_ENABLED', 'SCHOOL_AI_SETTINGS', 'SCHOOL_AI_KEY_DEMO', 'SCHOOL_AI_KEY_OA']) delete process.env[k];
});

async function drainText(turn) {
  let text = '';
  for (let ev = await turn.read(); ev !== null; ev = await turn.read()) if (ev.type === 'text') text += ev.text;
  return text;
}

test('1. no school setting -> Summit\'s client; flag OFF -> Summit\'s client even for a configured school', async () => {
  await gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { userId: 'u-plain' });
  assert.equal(summit.calls.length, 1);
  delete process.env.SCHOOL_AI_SETTINGS_ENABLED;
  await gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { userId: 'u-school' });
  assert.equal(summit.calls.length, 2, 'flag off: production behavior, Summit everywhere');
  assert.equal(school.calls.length, 0);
});

test('2. a school on its own Anthropic key: tool calls and streamed turns use the SCHOOL client', async () => {
  await gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { userId: 'u-school' });
  const turn = await gateway.streamModel('S', [{ role: 'user', content: 'x' }], { userId: 'u-school' });
  assert.equal(await drainText(turn), 'school');
  assert.equal(school.calls.length, 2, 'both calls went to the school');
  assert.equal(summit.calls.length, 0, "Summit's account was never used");
});

/** A Supabase stand-in for the sessions lookup: answers a row, or an error. */
function sessionsDb({ row = null, error = null }) {
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => ({ data: row, error }),
    single: async () => ({ data: row, error }),
  };
  return { from: () => chain };
}

test('3. the school is found from the session when the caller passes only sessionId', async () => {
  db.__setMockClient(sessionsDb({ row: { session_id: 'sess-1', user_id: 'u-school' } }));
  await gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { sessionId: 'sess-1' });
  assert.equal(school.calls.length, 1);
  assert.equal(summit.calls.length, 0);
});

async function assertUnavailableNoFallback(promise) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, 'school_ai_unavailable');
    assert.equal(err.status, 503);
    return true;
  });
  assert.equal(summit.calls.length, 0, "never retried on Summit's vendor");
}

test("4. the school's vendor fails -> 'school_ai_unavailable' (503), Summit's client NEVER called", async () => {
  school.messages.create = async () => { const e = new Error('Internal server error'); e.status = 500; throw e; };
  await assertUnavailableNoFallback(
    gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { userId: 'u-school' }));
  await assertUnavailableNoFallback(
    gateway.streamModel('S', [{ role: 'user', content: 'x' }], { userId: 'u-school' }));
  // The probe engine turns a 503 into its retryable "wait a moment" message.
  assert.equal(engine._sseErrorCode({ status: 503, code: 'school_ai_unavailable' }), 'rate_limited');
});

test('5. a school whose key is missing, or whose vendor (OpenAI) is not enabled yet, fails closed — no fallback', async () => {
  await assertUnavailableNoFallback(
    gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { userId: 'u-nokey' }));
  await assertUnavailableNoFallback(
    gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { userId: 'u-openai' }));
  await assertUnavailableNoFallback(
    gateway.streamModel('S', [{ role: 'user', content: 'x' }], { userId: 'u-openai' }));
});

test('6. a failure AFTER the school stream opened (no HTTP status, e.g. in-stream overloaded / dropped socket) is still the school\'s "try again shortly"', async () => {
  const failing = {
    toReadableStream() {
      return new ReadableStream({ pull(ctrl) { ctrl.error(new Error('terminated: overloaded_error from vendor')); } });
    },
    controller: new AbortController(),
  };
  school.messages.create = async () => failing;
  const turn = await gateway.streamModel('S', [{ role: 'user', content: 'x' }], { userId: 'u-school' });
  await assertUnavailableNoFallback(turn.read());
});

test('7. switch ON and the session lookup FAILS (a database error): fail closed, never Summit', async () => {
  // A blip must not route a school learner's call to Summit's AI unflagged (#122).
  db.__setMockClient(sessionsDb({ error: { message: 'connection reset' } }));
  await assertUnavailableNoFallback(
    gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { sessionId: 'sess-1' }));
  await assertUnavailableNoFallback(
    gateway.streamModel('S', [{ role: 'user', content: 'x' }], { sessionId: 'sess-1' }));
});

test('8. switch OFF: no lookup at all, even when the database is failing (production unchanged)', async () => {
  delete process.env.SCHOOL_AI_SETTINGS_ENABLED;
  db.__setMockClient(sessionsDb({ error: { message: 'connection reset' } }));
  await gateway.callModelWithTool('S', [{ role: 'user', content: 'x' }], TOOL, { sessionId: 'sess-1' });
  assert.equal(summit.calls.length, 1);
});
