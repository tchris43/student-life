// @covers L3 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the LEARNER-RETRY SPEND CEILING on the decompose gate —
// shared-todo #273 residue (Taylor ruled 2026-08-17).
//
// WHAT THIS BOUNDS, AND WHAT IT DOESN'T. The server's own auto-retry has been capped at
// MAX_AUTO_ATTEMPTS = 3 with 30s/60s backoff since #263 — that half of #273 was already
// built when Scott filed it. What had no ceiling of ANY kind was the learner pressing the
// retry button: every press starts a fresh 3-attempt run of forced 32k Opus calls, so the
// 6-12 attempts Scott measured are 2-4 presses, not a runaway auto-retry. The code named
// the gap out loud at server.js:6873 — "There is still NO ceiling on total spend across
// repeated presses over time; that is an open fork on the spec." This closes it.
//
// THE SHAPE (Taylor ruled 2026-08-17): a LIFETIME cap of 9 attempts per project, which is
// three learner presses' worth — enough for a real rate-limit blip to clear, not enough to
// bleed money — and the counter RESETS when new source material is uploaded.
//
// WHY THE RESET IS LOAD-BEARING AND NOT A NICETY. decompose_attempts only ever increments;
// nothing anywhere resets it (db.js:2270). So without this, a cap is a LIFETIME cap on a
// counter that never clears, and one bad PDF permanently bricks the project — the learner
// swaps in clean material and is still locked out, with no path back that does not involve
// Taylor in the database. New material is a new problem and earns a fresh budget.
//
// WHAT IS DELIBERATELY NOT CAPPED: 'not_started'. That state means no run has been recorded
// at all (the debounce timer never fired, or a deploy unref'd it away), and it is the one
// path whose canRetry is what stops a learner being dead-ended by a lost timer. Capping it
// would turn a missing timer into a permanent lockout — the exact failure the ceiling is
// meant to prevent, arriving from the other direction.
//
// Run: node --test tests/unit/decompose-retry-ceiling.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  deriveDecomposeState,
  scheduleProjectDecompose,
  MAX_TOTAL_ATTEMPTS,
} = require('../../lib/decompose-runner.js');

const WITH_SOURCE = { hasSource: true, hasMasterGameplan: false };
const NOW = Date.parse('2026-08-17T12:00:00Z');
const quietLogger = { log() {}, error() {} };

// ---------------------------------------------------------------------------
// The ceiling itself
// ---------------------------------------------------------------------------

// CE: fails if the cap is removed, or set above 9. Nine is three presses' worth of the
// 3-attempt auto-retry — the number Taylor ruled.
test('the lifetime attempt ceiling is 9', () => {
  assert.equal(MAX_TOTAL_ATTEMPTS, 9);
});

// CE: fails if the cap is applied at or below the auto-retry's own budget. A single
// scheduled run legitimately spends 3, so a learner who has had one bad run and pressed
// twice must still be under the ceiling — capping here would take the button away from
// someone the retry is designed to serve.
test('a transient failure below the ceiling stays retryable', () => {
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'model_failed', attempts: MAX_TOTAL_ATTEMPTS - 1, updatedAt: null },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'failed_retryable');
  assert.equal(s.canRetry, true);
});

// CE: fails if the ceiling is never enforced — which is the state of the code today, and
// is what let Scott's session reach 12 attempts.
test('a transient failure AT the ceiling is no longer retryable', () => {
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'model_failed', attempts: MAX_TOTAL_ATTEMPTS, updatedAt: null },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'failed_exhausted');
  assert.equal(s.canRetry, false, 'the retry button must be gone — every press is a forced 32k call');
});

// CE: fails if the comparison is `===` rather than `>=`. The counter is incremented by a
// non-atomic read-modify-write (db.js:2265-2269) and two entry points disagree on whether
// they increment at all, so it can jump past the exact boundary value. An equality check
// would let a project sail straight through the ceiling it overshot.
test('the ceiling holds when the counter overshoots', () => {
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'model_failed', attempts: MAX_TOTAL_ATTEMPTS + 7, updatedAt: null },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'failed_exhausted');
  assert.equal(s.canRetry, false);
});

