// @covers L1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract test for the #263 decompose GATE vocabulary.
//
// Taylor ruled 2026-08-11 that a session waits for a successful background carve. That
// reverses the warm-start posture the runner was built with (lib/decompose-runner.js
// :19-23), and it means a wrong answer here is a LOCKOUT, not a delay — which is why
// the derivation is a pure function with its own test rather than inline logic in the
// two places that call it (the /api/chat gate and GET /api/projects/:id).
//
// The invariants pinned:
//   1. AC2 — a project WITH a master_gameplan is never gated. Every project created
//      before #256 has one and no carve; gating those locks out every existing learner.
//   2. A project with NO source is never gated (source-less design is legitimate).
//   3. AC7 — a stale 'running' row reports as retryable, not as a permanent spinner.
//      This is the ONLY detector for a deploy that landed mid-carve.
//   4. Taylor's three buckets map to the three failed_* states, and canRetry is TRUE
//      for exactly one of them.
//   5. An UNKNOWN reason falls to internal (no retry button), not transient.
//
// COUNTER-EXAMPLES (what these would catch):
//   - Drop the hasMasterGameplan short-circuit → test 1 fails. That is the change that
//     would lock every pre-#256 learner out of their own course on deploy.
//   - Make the unknown-reason default 'transient' → test 5 fails. That is how a learner
//     ends up with a retry button on a bug retrying cannot fix.
//   - Set canRetry on failed_actionable/failed_internal → test 4 fails; the retry
//     endpoint trusts canRetry as its only authorization to spend a forced 32k call.
//
// Run: node --test tests/unit/decompose-gate.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  deriveDecomposeState,
  bucketForReason,
  STALE_RUNNING_MS,
  MAX_AUTO_ATTEMPTS,
  runProjectDecomposeWithRetry,
} = require('../../lib/decompose-runner.js');

const WITH_SOURCE = { hasSource: true, hasMasterGameplan: false };
const NOW = Date.parse('2026-08-11T12:00:00Z');

// ---------------------------------------------------------------------------
// 1. Scope — who the gate does NOT apply to
// ---------------------------------------------------------------------------

test('a DESIGNED project is never gated, even with no carve and a failed status', () => {
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'model_failed', attempts: 9, updatedAt: null },
    { hasSource: true, hasMasterGameplan: true },
    NOW,
  );
  assert.equal(s.state, 'ready', 'AC2: a pre-#256 project must fall straight through');
  assert.equal(s.reason, null, 'no failure reason should leak onto a project out of scope');
});

test('a project with NO source is never gated', () => {
  const s = deriveDecomposeState(
    { status: null, reason: null, attempts: 0, updatedAt: null },
    { hasSource: false, hasMasterGameplan: false },
    NOW,
  );
  assert.equal(s.state, 'ready', 'source-less design is a legitimate shape — nothing to carve');
});

// ---------------------------------------------------------------------------
// 2. The happy path and the in-flight path
// ---------------------------------------------------------------------------

test('a stored carve reads ready', () => {
  const s = deriveDecomposeState(
    { status: 'ready', reason: null, attempts: 1, updatedAt: new Date(NOW).toISOString() },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'ready');
  assert.equal(s.canRetry, false, 'nothing to retry on a ready project');
});

test('a FRESH running row reads running and offers no retry', () => {
  const s = deriveDecomposeState(
    { status: 'running', reason: null, attempts: 1, updatedAt: new Date(NOW - 60000).toISOString() },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'running');
  assert.equal(s.canRetry, false, 'a live carve must not be restartable — that doubles the spend');
});

// ---------------------------------------------------------------------------
// 3. AC7 — process loss
// ---------------------------------------------------------------------------

test('a STALE running row reports as retryable process loss (AC7)', () => {
  const s = deriveDecomposeState(
    { status: 'running', reason: null, attempts: 1, updatedAt: new Date(NOW - STALE_RUNNING_MS - 1000).toISOString() },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'failed_retryable', 'a deploy mid-carve must not spin forever');
  assert.equal(s.reason, 'process_lost');
  assert.equal(s.canRetry, true);
});

test('the stale threshold is generous enough not to kill a healthy long carve', () => {
  const s = deriveDecomposeState(
    { status: 'running', reason: null, attempts: 1, updatedAt: new Date(NOW - STALE_RUNNING_MS + 1000).toISOString() },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'running', 'one second under the threshold is still a live run');
});

// ---------------------------------------------------------------------------
// 4. Taylor's three buckets
// ---------------------------------------------------------------------------

test('the transient bucket is the ONLY one that offers a retry', () => {
  for (const reason of ['model_failed', 'store_failed', 'no_tool_call', 'empty_decompose',
    'precheck_read_error', 'source_read_error',
    // MOVED HERE 2026-08-14 (Taylor, on measurement). An invalid payload looked like a
    // statement about the learner's material; it is usually a statement about the
    // Decomposer's sampling. The same published prompt on the same 5,619-char source
    // returned nothing twice and then carved cleanly on the third draw. Two real
    // projects had already died on attempt one with the learner told to fix a file
    // that was fine. See tests/unit/decompose-reliability-contract.test.js.
    'decomposition_invalid']) {
    const s = deriveDecomposeState({ status: 'failed', reason, attempts: 3 }, WITH_SOURCE, NOW);
    assert.equal(s.state, 'failed_retryable', `${reason} should be retryable`);
    assert.equal(s.canRetry, true, `${reason} should offer the button`);
  }
});

