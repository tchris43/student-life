// @covers L19
//
// CONTRACT — what /api/chat (A1 intake / A3 loop tutoring) does with the model's
// stream, pinned BEFORE its raw-stream read moved behind the stream border
// (refactor step 3 follow-up, ruling #122).
//
// /api/chat is the one consumer that decoded Anthropic's events itself. Until this
// file, nothing in the gate drove that read: every /api/chat test runs in mock mode,
// which returns before the stream is opened. These drive it with the mock OFF and a
// fake SDK stream (JSON + '\n' per frame, the SDK 0.80 toReadableStream framing).
//
// WHAT EACH TEST PINS (today's behavior, which the move must keep):
//   1. text deltas stream to the learner as `token` events and the usage row carries
//      the model, input/cache counts from message_start and output from message_delta
//   2. a stream that never sends message_delta records message_start's output count
//      (the fallback), not zero
//   3. a frame that is not JSON is SKIPPED: the text after it still streams and the
//      turn completes (no error event)
//   4. a turn whose only content is a thinking block is reported as an empty turn
//      with thinkingBlockSeen = true
//   5. a 429 from the vendor reaches the learner as "Too many requests ..."
//
// COUNTER-EXAMPLES: drop the message_start output fallback (2), make a non-JSON
// frame fatal (3), or only count thinking from deltas (4), and that test goes red.
//
// Run: node --test tests/contracts/chat-stream-read.test.js
'use strict';
/* global TextEncoder, AbortController, ReadableStream */

const test = require('node:test');
const assert = require('node:assert/strict');

delete process.env.TEST_MOCK_ANTHROPIC;
process.env.SUMMIT_TEST_AUTH = '1';
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'sk-ant-test-not-used';

const db = require('../../db.js');
const tokenUsage = require('../../token-usage.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const SID = 'c0ffee00-1111-4222-8333-444455556666';
const ORIGINAL_DB = { ...db };
const ORIGINAL_TU = { recordTokenUsage: tokenUsage.recordTokenUsage };

let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => {
  Object.assign(db, ORIGINAL_DB);
  Object.assign(tokenUsage, ORIGINAL_TU);
  __setMockAnthropicClient(null);
  return new Promise((resolve) => server.close(resolve));
});
test.afterEach(() => {
  Object.assign(db, ORIGINAL_DB);
  Object.assign(tokenUsage, ORIGINAL_TU);
  __setMockAnthropicClient(null);
});

/** A fake SDK stream: each entry is one chunk (an object -> JSON + '\n', a string -> raw). */
function fakeStream(chunks) {
  const enc = new TextEncoder();
  return {
    controller: new AbortController(),
    toReadableStream() {
      let i = 0;
      return new ReadableStream({
        pull(ctrl) {
          if (i >= chunks.length) { ctrl.close(); return; }
          const c = chunks[i++];
          ctrl.enqueue(enc.encode(typeof c === 'string' ? c : `${JSON.stringify(c)}\n`));
        },
      });
    },
  };
}

const START = (outputTokens = 1) => ({ type: 'message_start', message: { model: 'claude-pinned', usage: {
  input_tokens: 40, output_tokens: outputTokens, cache_creation_input_tokens: 5, cache_read_input_tokens: 6 } } });
const TEXT_BLOCK = (i) => ({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } });
const TEXT = (i, t) => ({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: t } });
const STOP = (i) => ({ type: 'content_block_stop', index: i });
const DELTA = (out, stop = 'end_turn') => ({ type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: out } });
const END = { type: 'message_stop' };

function installLoopSession(record) {
  db.isEnabled = () => true;
  const meta = { sessionId: SID, userId: 'u-chat', phase: 'loop', consent: true, testerName: 't', tasteVariant: null,
    gameplan: { topic: 'recursion', principle_hierarchy: [] } };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.recordChatExchange = (args) => { record.exchanges.push(args); return true; };
  db.recordEmptyTurnDiag = (row) => { record.emptyTurns.push(row); return true; };
  tokenUsage.recordTokenUsage = (row) => { record.usage.push(row); };
}

async function chat(record) {
  const r = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u-chat' },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: 'teach me recursion' }] }),
  });
  const text = await r.text();
  const events = text.split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
  await new Promise((res) => setTimeout(res, 30));
  return { status: r.status, events, record };
}

function newRecord() { return { exchanges: [], emptyTurns: [], usage: [] }; }
const tokens = (events) => events.filter((e) => e.type === 'token').map((e) => e.content).join('');

test('1. text deltas stream as tokens; the usage row reads model/input/cache from message_start and output from message_delta', async () => {
  const record = newRecord();
  installLoopSession(record);
  __setMockAnthropicClient({ messages: { create: async () => fakeStream(
    [START(1), TEXT_BLOCK(0), TEXT(0, 'Hello'), TEXT(0, ' there.'), STOP(0), DELTA(17), END]) } });
  const { status, events } = await chat(record);
  assert.equal(status, 200);
  assert.equal(tokens(events), 'Hello there.');
  assert.ok(!events.some((e) => e.type === 'error'), JSON.stringify(events));
  const row = record.usage.find((u) => u.endpoint === 'chat');
  assert.ok(row, JSON.stringify(record.usage));
  assert.equal(row.model, 'claude-pinned');
  assert.equal(row.inputTokens, 40);
  assert.equal(row.outputTokens, 17);
  assert.equal(row.cacheCreationInputTokens, 5);
  assert.equal(row.cacheReadInputTokens, 6);
});

test('2. no message_delta: the row records the message_start output count, not zero', async () => {
  const record = newRecord();
  installLoopSession(record);
  __setMockAnthropicClient({ messages: { create: async () => fakeStream(
    [START(3), TEXT_BLOCK(0), TEXT(0, 'Cut short'), STOP(0)]) } });
  await chat(record);
  const row = record.usage.find((u) => u.endpoint === 'chat');
  assert.ok(row, JSON.stringify(record.usage));
  assert.equal(row.outputTokens, 3);
});

test('3. a non-JSON frame is skipped: the text after it still streams and no error is sent', async () => {
  const record = newRecord();
  installLoopSession(record);
  __setMockAnthropicClient({ messages: { create: async () => fakeStream(
    [START(1), TEXT_BLOCK(0), TEXT(0, 'Before '), 'this is not json\n', TEXT(0, 'after.'), STOP(0), DELTA(9), END]) } });
  const { events } = await chat(record);
  assert.equal(tokens(events), 'Before after.');
  assert.ok(!events.some((e) => e.type === 'error'), JSON.stringify(events));
});

test('4. a thinking-only turn is an empty turn with thinkingBlockSeen = true', async () => {
  const record = newRecord();
  installLoopSession(record);
  __setMockAnthropicClient({ messages: { create: async () => fakeStream([START(1),
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    STOP(0), DELTA(50), END]) } });
  await chat(record);
  assert.equal(record.emptyTurns.length, 1, JSON.stringify(record.emptyTurns));
  assert.equal(record.emptyTurns[0].thinkingBlockSeen, true);
});

test('5. a 429 reaches the learner as "Too many requests"', async () => {
  const record = newRecord();
  installLoopSession(record);
  __setMockAnthropicClient({ messages: { create: async () => { const e = new Error('rate limited'); e.status = 429; throw e; } } });
  const { events } = await chat(record);
  const err = events.find((e) => e.type === 'error');
  assert.ok(err, JSON.stringify(events));
  assert.equal(err.message, 'Too many requests — wait a moment and try again.');
});
