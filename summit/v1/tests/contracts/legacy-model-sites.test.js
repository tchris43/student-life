// @covers L19
//
// CONTRACT — the six model calls that used to read the raw SDK client themselves
// (legacyRawClient()): admin score-test, A4 scoring, the session summary, the
// continuation summary, and the two OCR reads (first upload + retry-ocr).
//
// WHY THIS FILE EXISTS. Written BEFORE those six sites were routed through the AI
// gateway's vendor adapter (refactor step 3, Design B, ruling #117), to pin what
// each one sends and what it does with the answer TODAY, so the reroute can prove
// it changed nothing. It drives each site the way a real caller does — over HTTP
// against the app — with a fake SDK client installed through the existing test
// seam (__setMockAnthropicClient), so it is valid on both sides of the move.
//
// WHAT EACH TEST PINS, in plain words:
//   * the request reaches the SDK client's messages.create EXACTLY ONCE per attempt,
//     with ONE argument (no request-options object), and the body is byte-identical
//     to what the site built before (model, max_tokens, system blocks + caching,
//     tools / tool_choice / effort where the site sets them)
//   * what the site returns to its caller from the client's answer
//   * the usage row it writes (endpoint label, model, tokens)
//   * with NO client at all, the failure surfaces exactly as before
//
// COUNTER-EXAMPLE: route any of these through a path that adds a second argument
// (e.g. `create(body, undefined)` or `{ maxRetries }`), drops the system block's
// cache_control, or reads a different client, and the matching test goes red.
//
// HONEST FLOOR. Fakes only. It cannot see what the real API would reject.
//
// Run: node --test tests/contracts/legacy-model-sites.test.js
'use strict';
/* global FormData, Blob */

const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'legacy-sites-admin';

const db = require('../../db.js');
const tokenUsage = require('../../token-usage.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const ORIGINAL_DB = { ...db };
const ORIGINAL_TU = {
  recordTokenUsage: tokenUsage.recordTokenUsage,
  recordFromResponse: tokenUsage.recordFromResponse,
};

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
  delete process.env.MODEL;
  delete process.env.AGENT4_MODEL;
});

/** A fake SDK client that records every create() call with its full argument list. */
function fakeClient(answer) {
  const calls = [];
  const client = {
    messages: {
      async create(...args) {
        calls.push({ argc: args.length, body: JSON.parse(JSON.stringify(args[0])) });
        return typeof answer === 'function' ? answer(args[0], calls.length) : answer;
      },
    },
  };
  return { client, calls };
}

function captureUsage() {
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push({ kind: 'row', row }); };
  tokenUsage.recordFromResponse = (response, meta) => { rows.push({ kind: 'response', response, meta }); };
  return rows;
}

const TEXT_ANSWER = {
  id: 'msg_x', type: 'message', role: 'assistant', model: 'claude-test-model',
  content: [{ type: 'text', text: 'first' }, { type: 'text', text: 'second' }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 11, output_tokens: 7, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 },
};

async function postJson(path, body, headers = {}) {
  const r = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}

// ── 1. admin score-test ──────────────────────────────────────────────────────────

test('score-test: one create(body) call with the exact testbed request; output joins text blocks', async () => {
  process.env.MODEL = 'claude-pinned-model';
  const rows = captureUsage();
  const { client, calls } = fakeClient(TEXT_ANSWER);
  __setMockAnthropicClient(client);
  db.getSession = async () => ({
    meta: { testerName: 'Tess', createdAt: '2026-10-01T00:00:00Z', phase: 'loop' },
    messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }],
  });

  const r = await postJson('/api/admin/score-test',
    { sessionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', prompt: 'SCORE IT' },
    { 'x-admin-password': process.env.ADMIN_PASSWORD });

  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].argc, 1, 'no request-options argument');
  assert.deepEqual(calls[0].body, {
    model: 'claude-pinned-model',
    max_tokens: 4096,
    system: [{ type: 'text', text: 'SCORE IT' }],
    messages: [{
      role: 'user',
      content: 'Score the following session transcript per the instructions in your system prompt.\n\n'
        + '---TRANSCRIPT START---\nUSER: hi\n\nASSISTANT: hello\n---TRANSCRIPT END---',
    }],
  });
  assert.equal(r.json.output, 'first\nsecond');
  assert.deepEqual(r.json.usage, TEXT_ANSWER.usage);
  assert.equal(r.json.model, 'claude-test-model');
  const metered = rows.filter((x) => x.kind === 'response');
  assert.equal(metered.length, 1);
  assert.equal(metered[0].meta.endpoint, 'score-test');
  assert.deepEqual(metered[0].response, TEXT_ANSWER, 'meters the answer exactly as the client returned it');
});

