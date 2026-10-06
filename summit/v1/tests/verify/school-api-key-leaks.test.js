// @covers C8
//
// SYMPTOM: a school's own AI API key shows up somewhere it can be read — a log line
// (logs are forwarded to Sentry), an error a learner's browser receives, or a
// token_usage row.
//
// RULE (step 3 brief, ruling #117): a school's key is never logged, never returned to
// the browser, never written to token_usage. It is held only by the server, read from
// the host's secret store (an env var the school's setting NAMES — the setting itself
// never contains the key).
//
// WHAT THIS PINS, on the path most likely to leak it (the school's vendor failing):
//   1. nothing written to console.log / warn / error contains the key
//   2. the error the caller gets (message, stack, JSON, every own property) does not
//      contain it — that error is what reaches the SSE stream / HTTP response
//   3. the usage metadata handed to token_usage does not contain it
//   4. the setting the gateway reads names an env var; a setting that carries a
//      literal key (apiKey field) is refused, not used
//
// COUNTER-EXAMPLE: log the resolved school setting, attach the SDK error (or the
// resolved setting) to the thrown error, or accept `apiKey` straight from the setting,
// and this goes red.
//
// Run: node --test tests/verify/school-api-key-leaks.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const KEY = 'sk-ant-school-LEAKCHECK-9f8e7d6c5b4a';
delete process.env.TEST_MOCK_ANTHROPIC;
const gateway = require('../../lib/ai-gateway.js');
const anthropic = require('../../lib/vendors/anthropic.js');
const tokenUsage = require('../../token-usage.js');

const TOOL = { name: 'emit_x', description: 'd', input_schema: { type: 'object' } };
const MESSAGE = { id: 'm', type: 'message', role: 'assistant', model: 'claude-x',
  content: [{ type: 'tool_use', id: 't', name: 'emit_x', input: {} }], stop_reason: 'tool_use',
  usage: { input_tokens: 3, output_tokens: 4 } };

const ORIGINAL_CONSOLE = { log: console.log, warn: console.warn, error: console.error };
const ORIGINAL_RECORD = tokenUsage.recordFromResponse;
let printed;

test.beforeEach(() => {
  printed = [];
  for (const level of ['log', 'warn', 'error']) {
    console[level] = (...args) => { printed.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
  }
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS = JSON.stringify({ schools: [
    { id: 'leak-school', vendor: 'anthropic', apiKeyEnv: 'SCHOOL_AI_KEY_LEAK', userIds: ['u-school'] },
    { id: 'literal-school', vendor: 'anthropic', apiKey: KEY, userIds: ['u-literal'] }] });
  process.env.SCHOOL_AI_KEY_LEAK = KEY;
  gateway.__setMockAnthropicClient({ messages: { async create() { return MESSAGE; } } });
});
test.afterEach(() => {
  Object.assign(console, ORIGINAL_CONSOLE);
  tokenUsage.recordFromResponse = ORIGINAL_RECORD;
  gateway.__setMockAnthropicClient(null);
  anthropic.__setSchoolClientForTest(KEY, null);
  for (const k of ['SCHOOL_AI_SETTINGS_ENABLED', 'SCHOOL_AI_SETTINGS', 'SCHOOL_AI_KEY_LEAK']) delete process.env[k];
});

function everythingIn(err) {
  const own = {};
  for (const k of Object.getOwnPropertyNames(err)) {
    try { own[k] = err[k]; } catch (_) { /* getter */ }
  }
  let json = '';
  try { json = JSON.stringify(own, (_k, v) => (v instanceof Error ? { m: v.message, s: v.stack, ...v } : v)); } catch (_) { json = ''; }
  return [String(err.message), String(err.stack), json].join('\n');
}

test("1-3. the school's vendor fails with an error that echoes the key: it reaches no log, no error, no usage row", async () => {
  const metas = [];
  tokenUsage.recordFromResponse = (_r, meta) => { metas.push(meta); return true; };
  // Worst case: a vendor (or a proxy in front of it) puts the key in its error text.
  anthropic.__setSchoolClientForTest(KEY, { messages: {
    async create() { const e = new Error(`401 invalid x-api-key ${KEY}`); e.status = 401; e.headers = { 'x-api-key': KEY }; throw e; },
  } });
  let caught = null;
  try {
    await gateway.callModelWithTool('S', [], TOOL, { userId: 'u-school' });
  } catch (err) { caught = err; }
  assert.ok(caught, 'the call failed');
  assert.equal(caught.code, 'school_ai_unavailable');
  assert.ok(!everythingIn(caught).includes(KEY), 'the error a caller (and the browser) sees carries no key');
  assert.ok(!printed.join('\n').includes(KEY), `no log line contains the key:\n${printed.join('\n')}`);

  // A successful school call: the usage metadata names no key.
  anthropic.__setSchoolClientForTest(KEY, { messages: { async create() { return MESSAGE; } } });
  await gateway.callModelWithTool('S', [], TOOL, { userId: 'u-school' });
  assert.equal(metas.length, 1);
  assert.ok(!JSON.stringify(metas[0]).includes(KEY), 'token_usage metadata carries no key');
});

test('4. a setting that carries a literal key instead of naming an env var is refused, never used', async () => {
  anthropic.__setSchoolClientForTest(KEY, { messages: { async create() { return MESSAGE; } } });
  await assert.rejects(
    gateway.callModelWithTool('S', [], TOOL, { userId: 'u-literal' }),
    (err) => err.code === 'school_ai_unavailable' && !everythingIn(err).includes(KEY),
  );
  assert.ok(!printed.join('\n').includes(KEY));
});

test('5. a setting whose apiKeyEnv is not a SCHOOL_AI_KEY_* name is refused (key_env_not_allowed)', async () => {
  // Pointing a school at ANTHROPIC_API_KEY would run it uncapped on Summit's key; at
  // the Supabase service key it would send that secret to a vendor.
  process.env.SCHOOL_AI_SETTINGS = JSON.stringify({ schools: [
    { id: 'sneaky-school', vendor: 'anthropic', apiKeyEnv: 'ANTHROPIC_API_KEY', userIds: ['u-sneaky'] }] });
  const prev = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = KEY;
  anthropic.__setSchoolClientForTest(KEY, { messages: { async create() { return MESSAGE; } } });
  try {
    await assert.rejects(
      gateway.callModelWithTool('S', [], TOOL, { userId: 'u-sneaky' }),
      (err) => err.code === 'school_ai_unavailable' && err.reason === 'key_env_not_allowed',
    );
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prev;
  }
});
