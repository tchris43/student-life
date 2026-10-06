// @covers L19, X4
//
// CONTRACT — the AI gateway border (callModel / streamModel / callModelWithTool /
// hasApiKey, and the retry and token-metering policy that rides on them).
//
// WHAT THE BORDER IS. The one door every Summit area goes through to run a prompt
// against a model. Three questions it answers:
//   * "run this prompt and stream the reply"   -> streamModel (a Summit TURN)
//   * "run this prompt and return the tool call" -> callModelWithTool
//   * "is a model available at all?"           -> hasApiKey (seen via /api/setup-status)
// callModel is the raw streaming request underneath streamModel; /api/chat still
// reads its raw stream directly until the model-stream border's stage 2.
//
// WHY THIS FILE EXISTS. Written BEFORE these functions moved out of server.js
// (refactor step 1, Design B, rulings ledger #111) to pin what they do TODAY, so the
// move can prove it changed nothing. It reaches them the way their consumers do —
// through server.js's exports and the HTTP app — so it stays valid on both sides of
// the move.
//
// WHAT EACH TEST PINS, in plain words:
//   * the exact request callModel sends: model resolution, caching, which optional
//     fields appear ONLY when passed, and that a retry budget is per-request only
//   * the mock Prober turn (TEST_MOCK_ANTHROPIC + an end_probe tool) never touches
//     the client, and every other call does
//   * every mock tool-call shape callModelWithTool returns in mock mode
//   * the real tool call: forced vs "any" tool choice, model resolution, the
//     temperature allow-list, the cache opt-out, streaming vs not
//   * token metering: exactly one usage row per successful call, none on a failure,
//     and a TRUNCATED tool input still bills and comes back as code 'output_truncated'
//   * hasApiKey: mock mode always counts as "a model is available"
//
// HONEST FLOOR. Everything here runs against a fake client. What the real Anthropic
// API could do that these fakes do not: reject a field these tests assume is accepted
// (that is the live tier's job — tests/live_*.js), or change Message shape.
//
// Run: node --test tests/contracts/ai-gateway-border.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { sdkStream, turnEvents } = require('./helpers/stream-fakes.js');
const tokenUsage = require('../../token-usage.js');
const server = require('../../server.js');

const {
  callModel, streamModel, callModelWithTool, __setMockAnthropicClient,
  CHAT_STREAM_MAX_RETRIES, ANTHROPIC_CLIENT_OPTION_KEYS, AGENT_CONFIG,
} = server;

// ── helpers ──────────────────────────────────────────────────────────────────────

const ENV_KEYS = ['TEST_MOCK_ANTHROPIC', 'MODEL', 'A2_MODEL', 'FORCE_A2_THROW', 'FORCE_A2_FAIL',
  'SCORER_MODEL', 'DECOMPOSER_MODEL', 'A5_MODEL', 'ANTHROPIC_API_KEY'];
const savedEnv = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
function resetEnv() {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  delete process.env.TEST_MOCK_ANTHROPIC;
  delete process.env.MODEL;
  delete process.env.A2_MODEL;
  delete process.env.FORCE_A2_THROW;
  delete process.env.FORCE_A2_FAIL;
}

/** A fake Anthropic client recording every call. */
function fakeClient({ createReturns, streamObj } = {}) {
  const calls = { create: [], stream: [] };
  return {
    calls,
    messages: {
      async create(body, opts) {
        calls.create.push({ body, opts });
        if (typeof createReturns === 'function') return createReturns(body, opts);
        return createReturns;
      },
      stream(params) {
        calls.stream.push(params);
        return streamObj;
      },
    },
  };
}

/** Capture tokenUsage.recordFromResponse calls (the metering hook). */
function captureMetering() {
  const original = tokenUsage.recordFromResponse;
  const rows = [];
  tokenUsage.recordFromResponse = (response, meta) => { rows.push({ response, meta }); };
  return { rows, restore: () => { tokenUsage.recordFromResponse = original; } };
}

const TOOL = { name: 'produce_gameplan', description: 'd', input_schema: { type: 'object' } };
const MESSAGE = { id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'produce_gameplan', input: { a: 1 } }], stop_reason: 'tool_use', usage: { input_tokens: 3, output_tokens: 4 } };