// CE: fails if the ceiling is applied only to the 'failed' branch. Process loss reaches
// canRetry through a DIFFERENT branch (a stale 'running' row), and each retry from there
// costs exactly as much as one from a failure.
test('a stale running row at the ceiling is no longer retryable', () => {
  const s = deriveDecomposeState(
    {
      status: 'running',
      reason: null,
      attempts: MAX_TOTAL_ATTEMPTS,
      updatedAt: new Date(NOW - (60 * 60 * 1000)).toISOString(),
    },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'failed_exhausted');
  assert.equal(s.canRetry, false);
});

// CE: fails if the ceiling is checked before the freshness check. A HEALTHY carve that has
// legitimately spent its attempts must still read as running — reporting a live run as
// exhausted would show a retry-less dead end while the work is actually in progress.
test('a HEALTHY running row at the ceiling still reads running', () => {
  const s = deriveDecomposeState(
    {
      status: 'running',
      reason: null,
      attempts: MAX_TOTAL_ATTEMPTS,
      updatedAt: new Date(NOW - 1000).toISOString(),
    },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'running');
});

// ---------------------------------------------------------------------------
// What the ceiling must NOT touch
// ---------------------------------------------------------------------------

// CE: fails if the ceiling is applied to the actionable/internal buckets. Those already
// have canRetry false for a better reason (retrying provably cannot fix them), and
// relabelling them as 'exhausted' would tell the learner they ran out of tries when the
// real message is that their material needs changing.
test('actionable and internal failures keep their own states at the ceiling', () => {
  // 'truncated' is the sole actionable reason today (decompose-runner.js:107-109) — the
  // material blew the output cap, which is genuinely about its size.
  const actionable = deriveDecomposeState(
    { status: 'failed', reason: 'truncated', attempts: MAX_TOTAL_ATTEMPTS, updatedAt: null },
    WITH_SOURCE, NOW,
  );
  assert.equal(actionable.state, 'failed_actionable');

  const internal = deriveDecomposeState(
    { status: 'failed', reason: 'something_unmapped', attempts: MAX_TOTAL_ATTEMPTS, updatedAt: null },
    WITH_SOURCE, NOW,
  );
  assert.equal(internal.state, 'failed_internal');
});

// CE: fails if the ceiling is applied to 'not_started'. See the header — a lost debounce
// timer leaves no row-level trace, and canRetry there is the ONLY thing that saves the
// learner from a project that never starts. A cap here converts a missing timer into a
// permanent lockout.
test('not_started is never capped', () => {
  const s = deriveDecomposeState(
    { status: null, reason: null, attempts: MAX_TOTAL_ATTEMPTS + 3, updatedAt: null },
    WITH_SOURCE, NOW,
  );
  assert.equal(s.state, 'not_started');
  assert.equal(s.canRetry, true);
});

// CE: fails if the ceiling is checked before the out-of-scope guards. A designed project
// falls straight through regardless of its counter — gating one would lock out every
// learner whose course is already live.
test('a designed project is unaffected by the ceiling', () => {
  const s = deriveDecomposeState(
    { status: 'failed', reason: 'model_failed', attempts: MAX_TOTAL_ATTEMPTS + 1, updatedAt: null },
    { hasSource: true, hasMasterGameplan: true },
    NOW,
  );
  assert.equal(s.state, 'ready');
});

// ---------------------------------------------------------------------------
// The reset — new source material earns a fresh budget
// ---------------------------------------------------------------------------

function resetProbeDeps(opts = {}) {
  const statusWrites = [];
  const state = {
    // NOT `||` — the empty-source case is a real input here, and a falsy default would
    // silently substitute text for it and test nothing.
    sourceText: opts.sourceText === undefined ? 'source text' : opts.sourceText,
    budgetHash: opts.budgetHash || null,
  };
  return {
    statusWrites,
    state,
    deps: {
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
        getProject: async () => ({
          masterGameplan: null,
          decomposeBudgetSourceHash: state.budgetHash,
        }),
        getProjectDecomposedSource: async () => null,
        getProjectDecomposition: async () => null,
        listProjectMemories: async () => [],
        getProjectSourceText: async () => state.sourceText,
        clearProjectDecomposeOutput: async () => {},
        setProjectDecomposeOutput: async () => ({ updated: true }),
        setProjectDecomposeStatus: async (projectId, opts) => {
          statusWrites.push(opts);
          // Mirror the real column write so a second schedule sees the stored hash.
          if (opts && opts.resetAttempts && opts.budgetSourceHash) {
            state.budgetHash = opts.budgetSourceHash;
          }
          return { updated: true };
        },
      },
    },
  };
}

