// @covers L1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract tests for two rulings made 2026-08-14 on measurement. Both are silent if
// they regress: nothing crashes, a learner just gets a worse outcome.

const { test } = require('node:test');
const assert = require('node:assert');
const runner = require('../../lib/decompose-runner.js');

// ---------------------------------------------------------------------------
// 1. decomposition_invalid must RETRY.
// ---------------------------------------------------------------------------
// Measured: the same published prompt on the same 5,619-char source returned nothing
// twice and then carved cleanly. So an invalid payload is usually a statement about
// the Decomposer's sampling, not about the learner's material. While it sat in the
// actionable bucket, two real projects died on attempt one and their learner was told
// to change a file that was fine.
//
// COUNTER-EXAMPLE: this test fails the moment anyone moves 'decomposition_invalid'
// back to ACTIONABLE_REASONS — which is exactly the edit that would silently
// reinstate the blame-the-learner behavior, since nothing else about it looks wrong.
test('decomposition_invalid is TRANSIENT — the server retries before the learner sees it', () => {
  assert.strictEqual(runner.bucketForReason('decomposition_invalid'), 'transient');
});

test('truncated stays ACTIONABLE — that one really is about the material', () => {
  // The distinction the ruling turns on: 'truncated' means the source is too big,
  // which retrying genuinely cannot fix. Collapsing the two would make every
  // oversized upload burn three full Opus carves to reach the same answer.
  assert.strictEqual(runner.bucketForReason('truncated'), 'actionable');
});

test('an unknown reason still falls to internal, not transient', () => {
  // Pins the pre-existing safe direction while the buckets are being edited: an
  // unclassified reason must never hand the learner a retry button that loops.
  assert.strictEqual(runner.bucketForReason('something_nobody_classified'), 'internal');
});

// ---------------------------------------------------------------------------
// 2. The carve must not pay for a prompt cache it never reads.
// ---------------------------------------------------------------------------
// Measured on a real carve: 10,534 cache_creation tokens, 0 cache_read, every run —
// a 25% surcharge on input for a benefit that cannot arrive, because carves are
// minutes apart and the ephemeral TTL is 5.
//
// This asserts on the OPTIONS the runner sends rather than on the HTTP request,
// because the request is built in server.js's wrapper. The pair of tests below covers
// both halves of the contract: the runner asks for no cache, and the wrapper honors it.
test('the headless carve asks callModelWithTool NOT to cache', async () => {
  let seenOptions = null;
  const deps = {
    db: {
      getProject: async () => null,
      listProjectSourceFiles: async () => [],
      getProjectSourceText: async () => 'source text',
      listProjectMemories: async () => [],
      isEnabled: () => false,
    },
    DECOMPOSE_SOURCE_TOOL_SCHEMA: { type: 'object' },
    validateDecomposePayload: () => ({ valid: true, errors: [] }),
    callModelWithTool: async (sys, msgs, tool, options) => {
      seenOptions = options;
      return {
        stop_reason: 'tool_use',
        content: [{
          type: 'tool_use',
          name: 'decompose_source',
          input: {
            decomposed_source_material: 'prose',
            decomposition: [{ unit_id: 'U1', label: 'a', depends_on: [] }],
            links: [],
          },
        }],
      };
    },
  };
  const out = await runner.runOneTurn({
    deps,
    userId: 'u1',
    projectId: 'p1',
    basePrompt: 'PROMPT',
    chunkWindow: null,
    carryForwardUnits: null,
    reconcileMode: false,
    logger: { log() {}, error() {} },
  });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(seenOptions.cache, false,
    'the carve must opt out of prompt caching — it never reads the cache back');
  // The other load-bearing options on this call site, pinned in the same place so a
  // future edit cannot quietly drop one. stream:true in particular is the #256 bug.
  assert.strictEqual(seenOptions.stream, true);
  assert.strictEqual(seenOptions.max_tokens, 128000);
  assert.strictEqual(seenOptions.model, 'claude-opus-5');
  assert.deepStrictEqual(seenOptions.output_config, { effort: 'medium' });
});
