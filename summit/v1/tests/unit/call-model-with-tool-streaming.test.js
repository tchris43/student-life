// Contract test for callModelWithTool's opt-in streaming branch (server.js).
//
// WHY THIS EXISTS: the Anthropic SDK refuses a NON-streaming request whose projected
// duration exceeds its 10-minute default timeout — it throws client-side, before any
// network call, when 3600 * max_tokens / 128000 > 600 (i.e. above 21,333 max_tokens;
// node_modules/@anthropic-ai/sdk/client.js, _calculateNonstreamingTimeout). The
// headless Decomposer shipped at 32000 without streaming and therefore never completed
// a single call for two weeks, reporting only the generic reason 'model_failed'
// (#256 → fixed 2026-08-12). Streaming is the escape hatch, and it is only useful if
// three things hold, which is exactly what this file pins:
//
//   1. `stream: true` actually routes to messages.stream — not messages.create.
//   2. The default (no flag) still routes to messages.create — seven other call sites
//      share this wrapper and must not silently change transport.
//   3. The streamed result is the SAME assembled Message shape, so extractToolInput,
//      the token-usage wrapper, and stop_reason checks are untouched.
//
// These are all mock-level assertions on purpose: they verify the WIRING. They cannot
// prove the live API accepts a forced tool_choice over a stream — that is the
// manual/live tier, and the honest floor here.
//
// Run: node --test tests/unit/call-model-with-tool-streaming.test.js
'use strict';

// Must be cleared BEFORE the call: callModelWithTool short-circuits to a canned mock
// response when this is set, which would bypass the real-API branch under test.
// (The deploy gate sets it process-wide — see tests/run-gate.js.)
delete process.env.TEST_MOCK_ANTHROPIC;

const test = require('node:test');
const assert = require('node:assert/strict');

const server = require('../../server.js');
const { callModelWithTool, __setMockAnthropicClient } = server;

const TOOL = { name: 'decompose_source', description: 'test', input_schema: { type: 'object' } };

// An Anthropic-shaped assembled message — what BOTH transports return.
function finishedMessage() {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-4-5',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 'toolu_test', name: TOOL.name, input: { ok: true } }],
    usage: { input_tokens: 10, output_tokens: 20 },
  };
}

// Records which transport was used. `stream()` returns the SDK's shape: an object with
// finalMessage(), NOT a promise for the message itself.
function makeMockClient(seen) {
  return {
    messages: {
      async create(params) {
        seen.push({ via: 'create', params });
        return finishedMessage();
      },
      stream(params) {
        seen.push({ via: 'stream', params });
        return { finalMessage: async () => finishedMessage() };
      },
    },
  };
}

test('stream: true routes to messages.stream and returns the assembled message', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    const response = await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      stream: true,
      max_tokens: 64000,
      endpoint: 'decompose-runner',
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].via, 'stream');
    // The whole point: the caller gets a finished Message, never a stream handle.
    assert.equal(response.stop_reason, 'tool_use');
    assert.equal(response.content[0].type, 'tool_use');
    assert.deepEqual(response.content[0].input, { ok: true });
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if someone makes streaming the default. Seven other call sites share this
// wrapper; flipping their transport is a change none of them asked for.
test('no stream flag keeps the non-streaming transport (every other call site)', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      max_tokens: 8192,
      endpoint: 'synthesis',
    });
    assert.equal(seen[0].via, 'create');
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if the streaming branch drops the forced tool_choice or the tool list —
// without tool_choice the model may answer in prose and extractToolInput returns null,
// which the runner reports as 'no_tool_call' rather than anything diagnosable.
test('the streaming branch still forces the tool', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      stream: true,
      max_tokens: 64000,
    });
    const { params } = seen[0];
    assert.deepEqual(params.tool_choice, { type: 'tool', name: TOOL.name });
    assert.equal(params.tools.length, 1);
    assert.equal(params.tools[0].name, TOOL.name);
    assert.equal(params.max_tokens, 64000);
    // `stream` is our own option, not an SDK param — messages.stream() sets the wire
    // flag itself. Passing it through would be harmless but is not the contract.
    assert.equal(params.stream, undefined);
  } finally {
    __setMockAnthropicClient(null);
  }
});