test('the actionable bucket tells the learner to change their material, with NO button', () => {
  // 'truncated' is now the ONLY member: it means the source is too big, which really
  // is the learner's to fix and really cannot be retried into success.
  for (const reason of ['truncated']) {
    const s = deriveDecomposeState({ status: 'failed', reason, attempts: 1 }, WITH_SOURCE, NOW);
    assert.equal(s.state, 'failed_actionable', `${reason} is the learner's to fix`);
    assert.equal(s.canRetry, false, `${reason} must NOT offer a retry — retrying cannot succeed`);
  }
});

test('the internal bucket never offers a retry', () => {
  for (const reason of ['no_prompt', 'validator_unwired', 'flag_off', 'context_failed',
    'bad_arguments', 'no_model_dep']) {
    const s = deriveDecomposeState({ status: 'failed', reason, attempts: 1 }, WITH_SOURCE, NOW);
    assert.equal(s.state, 'failed_internal', `${reason} is our bug`);
    assert.equal(s.canRetry, false, `${reason} would loop forever behind a retry button`);
  }
});

// ---------------------------------------------------------------------------
// 5. The unknown-reason default
// ---------------------------------------------------------------------------

test('an UNKNOWN reason falls to internal, not transient', () => {
  assert.equal(bucketForReason('some_reason_nobody_classified'), 'internal');
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'some_reason_nobody_classified', attempts: 1 },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'failed_internal');
  assert.equal(s.canRetry, false,
    'an unclassified reason is our bug; a retry button on it is the thirty-presses failure');
});

// ---------------------------------------------------------------------------
// 6. Never attempted
// ---------------------------------------------------------------------------

test('no status at all, with a source, is not_started and IS kickable', () => {
  const s = deriveDecomposeState({ status: null, reason: null, attempts: 0 }, WITH_SOURCE, NOW);
  assert.equal(s.state, 'not_started');
  assert.equal(s.canRetry, true,
    'a debounce timer unref\'d away by a deploy leaves NO trace — the learner must not be dead-ended');
});

test('a null row (project row missing the columns) degrades to not_started, never to ready', () => {
  const s = deriveDecomposeState(null, WITH_SOURCE, NOW);
  assert.equal(s.state, 'not_started',
    'an unreadable status must never present as ready — that would walk the learner past the gate');
});

// ---------------------------------------------------------------------------
// 7. The auto-retry wrapper
// ---------------------------------------------------------------------------

function stubDeps() {
  return { db: {}, decomposeSplitEnabled: true, callModelWithTool: () => {} };
}
const quietLogger = { log() {}, error() {} };

test('a transient failure is auto-retried up to MAX_AUTO_ATTEMPTS', async () => {
  let calls = 0;
  // Driven through the REAL function rather than a stub of it, so the test exercises
  // the wrapper's actual call path. A db whose pre-check read throws lands the core on
  // 'precheck_read_error' — a transient reason — on every attempt.
  const deps = stubDeps();
  deps.db = {
    getProjectDecomposedSource: async () => { calls += 1; throw new Error('boom'); },
    getProjectDecomposition: async () => null,
    setProjectDecomposeStatus: async () => ({ updated: true }),
  };
  const res = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: quietLogger, sleep: async () => {},
  });
  assert.equal(res.ran, false);
  assert.equal(res.reason, 'precheck_read_error');
  assert.equal(calls, MAX_AUTO_ATTEMPTS,
    `a transient failure should be attempted ${MAX_AUTO_ATTEMPTS}x total (initial + 2 retries)`);
});

test('an ACTIONABLE/INTERNAL failure is NOT auto-retried', async () => {
  let calls = 0;
  const deps = stubDeps();
  deps.db = {
    getProjectDecomposedSource: async () => null,
    getProjectDecomposition: async () => null,
    getProjectSourceText: async () => { calls += 1; return ''; },   // → 'no_source', a non-failure
    setProjectDecomposeStatus: async () => ({ updated: true }),
  };
  const res = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: quietLogger, sleep: async () => {},
  });
  assert.equal(res.reason, 'no_source');
  assert.equal(calls, 1, 'a non-transient outcome must not burn extra forced model calls');
});

// ---------------------------------------------------------------------------
// 8. Regressions caught by the 2026-08-11 intent-check pass
// ---------------------------------------------------------------------------

test('AC3: a transient failure writes NO failed status while retries remain', async () => {
  const writes = [];
  const deps = stubDeps();
  deps.db = {
    getProjectDecomposedSource: async () => { throw new Error('boom'); },
    getProjectDecomposition: async () => null,
    setProjectDecomposeStatus: async (_id, p) => { writes.push(p.status); return { updated: true }; },
  };
  await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: quietLogger, sleep: async () => {},
  });
  const failedWrites = writes.filter((s) => s === 'failed');
  assert.equal(failedWrites.length, 1,
    'exactly ONE failed status, on the final attempt — a mid-backoff failed row shows the '
    + 'learner a retry button the server is about to make unnecessary, and a press stacks '
    + 'a second 3-attempt run on the pending one');
});

