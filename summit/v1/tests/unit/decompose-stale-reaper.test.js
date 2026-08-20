// =====================================================================
// decompose-stale-reaper.test.js — #274, the hung-'running' watchdog
// =====================================================================
// WHAT SCOTT ASKED FOR (#274, 2026-08-12): "a run stuck in decompose_status=running
// never times out, recovers, or surfaces. Nothing flips a hung 'running' to failed
// for retry." His V8 observation was a run that sat ~15 minutes.
//
// Most of that was already answered by deriveDecomposeState, which has treated a
// stale 'running' as process loss since #263 and hands back a retry button. What
// was missing is the WRITE: the verdict was re-derived on every read and never
// recorded, so the row held 'running' forever and the table looked like a system
// with no watchdog at all.
//
// So these tests are about the WRITE, and about the two ways writing it could do
// harm: stamping `failed` over a carve that just finished, and changing what the
// learner sees. Both failures would be silent — the first destroys a completed
// carve with no error, the second alters a learner-facing state with no test
// between it and production.

const test = require('node:test');
const assert = require('node:assert');
const {
  reapStaleRunning,
  deriveDecomposeState,
  STALE_RUNNING_MS,
} = require('../../lib/decompose-runner');

const QUIET = { log() {}, error() {} };
const NOW = new Date('2026-08-20T12:00:00Z').getTime();

// A deps.db that records the calls instead of making them.
function spyDb() {
  const calls = [];
  return {
    calls,
    db: {
      setProjectDecomposeStatus: async (projectId, payload) => {
        calls.push({ projectId, payload });
        return { updated: true };
      },
    },
  };
}

function runningRow(ageMs, attempts = 1) {
  return {
    status: 'running',
    reason: null,
    attempts,
    updatedAt: new Date(NOW - ageMs).toISOString(),
  };
}

const HAS_SOURCE = { hasSource: true, hasMasterGameplan: false };

// Runs the real read path: derive, then reap on what derive concluded. Using the
// real deriveDecomposeState rather than a hand-made `derived` is the point — the
// reaper's trigger condition is a claim ABOUT derive's output, so a fake would let
// the two drift apart while every test still passed.
async function readPath(row, deps, logger = QUIET) {
  const derived = deriveDecomposeState(row, HAS_SOURCE, NOW);
  reapStaleRunning({ projectId: 'proj-1', row, derived, deps, logger });
  await new Promise((r) => setImmediate(r)); // let the fire-and-forget settle
  return derived;
}

// ---------------------------------------------------------------------
// The write itself
// ---------------------------------------------------------------------

// CE: fails if the reaper is removed, or if it stops firing on the state derive
// actually produces. This is the whole of #274 — without it the row reads
// 'running' forever to anyone querying the table.
test('a stale running row is flipped to failed/process_lost in the DB', async () => {
  const spy = spyDb();
  await readPath(runningRow(STALE_RUNNING_MS + 1000), spy);

  assert.strictEqual(spy.calls.length, 1);
  assert.strictEqual(spy.calls[0].projectId, 'proj-1');
  assert.strictEqual(spy.calls[0].payload.status, 'failed');
  assert.strictEqual(spy.calls[0].payload.reason, 'process_lost');
});

// CE: fails if the conditional guard is dropped from the write. This is the one
// that destroys real work: a long carve can legitimately finish between the read
// and this write, and an unguarded UPDATE would stamp `failed` over a `ready`
// project and throw the completed carve away. No error, no symptom until the
// learner finds their design gone.
test('the write is CONDITIONAL on the row still being running', async () => {
  const spy = spyDb();
  await readPath(runningRow(STALE_RUNNING_MS + 1000), spy);

  assert.strictEqual(spy.calls[0].payload.onlyIfStatus, 'running');
});

// CE: fails if the reap increments the attempt counter. The attempt was already
// counted at run start — that is why the counter increments on 'running' and not
// on the outcome. Counting it again charges one dead run twice and walks a project
// into the lifetime ceiling early, which presents as a learner losing their retry
// button for no reason they can see.
test('the reap does NOT spend another attempt', async () => {
  const spy = spyDb();
  await readPath(runningRow(STALE_RUNNING_MS + 1000, 4), spy);

  assert.notStrictEqual(spy.calls[0].payload.incrementAttempt, true);
  assert.strictEqual(spy.calls[0].payload.resetAttempts, undefined);
});