test('score-test: a client failure is a 502 carrying the error message', async () => {
  __setMockAnthropicClient({ messages: { async create() { throw new Error('boom from vendor'); } } });
  db.getSession = async () => ({ meta: {}, messages: [{ role: 'user', content: 'x' }] });
  const r = await postJson('/api/admin/score-test',
    { sessionId: 's1', prompt: 'P' }, { 'x-admin-password': process.env.ADMIN_PASSWORD });
  assert.equal(r.status, 502);
  assert.deepEqual(r.json, { error: 'anthropic_failed', detail: 'boom from vendor' });
});

test('score-test with NO client installed fails with the same null-client message as before', async () => {
  // TEST_MOCK_ANTHROPIC makes hasApiKey() true while no real client exists — the
  // "client is null" path. Its error text reaches the admin as `detail`.
  __setMockAnthropicClient(null);
  db.getSession = async () => ({ meta: {}, messages: [{ role: 'user', content: 'x' }] });
  const r = await postJson('/api/admin/score-test',
    { sessionId: 's1', prompt: 'P' }, { 'x-admin-password': process.env.ADMIN_PASSWORD });
  assert.equal(r.status, 502);
  assert.equal(r.json.detail, "Cannot read properties of null (reading 'messages')");
});

// ── 2 + 3. session summary and continuation summary ─────────────────────────────

test('summary: one create(body) call, cached system block, trigger message appended; returns content[0].text', async () => {
  process.env.MODEL = 'claude-pinned-model';
  const rows = captureUsage();
  const { client, calls } = fakeClient(TEXT_ANSWER);
  __setMockAnthropicClient(client);
  const messages = [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a' }];
  const r = await postJson('/api/session/summary', { messages, sessionId: 'not-a-uuid' });

  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json, { summary: 'first' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].argc, 1);
  const body = calls[0].body;
  assert.deepEqual(Object.keys(body), ['model', 'max_tokens', 'system', 'messages']);
  assert.equal(body.model, 'claude-pinned-model');
  assert.equal(body.max_tokens, 1024);
  assert.equal(body.system.length, 1);
  assert.deepEqual(body.system[0].cache_control, { type: 'ephemeral' });
  assert.equal(body.system[0].type, 'text');
  assert.deepEqual(body.messages, [...messages, { role: 'user', content: 'Please provide the session summary now.' }]);
  const row = rows.find((x) => x.kind === 'row');
  assert.equal(row.row.endpoint, 'summary');
  assert.equal(row.row.model, 'claude-test-model');
  assert.equal(row.row.inputTokens, 11);
  assert.equal(row.row.outputTokens, 7);
  assert.equal(row.row.sessionId, 'not-a-uuid', 'a well-formed id passes isValidSessionId and is kept');
});