async function drain(turn) {
  const out = [];
  for (let ev = await turn.read(); ev !== null; ev = await turn.read()) out.push(ev);
  return out;
}

test.beforeEach(resetEnv);
test.afterEach(() => { __setMockAnthropicClient(null); resetEnv(); });

// ── constants the policy rests on ────────────────────────────────────────────────

test('retry policy: /api/chat gets 4 retries; the shared client sets no global budget', () => {
  assert.equal(CHAT_STREAM_MAX_RETRIES, 4);
  assert.deepEqual(ANTHROPIC_CLIENT_OPTION_KEYS, ['apiKey']);
  // COUNTER-EXAMPLE: add maxRetries to the client options (the reverted 2026-09-19
  // global bump) and the key list grows; the Scorer would retry 15x.
});

test('AGENT_CONFIG.synthesis is the tool-call default: Haiku 4.5, 8192 tokens, temperature 0.1', () => {
  assert.deepEqual(AGENT_CONFIG.synthesis, { max_tokens: 8192, temperature: 0.1, model: 'claude-haiku-4-5' });
  // COUNTER-EXAMPLE: shrink max_tokens back to 2048 and project gameplans truncate.
});

// ── callModel: the raw streaming request ─────────────────────────────────────────

test('callModel with no options sends exactly the default request and returns the client result untouched', async () => {
  const sentinel = { sentinel: true };
  const client = fakeClient({ createReturns: sentinel });
  __setMockAnthropicClient(client);
  const messages = [{ role: 'user', content: 'hi' }];
  const out = await callModel('SYS', messages);
  assert.equal(out, sentinel, 'callModel returns what the client returned');
  assert.equal(client.calls.create.length, 1);
  const { body, opts } = client.calls.create[0];
  assert.deepEqual(body, {
    model: 'claude-opus-4-6',
    max_tokens: 4096,
    stream: true,
    cache_control: { type: 'ephemeral' },
    system: [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }],
    messages,
  });
  assert.equal(body.messages, messages, 'the messages array is passed by reference, never rebuilt');
  assert.equal(opts, undefined, 'no request options unless maxRetries is passed');
  // COUNTER-EXAMPLE: default temperature onto the body, or drop the top-level
  // cache_control, and the deepEqual fails.
});

test('callModel model resolution: options.model, then MODEL env, then claude-opus-4-6', async () => {
  const client = fakeClient({ createReturns: {} });
  __setMockAnthropicClient(client);
  process.env.MODEL = 'env-model';
  await callModel('S', [], { model: 'opt-model' });
  await callModel('S', []);
  delete process.env.MODEL;
  await callModel('S', []);
  assert.deepEqual(client.calls.create.map((c) => c.body.model), ['opt-model', 'env-model', 'claude-opus-4-6']);
  // COUNTER-EXAMPLE: ignore options.model (the pre-2026-08-12 bug) and the first is env-model.
});

test('callModel passes optional fields ONLY when given, and maxRetries as a request OPTION, not body', async () => {
  const client = fakeClient({ createReturns: {} });
  __setMockAnthropicClient(client);
  const tools = [{ name: 't' }];
  await callModel('S', [], {
    max_tokens: 99, temperature: 0.3, thinking: { type: 'adaptive' }, tools,
    tool_choice: { type: 'auto' }, output_config: { effort: 'low' }, maxRetries: 4,
    idleTimeoutMs: 5000, endpoint: 'x', sessionId: 'abc',
  });
  const { body, opts } = client.calls.create[0];
  assert.equal(body.max_tokens, 99);
  assert.equal(body.temperature, 0.3);
  assert.deepEqual(body.thinking, { type: 'adaptive' });
  assert.equal(body.tools, tools);
  assert.deepEqual(body.tool_choice, { type: 'auto' });
  assert.deepEqual(body.output_config, { effort: 'low' });
  assert.deepEqual(opts, { maxRetries: 4 });
  for (const k of ['maxRetries', 'idleTimeoutMs', 'endpoint', 'sessionId']) {
    assert.equal(k in body, false, `${k} must never reach the request body`);
  }
  // COUNTER-EXAMPLE: spread options into the body and idleTimeoutMs/maxRetries are
  // sent to Anthropic as unknown fields (silent no-op, then a 400 on a strict model).
});