// ---------------------------------------------------------------------
// When it must NOT fire
// ---------------------------------------------------------------------

// CE: fails if the staleness threshold is dropped or inverted. A healthy carve is
// a sequence of forced 32k Opus calls that can legitimately run minutes without a
// write; reaping one alive would let a learner start a second full carve on top of
// a run that was going to succeed.
test('a FRESH running row is left alone', async () => {
  const spy = spyDb();
  const derived = await readPath(runningRow(60 * 1000), spy);

  assert.strictEqual(derived.state, 'running');
  assert.strictEqual(spy.calls.length, 0);
});

// CE: fails if the trigger is broadened to "any failed_retryable". Those come from
// a real reported outcome that the run already wrote; re-writing them would churn
// the row on every read and overwrite a specific reason with a vaguer one.
test('a genuinely-failed row is not re-written', async () => {
  const spy = spyDb();
  await readPath({ status: 'failed', reason: 'model_failed', attempts: 1, updatedAt: null }, spy);

  assert.strictEqual(spy.calls.length, 0);
});

// CE: fails if the reaper keys off the derived state alone rather than also on the
// STORED status. Once the flip has happened the row says 'failed', derive still
// says process_lost, and a state-only trigger would re-write the same row on every
// single read of the project forever.
test('an already-reaped row is not written again', async () => {
  const spy = spyDb();
  await readPath({
    status: 'failed', reason: 'process_lost', attempts: 1,
    updatedAt: new Date(NOW - STALE_RUNNING_MS - 1000).toISOString(),
  }, spy);

  assert.strictEqual(spy.calls.length, 0);
});

// CE: fails if the reaper runs before the out-of-scope checks. A designed project
// or a source-less one derives 'ready' regardless of its status row, and reaping
// there would write a failure onto a project that has nothing wrong with it.
test('an out-of-scope project is never reaped, however stale its row looks', async () => {
  for (const scope of [
    { hasSource: true, hasMasterGameplan: true },   // designed pre-#256
    { hasSource: false, hasMasterGameplan: false }, // source-less, a legitimate shape
  ]) {
    const spy = spyDb();
    const row = runningRow(STALE_RUNNING_MS + 1000);
    const derived = deriveDecomposeState(row, scope, NOW);
    reapStaleRunning({ projectId: 'proj-1', row, derived, deps: spy.db && spy, logger: QUIET });
    await new Promise((r) => setImmediate(r));

    assert.strictEqual(derived.state, 'ready');
    assert.strictEqual(spy.calls.length, 0);
  }
});

// ---------------------------------------------------------------------
// The equivalence that makes the flip safe at all
// ---------------------------------------------------------------------

// CE: fails if anyone moves 'process_lost' out of TRANSIENT_REASONS. The reap is
// only safe because the row it writes derives to the SAME learner-facing state the
// stale-'running' branch derived — so the learner sees no change, just a row that
// stopped lying. Move the reason to actionable or internal and the flip silently
// takes the retry button away from every process-lost project, which is precisely
// the lockout #263's bucket work exists to prevent.
test('flipping the row does not change what the learner sees', () => {
  for (const attempts of [1, 4, 9, 12]) {
    const before = deriveDecomposeState(runningRow(STALE_RUNNING_MS + 1000, attempts), HAS_SOURCE, NOW);
    const after = deriveDecomposeState(
      { status: 'failed', reason: 'process_lost', attempts, updatedAt: null }, HAS_SOURCE, NOW,
    );

    assert.strictEqual(after.state, before.state, `state changed at attempts=${attempts}`);
    assert.strictEqual(after.canRetry, before.canRetry, `canRetry changed at attempts=${attempts}`);
    assert.strictEqual(after.reason, before.reason, `reason changed at attempts=${attempts}`);
  }
});

// ---------------------------------------------------------------------
// It must never be able to break the read it rides on
// ---------------------------------------------------------------------