test('a project with source ROWS but no extractable TEXT lands ready, not a spinner', async () => {
  const writes = [];
  const deps = stubDeps();
  deps.db = {
    getProjectDecomposedSource: async () => null,
    getProjectDecomposition: async () => null,
    getProjectSourceText: async () => '',      // scanned PDF, or a read error
    setProjectDecomposeStatus: async (_id, p) => { writes.push(p.status); return { updated: true }; },
  };
  const res = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: quietLogger, sleep: async () => {},
  });
  assert.equal(res.reason, 'no_source');
  assert.ok(writes.includes('ready'),
    'no_source must terminate as ready — writing nothing leaves the row NULL, which the '
    + 'gate reads as not_started and re-kicks forever: a permanent silent lockout');
});

test('an INTERNAL failure persists a status so the learner sees our-end, not a spinner', async () => {
  const writes = [];
  const deps = stubDeps();
  deps.db = {
    getProjectDecomposedSource: async () => null,
    getProjectDecomposition: async () => null,
    getProjectSourceText: async () => 'real source text',
    setProjectDecomposeStatus: async (_id, p) => { writes.push(p); return { updated: true }; },
  };
  // No prompt on disk is unreachable here, so drive the internal bucket through the
  // dependency check instead: no callModelWithTool → 'no_model_dep', an INTERNAL reason.
  delete deps.callModelWithTool;
  const res = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: quietLogger, sleep: async () => {},
  });
  assert.equal(res.reason, 'no_model_dep');
  assert.ok(writes.some((w) => w.status === 'failed' && w.reason === 'no_model_dep'),
    'an internal reason that persists nothing can never reach the screen — the learner '
    + 'gets an indefinitely re-kicked spinner instead of "something is wrong on our end"');
});

// ---------------------------------------------------------------------------
// 9. A file uploaded MID-CARVE (Taylor ruled 2026-08-11: re-carve, don't omit)
// ---------------------------------------------------------------------------

test('a source landing mid-carve triggers a re-carve instead of being silently omitted', async () => {
  const { scheduleProjectDecompose } = require('../../lib/decompose-runner.js');
  // Counts COMPLETED CARVES, not source reads. buildDesignContextBlock reads the source
  // again to build its context block, so getProjectSourceText fires twice per carve —
  // counting reads would read as double the work that actually happened.
  let carves = 0;
  let sourceReads = 0;
  let releaseFirstRun;
  const firstRunGate = new Promise((r) => { releaseFirstRun = r; });

  const deps = {
    decomposeSplitEnabled: true,
    callModelWithTool: async () => ({
      content: [{
        type: 'tool_use',
        name: 'decompose_source',
        input: {
          decomposed_source_material: 'prose',
          decomposition: [{ unit_id: 'u1', label: 'U1', depends_on: [], leaves: [] }],
          links: [],
        },
      }],
    }),
    validateDecomposePayload: () => ({ valid: true }),
    DECOMPOSE_SOURCE_TOOL_SCHEMA: {},
    db: {
      getProject: async () => ({ masterGameplan: null }),
      getProjectDecomposedSource: async () => null,
      getProjectDecomposition: async () => null,
      listProjectMemories: async () => [],
      getProjectSourceText: async () => {
        sourceReads += 1;
        if (sourceReads === 1) await firstRunGate;   // hold carve 1 open so upload B lands mid-flight
        return 'source text';
      },
      clearProjectDecomposeOutput: async () => {},
      setProjectDecomposeOutput: async () => { carves += 1; return { updated: true }; },
      setProjectDecomposeStatus: async () => ({ updated: true }),
    },
  };

  // Upload A — starts a carve that will block inside getProjectSourceText.
  scheduleProjectDecompose({ projectId: 'p-recarve', userId: 'u1', deps, logger: quietLogger, delayMs: 0 });
  await new Promise((r) => setTimeout(r, 30));

  // Upload B lands while that carve is in flight.
  scheduleProjectDecompose({ projectId: 'p-recarve', userId: 'u1', deps, logger: quietLogger, delayMs: 0 });
  await new Promise((r) => setTimeout(r, 30));

  releaseFirstRun();
  await new Promise((r) => setTimeout(r, 120));

  assert.equal(carves, 2,
    'the carve must run a SECOND time after the mid-flight upload — one carve means the '
    + 'course was built from file A alone and the gate opened on half the material');
});

test('flag off short-circuits without retrying', async () => {
  const deps = stubDeps();
  deps.decomposeSplitEnabled = false;
  const res = await runProjectDecomposeWithRetry({
    projectId: 'p1', userId: 'u1', deps, logger: quietLogger, sleep: async () => {},
  });
  assert.equal(res.reason, 'flag_off');
});