test('callModel surfaces a client error unchanged', async () => {
  const boom = new Error('overloaded');
  __setMockAnthropicClient(fakeClient({ createReturns: () => { throw boom; } }));
  await assert.rejects(() => callModel('S', []), (e) => e === boom);
});

// ── streamModel: "run this prompt and stream the reply" ──────────────────────────

const END_PROBE = { name: 'end_probe', input_schema: { type: 'object' } };

test('streamModel mock Prober: ordinary turn yields two text events then done, and never calls the client', async () => {
  process.env.TEST_MOCK_ANTHROPIC = '1';
  const client = fakeClient({ createReturns: () => { throw new Error('must not be called'); } });
  __setMockAnthropicClient(client);
  const turn = await streamModel('S', [{ role: 'user', content: 'hello' }], { tools: [END_PROBE] });
  assert.deepEqual(await drain(turn), [
    { type: 'text', text: '[mock prober] ' },
    { type: 'text', text: "question 1: what's the consumer surplus here?" },
    { type: 'done', stopReason: 'end_turn', usage: null },
  ]);
  assert.equal(client.calls.create.length, 0);
  // COUNTER-EXAMPLE: gate the mock on TEST_MOCK alone and the A1/A3 chat path (no
  // end_probe tool) would also get Prober text in mock mode — see the next test.
});

test('streamModel mock Prober: __END_PROBE__ in the last message ends the probe with an end_probe tool call', async () => {
  process.env.TEST_MOCK_ANTHROPIC = '1';
  __setMockAnthropicClient(fakeClient({ createReturns: () => { throw new Error('must not be called'); } }));
  const turn = await streamModel('S', [{ role: 'user', content: 'ok __END_PROBE__' }], { tools: [{ name: 'other' }, END_PROBE] });
  assert.deepEqual(await drain(turn), [
    { type: 'text', text: '[mock prober] ' },
    { type: 'text', text: "that's everything I need; results coming." },
    { type: 'tool', id: 'toolu_mock_end_probe', name: 'end_probe', input: {} },
    { type: 'done', stopReason: 'tool_use', usage: null },
  ]);
});

test('streamModel without an end_probe tool goes to the client even in mock mode, and decodes the real stream', async () => {
  process.env.TEST_MOCK_ANTHROPIC = '1';
  const client = fakeClient({ createReturns: () => sdkStream(turnEvents({ text: ['Hi', ' there'] })) });
  __setMockAnthropicClient(client);
  const turn = await streamModel('S', [{ role: 'user', content: 'x' }], { tools: [{ name: 'end_intake' }], idleTimeoutMs: 60000, endpoint: 'chat' });
  const events = await drain(turn);
  assert.deepEqual(events.filter((e) => e.type === 'text').map((e) => e.text), ['Hi', ' there']);
  assert.equal(events[events.length - 1].type, 'done');
  assert.equal(client.calls.create.length, 1);
  assert.equal('idleTimeoutMs' in client.calls.create[0].body, false);
  // COUNTER-EXAMPLE: hand callers the SDK stream instead of a turn and read() is undefined.
});

test('streamModel with the mock OFF goes to the client even when end_probe is offered', async () => {
  const client = fakeClient({ createReturns: () => sdkStream(turnEvents({ text: ['real'] })) });
  __setMockAnthropicClient(client);
  const turn = await streamModel('S', [{ role: 'user', content: '__END_PROBE__' }], { tools: [END_PROBE] });
  const events = await drain(turn);
  assert.deepEqual(events.filter((e) => e.type === 'text').map((e) => e.text), ['real']);
  assert.equal(client.calls.create.length, 1);
});

test('streamModel over a client result that is not an SDK stream fails at the border with the named cause', async () => {
  __setMockAnthropicClient(fakeClient({ createReturns: { not: 'a stream' } }));
  const orig = console.error; console.error = () => {};
  try {
    await assert.rejects(() => streamModel('S', []), /no toReadableStream\(\)/);
  } finally { console.error = orig; }
});

// ── callModelWithTool: mock mode ─────────────────────────────────────────────────