// CE: fails if the reap is awaited or allowed to reject into the caller. It hangs
// off a request that has already computed its answer; a DB blip here must cost
// nothing. Note the assertion is that the READ still returns — a rejected
// fire-and-forget promise that nobody catches would take the process down.
test('a DB failure in the reap cannot break the read', async () => {
  const exploding = { db: { setProjectDecomposeStatus: async () => { throw new Error('db down'); } } };
  const row = runningRow(STALE_RUNNING_MS + 1000);

  const derived = deriveDecomposeState(row, HAS_SOURCE, NOW);
  assert.doesNotThrow(() => reapStaleRunning({ projectId: 'p', row, derived, deps: exploding, logger: QUIET }));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(derived.state, 'failed_retryable');
  assert.strictEqual(derived.canRetry, true);
});

// CE: fails if the reaper assumes deps.db exists. Several call paths build deps
// ad hoc and the older test doubles do not carry this method.
test('a missing or partial deps.db is tolerated', async () => {
  const row = runningRow(STALE_RUNNING_MS + 1000);
  const derived = deriveDecomposeState(row, HAS_SOURCE, NOW);

  for (const deps of [undefined, null, {}, { db: null }, { db: {} }]) {
    assert.doesNotThrow(() => reapStaleRunning({ projectId: 'p', row, derived, deps, logger: QUIET }));
  }
});

// CE: fails if the reaper trusts `row` to be well-formed. The project read path
// builds it from columns that can all be null on a project that never carved.
test('a null or empty row is tolerated', () => {
  for (const row of [null, undefined, {}, { status: null }]) {
    assert.doesNotThrow(() => reapStaleRunning({
      projectId: 'p', row, derived: { reason: 'process_lost' }, deps: spyDb(), logger: QUIET,
    }));
  }
});

// =====================================================================
// The db seam — setProjectDecomposeStatus's conditional write (#274)
// =====================================================================
// The reaper tests above prove it ASKS for a guarded write. These prove the guard
// is actually applied to the query, which is a different claim and the one that
// protects real work: an unguarded UPDATE would stamp `failed` over a carve that
// completed in the race window, silently destroying it.

const db = require('../../db.js');

// Thenable builder mirroring supabase-js, recording every .eq() the update chains.
function makeUpdateClient(error = null) {
  const captured = { fields: null, eqs: [] };
  const builder = {
    update(fields) { captured.fields = fields; return builder; },
    select() { return builder; },
    eq(col, val) { captured.eqs.push({ col, val }); return builder; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); },
    then(resolve) { resolve({ error }); },
  };
  return { client: { from() { return builder; } }, captured };
}

test.afterEach(() => db.__setMockClient(null));

// CE: fails if onlyIfStatus is accepted but never chained onto the query — an
// option that silently does nothing is worse than no option, because the reaper's
// own test would still pass while the guard it depends on is absent.
test('db: onlyIfStatus adds a decompose_status condition to the UPDATE', async () => {
  const { client, captured } = makeUpdateClient();
  db.__setMockClient(client);

  await db.setProjectDecomposeStatus('proj-1', {
    status: 'failed', reason: 'process_lost', onlyIfStatus: 'running',
  });

  assert.deepStrictEqual(captured.eqs, [
    { col: 'id', val: 'proj-1' },
    { col: 'decompose_status', val: 'running' },
  ]);
  assert.strictEqual(captured.fields.decompose_status, 'failed');
  assert.strictEqual(captured.fields.decompose_reason, 'process_lost');
});

// CE: fails if the guard leaks onto every caller. Every other writer of this
// column — the run's own start/outcome writes, the retry endpoint, the #273 reset
// — must stay unconditional, or a status write would start silently no-op'ing
// depending on what the row happened to hold.
test('db: without onlyIfStatus the update is unconditional, as every other caller expects', async () => {
  const { client, captured } = makeUpdateClient();
  db.__setMockClient(client);

  await db.setProjectDecomposeStatus('proj-1', { status: 'running' });

  assert.deepStrictEqual(captured.eqs, [{ col: 'id', val: 'proj-1' }]);
});
