// @covers X7, M10
//
// SYMPTOM: a learner whose school runs its own AI vendor gets their TUTORING chat
// (/api/chat — A1 intake and A3 teaching loop) from Summit's AI, because /api/chat
// read Summit's raw Anthropic stream itself and never asked which vendor the school
// uses (ruling #122: all learner paths go through the school's vendor).
//
// WHAT THIS PINS:
//   1. a school learner's tutoring turn is answered by the SCHOOL client; Summit's is
//      never called; the chat usage row is flagged schoolOwnKey
//   2. the school's vendor fails -> the learner is told to try again shortly, and
//      Summit's client is never called
//   3. switch off -> Summit's client, unflagged row (production unchanged)
//
// COUNTER-EXAMPLE: keep /api/chat on callModel (Summit-only) and 1-2 go red.
//
// Run: node --test tests/verify/school-tutoring-chat-on-summit-ai.test.js
'use strict';
/* global TextEncoder, AbortController, ReadableStream */

const test = require('node:test');
const assert = require('node:assert/strict');

delete process.env.TEST_MOCK_ANTHROPIC;
process.env.SUMMIT_TEST_AUTH = '1';
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'sk-ant-test-not-used';

const db = require('../../db.js');
const tokenUsage = require('../../token-usage.js');
const anthropic = require('../../lib/vendors/anthropic.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const SID = 'c0ffee00-2222-4333-8444-555566667777';
const SCHOOL_KEY = 'sk-ant-school-chat-555';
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
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, null);
  return new Promise((resolve) => server.close(resolve));
});
test.beforeEach(() => {
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS = JSON.stringify({ schools: [
    { id: 'chat-school', vendor: 'anthropic', apiKeyEnv: 'SCHOOL_AI_KEY_CHAT', userIds: ['u-school'] }] });
  process.env.SCHOOL_AI_KEY_CHAT = SCHOOL_KEY;
});
test.afterEach(() => {
  Object.assign(db, ORIGINAL_DB);
  Object.assign(tokenUsage, ORIGINAL_TU);
  __setMockAnthropicClient(null);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, null);
  for (const k of ['SCHOOL_AI_SETTINGS_ENABLED', 'SCHOOL_AI_SETTINGS', 'SCHOOL_AI_KEY_CHAT']) delete process.env[k];
});

function fakeStream(text) {
  const enc = new TextEncoder();
  const frames = [
    { type: 'message_start', message: { model: 'claude-x', usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ];
  return {
    controller: new AbortController(),
    toReadableStream() {
      let i = 0;
      return new ReadableStream({ pull(c) { if (i >= frames.length) c.close(); else c.enqueue(enc.encode(`${JSON.stringify(frames[i++])}\n`)); } });
    },
  };
}

function client(answer) {
  const c = { calls: 0, messages: { create: async () => { c.calls += 1; return answer(); } } };
  return c;
}

function installSession(userId, rows) {
  db.isEnabled = () => true;
  const meta = { sessionId: SID, userId, phase: 'loop', consent: true, testerName: 't', tasteVariant: null,
    gameplan: { topic: 'recursion', principle_hierarchy: [] } };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.recordChatExchange = () => true;
  db.recordEmptyTurnDiag = () => true;
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
}

async function chat(userId) {
  const r = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: 'teach me' }] }),
  });
  const text = await r.text();
  await new Promise((res) => setTimeout(res, 30));
  return text.split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
}

test('1. a school learner\'s tutoring turn is answered by the SCHOOL client, and its row is flagged', async () => {
  const rows = [];
  installSession('u-school', rows);
  const summit = client(() => fakeStream('from summit'));
  const school = client(() => fakeStream('from school'));
  __setMockAnthropicClient(summit);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, school);
  const events = await chat('u-school');
  assert.equal(events.filter((e) => e.type === 'token').map((e) => e.content).join(''), 'from school');
  assert.equal(school.calls, 1);
  assert.equal(summit.calls, 0, "Summit's client was never called");
  const row = rows.find((x) => x.endpoint === 'chat');
  assert.ok(row && row.schoolOwnKey === true, JSON.stringify(rows));
});

test('2. the school\'s vendor fails: "try again shortly", and Summit\'s client is never called', async () => {
  installSession('u-school', []);
  const summit = client(() => fakeStream('from summit'));
  const school = client(() => { const e = new Error('Overloaded'); e.status = 529; throw e; });
  __setMockAnthropicClient(summit);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, school);
  const events = await chat('u-school');
  const err = events.find((e) => e.type === 'error');
  assert.ok(err, JSON.stringify(events));
  assert.match(err.message, /try again shortly/i);
  assert.equal(summit.calls, 0);
});

test('3. switch off: Summit\'s client answers and the row is unflagged (production unchanged)', async () => {
  delete process.env.SCHOOL_AI_SETTINGS_ENABLED;
  const rows = [];
  installSession('u-school', rows);
  const summit = client(() => fakeStream('from summit'));
  __setMockAnthropicClient(summit);
  const events = await chat('u-school');
  assert.equal(events.filter((e) => e.type === 'token').map((e) => e.content).join(''), 'from summit');
  const row = rows.find((x) => x.endpoint === 'chat');
  assert.ok(row && !('schoolOwnKey' in row), JSON.stringify(rows));
});