async function mockToolCall(name) {
  process.env.TEST_MOCK_ANTHROPIC = '1';
  return callModelWithTool('S', [], { name, input_schema: { type: 'object' } });
}

test('callModelWithTool mock mode: each tool name gets its own canned Anthropic-shaped tool_use', async () => {
  const expectedKeys = {
    emit_reports: ['student_report', 'prof_report', 'principle_gaps', 'lecture_score'],
    decompose_material: ['principle_hierarchy', 'seeds', 'depth_target'],
    decompose_source: ['decomposed_source_material', 'decomposition', 'links'],
    record_encoding: ['nodes'],
    report_close_detection: ['is_closing_transfer_problem', 'application_problem', 'confidence'],
    produce_gameplan: ['schema_version', 'mode', 'course_id', 'topic', 'motivation', 'background_landscape',
      'observed_relationship_to_material', 'what_didnt_surface', 'analogical_domain', 'posture',
      'principle_hierarchy', 'source_material_refs'],
    some_unknown_tool: null, // falls through to the gameplan default
  };
  for (const [name, keys] of Object.entries(expectedKeys)) {
    const res = await mockToolCall(name);
    assert.equal(res.type, 'message');
    assert.equal(res.stop_reason, 'tool_use');
    assert.equal(res.content.length, 1);
    assert.equal(res.content[0].type, 'tool_use');
    assert.equal(res.content[0].name, name, `${name}: the tool_use names the requested tool`);
    const want = keys || expectedKeys.produce_gameplan;
    assert.deepEqual(Object.keys(res.content[0].input), want, `${name}: input shape`);
    assert.ok(res.usage && typeof res.usage.input_tokens === 'number');
  }
  // COUNTER-EXAMPLE: drop the emit_reports branch and the Scorer smoke test gets a
  // gameplan back — this test names which tool lost its mock.
});

test('callModelWithTool mock mode: a gameplan mock is schema-version 2.2.0 standalone; record_encoding has a rich and a thin node', async () => {
  const gp = await mockToolCall('produce_gameplan');
  assert.equal(gp.content[0].input.schema_version, '2.2.0');
  assert.equal(gp.content[0].input.mode, 'standalone');
  assert.equal(gp.content[0].input.course_id, null);
  const enc = await mockToolCall('record_encoding');
  assert.deepEqual(enc.content[0].input.nodes.map((n) => [n.node_key, n.is_thin]), [['p1', false], ['p2', true]]);
  const close = await mockToolCall('report_close_detection');
  assert.equal(close.content[0].input.is_closing_transfer_problem, false);
});

test('callModelWithTool mock mode: model labels follow their env overrides', async () => {
  process.env.SCORER_MODEL = 'scorer-x';
  process.env.MODEL = 'model-x';
  assert.equal((await mockToolCall('emit_reports')).model, 'scorer-x');
  assert.equal((await mockToolCall('produce_gameplan')).model, 'model-x');
  delete process.env.SCORER_MODEL;
  delete process.env.MODEL;
  assert.equal((await mockToolCall('emit_reports')).model, 'claude-sonnet-4-6');
  assert.equal((await mockToolCall('produce_gameplan')).model, 'claude-opus-4-6');
  if (savedEnv.SCORER_MODEL !== undefined) process.env.SCORER_MODEL = savedEnv.SCORER_MODEL;
});

test('callModelWithTool mock mode: an ARRAY of tools mocks the FIRST one', async () => {
  process.env.TEST_MOCK_ANTHROPIC = '1';
  const res = await callModelWithTool('S', [], [{ name: 'decompose_source' }, { name: 'report_not_in_source' }]);
  assert.equal(res.content[0].name, 'decompose_source');
});

test('callModelWithTool mock mode never touches the client and records no usage', async () => {
  process.env.TEST_MOCK_ANTHROPIC = '1';
  const client = fakeClient({ createReturns: () => { throw new Error('must not be called'); } });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  try {
    await callModelWithTool('S', [], TOOL);
    assert.equal(client.calls.create.length, 0);
    assert.equal(m.rows.length, 0, 'mock responses are not metered');
  } finally { m.restore(); }
});