// CE: fails if the reset is dropped, or attached to the run instead of the source change.
// Without it the cap is permanent and a learner who swaps in clean material after a bad
// PDF is still locked out — a lockout only a database edit can lift.
test('a source upload resets the attempt counter before re-carving', async () => {
  const { deps, statusWrites } = resetProbeDeps();
  scheduleProjectDecompose({
    projectId: 'p-reset', userId: 'u1', deps, logger: quietLogger, delayMs: 0,
  });
  await new Promise((r) => setTimeout(r, 120));

  const reset = statusWrites.findIndex((w) => w && w.resetAttempts);
  assert.ok(reset >= 0, `no reset was written: ${JSON.stringify(statusWrites)}`);

  // Order matters: the reset must land BEFORE the run's own increment, or the run's first
  // attempt is wiped and the project silently gets a 10th attempt on every upload.
  const firstIncrement = statusWrites.findIndex((w) => w && w.incrementAttempt);
  assert.ok(
    firstIncrement === -1 || reset < firstIncrement,
    'the reset must precede the run\'s attempt increment',
  );

  // The reset must RECORD what it reset for, or the next upload cannot tell same-file
  // from new-file and the ceiling degrades to "9 per upload press".
  assert.ok(statusWrites[reset].budgetSourceHash, 'the reset must carry the source hash');
});

// CE: fails if the reset is keyed on an upload EVENT rather than on the material. This is
// the loophole the first cut shipped with — and the exhausted banner points right at it
// ("uploading a different or smaller file gives it a fresh start"), so a learner following
// our own copy would have reset the ceiling indefinitely with the same file.
test('re-uploading the SAME material does not reset the budget again', async () => {
  const { deps, statusWrites, state } = resetProbeDeps();
  scheduleProjectDecompose({
    projectId: 'p-same', userId: 'u1', deps, logger: quietLogger, delayMs: 0,
  });
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(state.budgetHash, 'the first upload should have recorded a hash');

  const resetsAfterFirst = statusWrites.filter((w) => w && w.resetAttempts).length;
  assert.equal(resetsAfterFirst, 1);

  // Same bytes, second upload.
  scheduleProjectDecompose({
    projectId: 'p-same', userId: 'u1', deps, logger: quietLogger, delayMs: 0,
  });
  await new Promise((r) => setTimeout(r, 120));

  const totalResets = statusWrites.filter((w) => w && w.resetAttempts).length;
  assert.equal(totalResets, 1, 'the same material must not buy a second budget');
});

// CE: fails if the comparison is dropped or inverted — genuinely new material must still
// clear the ceiling, which is the whole point of Taylor's "new material is a new problem"
// ruling. Without this the cap becomes a permanent lockout on one bad file.
test('uploading DIFFERENT material resets the budget again', async () => {
  const { deps, statusWrites, state } = resetProbeDeps();
  scheduleProjectDecompose({
    projectId: 'p-diff', userId: 'u1', deps, logger: quietLogger, delayMs: 0,
  });
  await new Promise((r) => setTimeout(r, 120));

  state.sourceText = 'a completely different document';
  scheduleProjectDecompose({
    projectId: 'p-diff', userId: 'u1', deps, logger: quietLogger, delayMs: 0,
  });
  await new Promise((r) => setTimeout(r, 120));

  const totalResets = statusWrites.filter((w) => w && w.resetAttempts).length;
  assert.equal(totalResets, 2, 'new material must earn a fresh budget');
});

// CE: fails if an empty source is allowed to grant a reset. getProjectSourceText returns
// '' on a READ ERROR as well as on genuine emptiness (db.js:2042-2045), so hashing it
// would let a transient database blip hand out a free budget — a money boundary moved by
// an error nobody sees.
test('an unreadable or empty source grants no reset', async () => {
  const { deps, statusWrites } = resetProbeDeps({ sourceText: '' });
  scheduleProjectDecompose({
    projectId: 'p-empty', userId: 'u1', deps, logger: quietLogger, delayMs: 0,
  });
  await new Promise((r) => setTimeout(r, 120));

  const resets = statusWrites.filter((w) => w && w.resetAttempts).length;
  assert.equal(resets, 0);
});
