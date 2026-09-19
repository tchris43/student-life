// Tests for the /api/chat 429/5xx retry budget (2026-09-19).
//
// WHY THIS EXISTS: a rate-limit burst returns 429 before the stream opens, and
// whatever attempts the SDK has left are the only thing between that and a
// learner losing their turn mid-conversation. The SDK default is 2. /api/chat
// now passes 4 as a PER-REQUEST override.
//
// THE THING THESE TESTS ACTUALLY GUARD is not the number -- it is that the
// budget stays OFF the shared client. It was briefly set globally and reverted:
// anthropicClient's other consumers wrap it in their own retry loops (probe
// Scorer 3x, A2 synthesis 2x, A4 scoring 2x) where a bigger inner budget
// multiplies, and lib/ocr.js calls it once per page serially up to 50 pages
// inside a synchronous upload. A future edit that "simplifies" this by moving
// maxRetries onto the client would silently reintroduce all of that.
//
// Run: node --test tests/unit/anthropic-retry-budget.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const Anthropic = require('@anthropic-ai/sdk').default;

process.env.TEST_MOCK_ANTHROPIC = '1';
const fs = require('node:fs');
const path = require('node:path');

const {
  CHAT_STREAM_MAX_RETRIES,
  ANTHROPIC_CLIENT_OPTION_KEYS,
  callModel,
  __setMockAnthropicClient,
} = require('../../server.js');

test('the chat budget is set, and is more than the SDK default of 2', () => {
  assert.strictEqual(typeof CHAT_STREAM_MAX_RETRIES, 'number');
  assert.ok(
    CHAT_STREAM_MAX_RETRIES > 2,
    `expected more than the SDK default of 2, got ${CHAT_STREAM_MAX_RETRIES}`,
  );
});

test('the chat budget stays low enough that a watching learner is not stranded', () => {
  // Against the SDK's own backoff (0.5s, 1s, 2s, 4s, capped at 8s) 4 retries
  // add ~7.5s. That is the FLOOR, not the ceiling: a `retry-after` header is
  // obeyed verbatim with no clamp, so each attempt can wait as long as
  // Anthropic asks. This branch is not heartbeated and the client cannot
  // abort, so the learner sees a dead cursor throughout.
  // Counter-example: raise this to 10 and a burst that returns retry-after: 20
  // parks a learner for over three minutes with no signal anything is happening.
  assert.ok(
    CHAT_STREAM_MAX_RETRIES <= 5,
    `${CHAT_STREAM_MAX_RETRIES} retries is too long a silent wait on /api/chat`,
  );
});

test('the budget is NOT on the shared client -- this is the load-bearing one', () => {
  // Counter-example: add `maxRetries` back to ANTHROPIC_CLIENT_OPTIONS and this
  // goes red. That edit looks like a tidy-up and costs the probe Scorer 15 HTTP
  // attempts per scoring run and lib/ocr.js up to six extra minutes on a hung
  // 50-page upload, with nothing else in the suite noticing.
  assert.ok(
    !ANTHROPIC_CLIENT_OPTION_KEYS.includes('maxRetries'),
    'maxRetries must stay a per-request override on /api/chat, never a client default',
  );
});

// The next two tests assert VENDOR behavior, not ours -- they pass with the fix
// fully reverted. They are here to catch an SDK upgrade silently changing the
// option name or which statuses are retryable, which is what the whole fix
// rests on. Do not count them as coverage of the fix itself.
test('`maxRetries` is the option name the SDK actually reads', () => {
  const client = new Anthropic({
    apiKey: 'test-key-not-used',
    maxRetries: CHAT_STREAM_MAX_RETRIES,
  });
  assert.strictEqual(client.maxRetries, CHAT_STREAM_MAX_RETRIES);

  // And prove that assertion has teeth -- a wrong key falls back to 2 rather
  // than erroring, which is the silent failure being pinned. The same is true
  // of the per-request options object callModel builds.
  const typoed = new Anthropic({ apiKey: 'test-key-not-used', max_retries: 9 });
  assert.strictEqual(typoed.maxRetries, 2);
});

test('the SDK retries 429 and 529, which is what this budget is for', async () => {
  const client = new Anthropic({ apiKey: 'test-key-not-used' });
  const stub = (status) => ({ status, headers: { get: () => null } });
  for (const status of [429, 500, 529]) {
    assert.strictEqual(
      await client.shouldRetry(stub(status)),
      true,
      `expected ${status} to be retryable`,
    );
  }
  assert.strictEqual(
    await client.shouldRetry(stub(400)),
    false,
    'a 400 is our bug, not a transient one -- retrying it wastes the budget',
  );
});

test('callModel forwards maxRetries as REQUEST OPTIONS, not as request body', async () => {
  // The silent failure this pins: the SDK ignores unknown body fields, so
  // putting maxRetries in the first argument would ship, log nothing, and
  // retry exactly twice forever.
  const seen = [];
  __setMockAnthropicClient({
    messages: { create: (body, opts) => { seen.push({ body, opts }); return 'stream'; } },
  });
  try {
    await callModel('sys', [{ role: 'user', content: 'hi' }], {
      maxRetries: CHAT_STREAM_MAX_RETRIES,
    });
    assert.strictEqual(seen.length, 1);
    assert.strictEqual(seen[0].opts?.maxRetries, CHAT_STREAM_MAX_RETRIES);
    assert.ok(
      !('maxRetries' in seen[0].body),
      'maxRetries must not ride along in the request body',
    );
  } finally {
    __setMockAnthropicClient(null);
  }
});

test('callModel leaves every other caller on the SDK default', async () => {
  // Counter-example: default options.maxRetries to CHAT_STREAM_MAX_RETRIES in
  // callModel and this goes red -- which is the edit that would hand the probe
  // Scorer 15 HTTP attempts.
  const seen = [];
  __setMockAnthropicClient({
    messages: { create: (body, opts) => { seen.push({ body, opts }); return 'stream'; } },
  });
  try {
    await callModel('sys', [{ role: 'user', content: 'hi' }], {});
    assert.strictEqual(seen[0].opts, undefined);
  } finally {
    __setMockAnthropicClient(null);
  }
});

test('the /api/chat call site is the one that actually sets the budget', () => {
  // The gap the mechanism tests leave: callModel forwarding maxRetries proves
  // nothing if the chat handler stopped passing it. Nothing else in the suite
  // reaches that line -- driving the route would need a full session fixture --
  // so this reads the source, the same drift-trap shape as the legal-version
  // tests. Counter-example: delete `maxRetries: CHAT_STREAM_MAX_RETRIES` from
  // callOptions and this is the only test in the file that goes red.
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.match(
    src,
    // Line-scoped: `.` never matches a newline, so this cannot drift onto some
    // other `maxRetries` elsewhere in the file.
    /^\s*let callOptions = \{.*maxRetries: CHAT_STREAM_MAX_RETRIES.*$/m,
    'the /api/chat call site must pass the retry budget -- it is the only path that gets one',
  );
});