test('FORCE_A2_THROW throws before anything; FORCE_A2_FAIL returns a schema-invalid gameplan (even with the mock off)', async () => {
  process.env.FORCE_A2_THROW = '1';
  await assert.rejects(() => callModelWithTool('S', [], TOOL), /FORCE_A2_THROW/);
  delete process.env.FORCE_A2_THROW;
  process.env.FORCE_A2_FAIL = '1';
  const res = await callModelWithTool('S', [], TOOL);
  assert.deepEqual(res.content[0].input, { schema_version: 'invalid_test_value' });
  assert.equal(res.content[0].name, 'produce_gameplan');
});

// ── callModelWithTool: the real request ──────────────────────────────────────────

test('callModelWithTool one tool: forced tool_choice, Haiku default, 8192 tokens, temperature 0.1, cached system', async () => {
  const client = fakeClient({ createReturns: MESSAGE });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  try {
    const messages = [{ role: 'user', content: 'x' }];
    const res = await callModelWithTool('SYS', messages, TOOL);
    assert.equal(res, MESSAGE, 'returns the assembled Message unchanged');
    assert.equal(client.calls.stream.length, 0, 'non-streaming unless options.stream === true');
    const { body, opts } = client.calls.create[0];
    assert.equal(opts, undefined);
    assert.deepEqual(body, {
      model: 'claude-haiku-4-5',
      max_tokens: 8192,
      temperature: 0.1,
      system: [{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }],
      messages,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: 'produce_gameplan' },
    });
  } finally { m.restore(); }
  // COUNTER-EXAMPLE: set tool_choice 'auto' and the model may answer in prose no
  // parser reads; add `stream` to the body and every caller breaks.
});

test('callModelWithTool several tools: tool_choice any, all tools sent in order', async () => {
  const client = fakeClient({ createReturns: MESSAGE });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  try {
    const tools = [{ name: 'a' }, { name: 'b' }];
    await callModelWithTool('S', [], tools);
    assert.deepEqual(client.calls.create[0].body.tools, tools);
    assert.deepEqual(client.calls.create[0].body.tool_choice, { type: 'any' });
  } finally { m.restore(); }
});

test('callModelWithTool model resolution: options.model > A2_MODEL > synthesis default; temperature only for allow-listed models', async () => {
  const client = fakeClient({ createReturns: MESSAGE });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  try {
    process.env.A2_MODEL = 'claude-sonnet-4-6';
    process.env.MODEL = 'claude-ignored';
    await callModelWithTool('S', [], TOOL, { model: 'claude-opus-5' });
    await callModelWithTool('S', [], TOOL);
    delete process.env.A2_MODEL;
    await callModelWithTool('S', [], TOOL, { temperature: 0.9, max_tokens: 10 });
    const bodies = client.calls.create.map((c) => c.body);
    assert.equal(bodies[0].model, 'claude-opus-5');
    assert.equal('temperature' in bodies[0], false, 'a post-4.6 model never gets temperature (hard 400)');
    assert.equal(bodies[1].model, 'claude-sonnet-4-6');
    assert.equal(bodies[1].temperature, 0.1);
    assert.equal(bodies[2].model, 'claude-haiku-4-5');
    assert.equal(bodies[2].temperature, 0.9);
    assert.equal(bodies[2].max_tokens, 10);
  } finally { m.restore(); }
  // COUNTER-EXAMPLE: turn the allow-list into a deny-list and an unrecognized new
  // model gets temperature and 400s.
});

test('callModelWithTool cache:false drops the cache marker; thinking and output_config pass through only when given', async () => {
  const client = fakeClient({ createReturns: MESSAGE });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  try {
    await callModelWithTool('S', [], TOOL, { cache: false, thinking: { type: 'adaptive' }, output_config: { effort: 'medium' } });
    await callModelWithTool('S', [], TOOL);
    const [a, b] = client.calls.create.map((c) => c.body);
    assert.deepEqual(a.system, [{ type: 'text', text: 'S' }]);
    assert.deepEqual(a.thinking, { type: 'adaptive' });
    assert.deepEqual(a.output_config, { effort: 'medium' });
    assert.equal('thinking' in b, false);
    assert.equal('output_config' in b, false);
  } finally { m.restore(); }
});

// ── token metering ───────────────────────────────────────────────────────────────