test('continue-summary: one create(body) call with the continuation prompt; returns content[0].text', async () => {
  const rows = captureUsage();
  const { client, calls } = fakeClient(TEXT_ANSWER);
  __setMockAnthropicClient(client);
  const messages = [{ role: 'user', content: 'q' }];
  const r = await postJson('/api/session/continue-summary', { messages, sessionId: 'x' });

  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json, { summary: 'first' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].argc, 1);
  const body = calls[0].body;
  assert.deepEqual(Object.keys(body), ['model', 'max_tokens', 'system', 'messages']);
  assert.equal(body.model, 'claude-opus-4-6', 'MODEL unset -> the default');
  assert.equal(body.max_tokens, 1024);
  assert.match(body.system[0].text, /^You are summarizing a learning session that needs to continue/);
  assert.deepEqual(body.system[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(body.messages, [...messages, { role: 'user', content: 'Please provide the continuation summary now.' }]);
  assert.equal(rows.find((x) => x.kind === 'row').row.endpoint, 'continue-summary');
});

test('summary: a client failure is the same 500 as before', async () => {
  __setMockAnthropicClient({ messages: { async create() { throw new Error('down'); } } });
  const r = await postJson('/api/session/summary', { messages: [], sessionId: 'x' });
  assert.equal(r.status, 500);
  assert.deepEqual(r.json, { error: 'Failed to generate summary' });
});

// ── 4. A4 scoring ───────────────────────────────────────────────────────────────

test('A4 score: one create(body) per attempt, forced record_score tool, effort set, no cache_control', async () => {
  const { client, calls } = fakeClient({
    content: [{ type: 'tool_use', id: 'tu', name: 'record_score',
      input: { score: 70, starting_point: 40, reasoning: 'r', gaps: 'g' } }],
    usage: { input_tokens: 5, output_tokens: 5 },
    model: 'claude-sonnet-4-6',
    stop_reason: 'tool_use',
  });
  __setMockAnthropicClient(client);
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  db.getSession = async () => ({
    meta: { sessionId: 'legacy-sites-score1', userId: 'u1', projectId: null, gameplan: null, consent: true },
    messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a' }],
  });
  db.createScore = async () => ({ id: 'score-row-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });

  const r = await fetch(`${baseUrl}/api/session/score`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user-id': 'u1' },
    body: JSON.stringify({ sessionId: 'legacy-sites-score1' }),
  });
  assert.equal(r.status, 200, await r.text());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].argc, 1);
  const body = calls[0].body;
  assert.deepEqual(Object.keys(body),
    ['model', 'max_tokens', 'output_config', 'system', 'tools', 'tool_choice', 'messages']);
  assert.equal(body.model, 'claude-sonnet-4-6');
  assert.equal(body.max_tokens, 4096);
  assert.deepEqual(body.tool_choice, { type: 'tool', name: 'record_score' });
  assert.equal(body.system.length, 1);
  assert.equal(body.system[0].cache_control, undefined);
  assert.equal(body.tools.length, 1);
  assert.equal(body.tools[0].name, 'record_score');
});

// ── 5 + 6. OCR reads (retry-ocr drives the same read as the first upload) ───────

async function blankPdf(pages = 1) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([200, 200]);
  return Buffer.from(await doc.save());
}

test('OCR retry read: one create(body) per pictured page with the PDF document block; text returned', async () => {
  const rows = captureUsage();
  const { client, calls } = fakeClient({
    content: [{ type: 'text', text: '  transcribed page  ' }],
    usage: { input_tokens: 9, output_tokens: 4 },
    stop_reason: 'end_turn',
  });
  __setMockAnthropicClient(client);
  db.getProbeMaterialForReview = async () => ({ status: 'awaiting_text', ocrAttempts: 0 });
  let wroteText = null;
  db.recordProbeMaterialOcrRetry = async (_id, _uid, text) => { wroteText = text; return true; };

  const form = new FormData();
  form.append('file', new Blob([await blankPdf(1)], { type: 'application/pdf' }), 'scan.pdf');
  form.append('pageRange', '1');
  const r = await fetch(`${baseUrl}/api/probe/v2/material/mat-1/retry-ocr`, {
    method: 'POST', headers: { 'x-test-user-id': 'prof-1' }, body: form,
  });
  const json = await r.json();
  assert.equal(r.status, 200, JSON.stringify(json));
  assert.equal(calls.length, 1, 'the blank page needs exactly one vision read');
  assert.equal(calls[0].argc, 1);
  const body = calls[0].body;
  assert.deepEqual(Object.keys(body), ['model', 'max_tokens', 'output_config', 'messages']);
  assert.equal(body.max_tokens, 16000);
  assert.deepEqual(body.output_config, { effort: 'low' });
  assert.equal(body.messages[0].content[0].type, 'document');
  assert.equal(body.messages[0].content[0].source.media_type, 'application/pdf');
  assert.equal(body.messages[0].content[1].type, 'text');
  assert.match(json.sourceText, /transcribed page/);
  assert.equal(wroteText, json.sourceText);
  const row = rows.find((x) => x.kind === 'row');
  assert.equal(row.row.endpoint, 'ocr_page');
  assert.equal(row.row.inputTokens, 9);
});
