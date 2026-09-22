// @covers L2
//
// BUG (measured live, 2026-09-22): a carve of the `finances` material failed with a raw
// V8 parse error — "Expected double-quoted property name in JSON at position 24492" —
// and left NO row in token_usage, despite streaming Opus 5 for ~10 minutes and being
// fully billed.
//
// THE MECHANISM, read out of the SDK rather than guessed:
//
// 1. The model hits max_tokens (32000, lib/probe-carve.js:237) and the tool-input JSON
//    is cut off mid-object.
// 2. The SDK re-parses the accumulated tool input on EVERY input_json_delta via
//    partialParse (lib/MessageStream.js, 'input_json_delta' case). partialParse is
//    `JSON.parse(generate(unstrip(strip(tokenize(input)))))`
//    (_vendor/partial-json-parser/parser.js:225) — its repair heuristic normally closes
//    an open object, but on some truncation points it emits something JSON.parse still
//    rejects, and then it throws a RAW SyntaxError.
// 3. That throw surfaces out of `await stream.finalMessage()` inside callModelWithTool,
//    which is BEFORE tokenUsage.recordFromResponse runs — so a fully-billed call is
//    recorded nowhere.
// 4. probe-carve.js:242 has a `stop_reason === 'max_tokens'` guard that returns a clean
//    `truncated` reason, with a comment saying the fix is a bigger cap or a split
//    source. It is never reached, because the throw happens upstream.
//
// So the two costs of one truncation: the professor gets an unexplained crash instead
// of the diagnosis the code already knows how to give, and the money it cost is
// invisible to every cost query we run.
//
// WHAT THIS FILE DOES NOT COVER (honest floor): it does not stop carves from
// truncating. That is a cap question or a reason to turn on the two-phase split, and
// it stays open. This pins only that a truncation is NAMED and BILLED-VISIBLE rather
// than being a crash that costs money silently.

'use strict';

delete process.env.TEST_MOCK_ANTHROPIC;

const test = require('node:test');
const assert = require('node:assert/strict');

const server = require('../../server.js');
const tokenUsage = require('../../token-usage.js');

const { callModelWithTool, __setMockAnthropicClient } = server;

const TOOL = { name: 'decompose_source', description: 'test', input_schema: { type: 'object' } };

// The exact shape the SDK throws: a raw V8 SyntaxError out of partialParse, carrying no
// SDK wrapper and no `code`. Reproduced verbatim from the 2026-09-22 run.
function truncationSyntaxError() {
  return new SyntaxError('Expected double-quoted property name in JSON at position 24492');
}

// A stream whose accumulation blows up, but which still exposes the snapshot the SDK
// built before it did — message_start gave us input_tokens, and the deltas gave a
// running output count. That snapshot is the only surviving evidence of the spend.
function makeTruncatingClient(seen) {
  return {
    messages: {
      async create() { throw new Error('non-streaming transport not under test'); },
      stream(params) {
        seen.push({ params });
        return {
          currentMessage: {
            id: 'msg_truncated',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5',
            stop_reason: 'max_tokens',
            content: [],
            usage: { input_tokens: 19340, output_tokens: 32000 },
          },
          finalMessage: async () => { throw truncationSyntaxError(); },
        };
      },
    },
  };
}

async function callAndCatch(options) {
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, options);
    return null;
  } catch (err) {
    return err;
  }
}

// CE: fails if the truncation throw is left as a bare SyntaxError. Without a stable tag
// the only way a caller can recognise this failure is by string-matching a V8 message,
// which changes between Node versions.
test('a truncated tool-input stream throws a NAMED error, not a raw SyntaxError', async () => {
  __setMockAnthropicClient(makeTruncatingClient([]));
  try {
    const err = await callAndCatch({ stream: true, max_tokens: 32000, endpoint: 'probe_decompose' });
    assert.ok(err, 'the call must still throw — callers depend on that');
    assert.equal(err.code, 'output_truncated');
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if usage recording stays behind the throw. This is the one that makes the
// spend visible; without it every truncated carve is free as far as cost analysis knows.
test('a truncated tool-input stream still records its token usage', async () => {
  const recorded = [];
  const original = tokenUsage.recordFromResponse;
  tokenUsage.recordFromResponse = (response, meta) => {
    recorded.push({ response, meta });
    return true;
  };
  __setMockAnthropicClient(makeTruncatingClient([]));
  try {
    await callAndCatch({ stream: true, max_tokens: 32000, endpoint: 'probe_decompose' });
    assert.equal(recorded.length, 1, 'the billed call must appear in token_usage');
    assert.equal(recorded[0].meta.endpoint, 'probe_decompose');
    assert.equal(recorded[0].response.usage.output_tokens, 32000);
  } finally {
    tokenUsage.recordFromResponse = original;
    __setMockAnthropicClient(null);
  }
});

// CE: fails if someone "fixes" this by swallowing the error and returning the partial
// snapshot as if it were a finished message. A partial carve that looks successful is
// strictly worse than a crash: it would reach validateProbeCarve as a half-built object.
test('the partial snapshot is never returned as a successful message', async () => {
  __setMockAnthropicClient(makeTruncatingClient([]));
  try {
    const err = await callAndCatch({ stream: true, max_tokens: 32000, endpoint: 'probe_decompose' });
    assert.ok(err instanceof Error, 'a truncated carve must not resolve');
  } finally {
    __setMockAnthropicClient(null);
  }
});

// ---------------------------------------------------------------------------
// The other half: the professor must get the SAME answer whichever way it truncated.
// ---------------------------------------------------------------------------

const { runProbeCarve } = require('../../lib/probe-carve.js');

// CE: fails if the tagged throw is left to propagate out of runProbeCarve. It would
// reach the carve loop as a generic thrown error, be retried, and truncate identically
// -- burning a second full-price Opus call to reach the same place.
test('runProbeCarve maps a tagged truncation to the clean `truncated` reason', async () => {
  const out = await runProbeCarve('some source material', {
    prompt: 'test prompt',
    splitDeps: null,
    logger: { log() {}, warn() {}, error() {} },
    callModelWithTool: async () => {
      const err = new Error('output truncated: the tool input JSON did not parse (…)');
      err.code = 'output_truncated';
      throw err;
    },
  });
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'truncated');
});

// CE: fails if the catch is widened to swallow everything. A network error must still
// reach the caller's retry loop -- that one IS worth retrying, and silently turning it
// into 'truncated' would send a professor to shorten a file over a dropped connection.
test('a non-truncation error still propagates out of runProbeCarve', async () => {
  await assert.rejects(
    () => runProbeCarve('some source material', {
      prompt: 'test prompt',
      splitDeps: null,
      logger: { log() {}, warn() {}, error() {} },
      callModelWithTool: async () => { throw new Error('socket hang up'); },
    }),
    /socket hang up/,
  );
});