test('metering: one usage row per successful tool call, labeled and attributed', async () => {
  __setMockAnthropicClient(fakeClient({ createReturns: MESSAGE }));
  const m = captureMetering();
  try {
    await callModelWithTool('S', [], TOOL, { endpoint: 'synthesis', sessionId: 'abcdef12-valid', userId: 'u1' });
    await callModelWithTool('S', [], TOOL, { sessionId: '../../etc/passwd' });
    assert.equal(m.rows.length, 2);
    const [a, b] = m.rows;
    assert.equal(a.response, MESSAGE);
    assert.equal(a.meta.endpoint, 'synthesis');
    assert.equal(a.meta.sessionId, 'abcdef12-valid');
    assert.equal(a.meta.userId, 'u1');
    assert.equal(a.meta.fallbackModel, 'claude-haiku-4-5');
    assert.equal(typeof a.meta.latencyMs, 'number');
    assert.equal(b.meta.endpoint, undefined, 'unlabeled: buildUsageRow falls back to the tool name');
    assert.equal(b.meta.sessionId, null, 'an invalid session id is never written');
    assert.equal(b.meta.userId, null);
  } finally { m.restore(); }
  // COUNTER-EXAMPLE: move recording back to the call sites and a forgotten site
  // makes billed calls vanish from token_usage — this test sees zero rows.
});

test('metering: a failed call throws unchanged and records nothing', async () => {
  const boom = new Error('529 overloaded');
  __setMockAnthropicClient(fakeClient({ createReturns: () => { throw boom; } }));
  const m = captureMetering();
  try {
    await assert.rejects(() => callModelWithTool('S', [], TOOL), (e) => e === boom);
    assert.equal(m.rows.length, 0);
  } finally { m.restore(); }
});

test('metering: a throwing meter never fails a successful call', async () => {
  __setMockAnthropicClient(fakeClient({ createReturns: MESSAGE }));
  const original = tokenUsage.recordFromResponse;
  tokenUsage.recordFromResponse = () => { throw new Error('meter down'); };
  const orig = console.error; console.error = () => {};
  try {
    assert.equal(await callModelWithTool('S', [], TOOL), MESSAGE);
  } finally { tokenUsage.recordFromResponse = original; console.error = orig; }
});

// ── streaming tool calls + truncation ────────────────────────────────────────────

function fakeToolStream({ finalMessage, currentMessage = null } = {}) {
  return {
    currentMessage,
    on() { return this; },
    abort() {},
    finalMessage,
  };
}

test('stream:true uses messages.stream() and returns finalMessage(); metered once', async () => {
  const client = fakeClient({ streamObj: fakeToolStream({ finalMessage: async () => MESSAGE }) });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  try {
    const res = await callModelWithTool('S', [], TOOL, { stream: true });
    assert.equal(res, MESSAGE);
    assert.equal(client.calls.create.length, 0);
    assert.equal(client.calls.stream.length, 1);
    assert.equal('stream' in client.calls.stream[0], false, 'the stream flag is not a body field');
    assert.equal(m.rows.length, 1);
  } finally { m.restore(); }
});

test('truncated tool JSON: throws code output_truncated AND bills the last snapshot', async () => {
  const snapshot = { model: 'claude-opus-5', usage: { input_tokens: 10, output_tokens: 999 } };
  const client = fakeClient({
    streamObj: fakeToolStream({
      currentMessage: snapshot,
      finalMessage: async () => { throw new SyntaxError('Expected double-quoted property name in JSON at position 24492'); },
    }),
  });
  __setMockAnthropicClient(client);
  const m = captureMetering();
  const orig = console.error; console.error = () => {};
  try {
    await assert.rejects(
      () => callModelWithTool('S', [], TOOL, { stream: true, endpoint: 'carve' }),
      (e) => e.code === 'output_truncated' && e.cause instanceof SyntaxError && /did not parse/.test(e.message),
    );
    assert.equal(m.rows.length, 1);
    assert.equal(m.rows[0].response, snapshot);
    assert.equal(m.rows[0].meta.endpoint, 'carve');
  } finally { m.restore(); console.error = orig; }
  // COUNTER-EXAMPLE: let the raw SyntaxError escape and ~10 minutes of Opus spend
  // leaves no token_usage row (the 2026-09-22 measured failure).
});

test('a non-JSON streaming failure propagates untouched and is not billed', async () => {
  const boom = new Error('socket hang up');
  __setMockAnthropicClient(fakeClient({ streamObj: fakeToolStream({ finalMessage: async () => { throw boom; } }) }));
  const m = captureMetering();
  try {
    await assert.rejects(() => callModelWithTool('S', [], TOOL, { stream: true }), (e) => e === boom);
    assert.equal(m.rows.length, 0);
  } finally { m.restore(); }
});

test('stream:true with idleTimeoutMs reports stream stats on success', async () => {
  const listeners = {};
  const streamObj = {
    on(evt, fn) { listeners[evt] = fn; return this; },
    abort() {},
    async finalMessage() { listeners.streamEvent(); listeners.streamEvent(); return MESSAGE; },
  };
  __setMockAnthropicClient(fakeClient({ streamObj }));
  const m = captureMetering();
  let stats = null;
  try {
    await callModelWithTool('S', [], TOOL, { stream: true, idleTimeoutMs: 60000, onStreamStats: (s) => { stats = s; } });
    assert.equal(stats.events, 2);
    assert.equal(stats.idleMs, 60000);
    assert.equal(typeof stats.maxGapMs, 'number');
  } finally { m.restore(); }
});

// ── post-move: the gateway module itself (added after the 2026-10-05 move) ───────

test('server.js re-exports the gateway, not a copy; createMessage and the OCR client follow the test mock', async () => {
  // Step 3 (2026-10-06): legacyRawClient() was retired; its six sites now call
  // createMessage / ocrMessageClient. The invariant it carried — the client is read at
  // CALL time, so a test's swap reaches those sites — moved with them.
  const gateway = require('../../lib/ai-gateway.js');
  for (const name of ['callModel', 'streamModel', 'callModelWithTool', '__setMockAnthropicClient',
    'AGENT_CONFIG', 'CHAT_STREAM_MAX_RETRIES', 'ANTHROPIC_CLIENT_OPTION_KEYS']) {
    assert.equal(server[name], gateway[name], `${name} must be the gateway's own`);
  }
  assert.equal(/** @type {any} */ (gateway).legacyRawClient, undefined, 'the raw-client escape hatch is gone');
  const answer = { content: [] };
  const client = fakeClient({ createReturns: answer });
  __setMockAnthropicClient(client);
  assert.equal(await gateway.createMessage({ model: 'm' }), answer);
  assert.equal(await gateway.ocrMessageClient.messages.create({ model: 'o' }), answer);
  assert.deepEqual(client.calls.create.map((c) => c.body.model), ['m', 'o']);
  // COUNTER-EXAMPLE: have the gateway cache the client in a const at load and
  // A4 scoring keeps the real client while every test believes it is mocked.
});

// ── hasApiKey: "is a model available" (seen through its consumer) ───────────────

test('hasApiKey: mock mode always reports ready; no key and no mock reports not ready', async () => {
  const srv = await new Promise((resolve) => { const s = server.app.listen(0, () => resolve(s)); });
  const url = `http://localhost:${srv.address().port}/api/setup-status`;
  try {
    process.env.TEST_MOCK_ANTHROPIC = '1';
    delete process.env.ANTHROPIC_API_KEY;
    let body = await (await fetch(url)).json();
    assert.equal(body.ready, true);
    assert.equal(body.model, 'claude-opus-4-6');
    delete process.env.TEST_MOCK_ANTHROPIC;
    body = await (await fetch(url)).json();
    assert.equal(body.ready, false);
    process.env.ANTHROPIC_API_KEY = 'your-api-key-here';
    body = await (await fetch(url)).json();
    assert.equal(body.ready, false, 'the .env.example placeholder does not count as a key');
    process.env.ANTHROPIC_API_KEY = 'sk-real-looking';
    body = await (await fetch(url)).json();
    assert.equal(body.ready, true);
  } finally {
    await new Promise((r) => srv.close(r));
  }
  // COUNTER-EXAMPLE: read the key once at load instead of per call and mock mode
  // 503s every endpoint in a clean shell (the flake hasApiKey's AUDIT describes).
});
