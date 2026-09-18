// @covers S1 (seeded from risk_register.md — claim not yet confirmed by a human)
// THE PROPERTY (oracles T-4 · risk register S1): a session that finished is scored
// even if the learner never returns.
//
// This file replaces the T-4 placeholder that sat skipped in oracle-gaps.test.js
// from 2026-09-?? to 2026-09-15, and it moved here per that file's own rule — a
// closed gap's test lives beside the code it guards.
//
// WHAT WAS BROKEN: the stranded-scoring recovery fires only from a GET /result
// poll, so it depends on the learner coming back. A learner who finished a scan and
// closed the tab was never scored, and nothing anywhere reported it.
//
// DELIBERATELY BEHAVIORAL, not a grep for the boot hook's existence. The precedent
// is generation-failures.test.js, which stayed green for weeks while the instrument
// it guarded was dead, because it asserted a CALL existed and the call was never the
// problem. Every case below drives the real sweepStrandedScorings with fake deps and
// asserts on what it DID.
//
// COUNTER-EXAMPLES, all five injected and run red on 2026-09-15, then restored:
//   delete the `_claimRecoverySlot` gate        → cases 8 and 9 red
//   `minutesStuck >= minMinutes` becomes `> 0`  → case 3 red
//   drop the pre-fire `getResult` phase check   → case 5 red
//   claim the slot BEFORE the re-read           → case 6 red
//   drop the oldest-first sort                  → case 7 red
//   drop the `noLeaseStamp ||` on-sight clause  → case 4 red
//
// Run: node --test tests/unit/probe-stranded-scoring-sweep.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const probeV2 = require('../../lib/probe-v2.js');
const {
  sweepStrandedScorings,
  STRANDED_SCORING_SWEEP_MS,
  SWEEP_MAX_PER_RUN,
  MAX_RECOVERY_ATTEMPTS,
  STALE_SCORING_MS,
  _resetRecoveryLedger,
} = probeV2;

const PHASE_SCORING = 'probe_v2_scoring';
const PHASE_REPORT = 'probe_v2_report';
const SWEEP_MINUTES = STRANDED_SCORING_SWEEP_MS / 60000;

// A world of sessions keyed by id. `stranded` is what the ops read would return;
// `rows` is what getProbeResult would return. fired[] records every re-score.
function makeWorld(sessions, opts = {}) {
  const fired = [];
  const world = {
    fired,
    deps: {
      listStranded: async () => (opts.strandedError
        ? { error: true }
        : { thresholdMinutes: 10, count: sessions.length, rows: sessions.map((s) => ({ sessionId: s.sessionId, minutesStuck: s.minutesStuck, noLeaseStamp: !!s.noLeaseStamp })) }),
      getResult: async (sessionId) => {
        const s = sessions.find((x) => x.sessionId === sessionId);
        if (!s) return null;
        if (s.readThrows) throw new Error('read exploded');
        return { userId: s.userId, phase: s.phase };
      },
      retriggerScoring: async (sessionId, userId) => {
        fired.push({ sessionId, userId });
        const s = sessions.find((x) => x.sessionId === sessionId);
        if (s && s.scorerThrows) throw new Error('scorer exploded');
        if (s) s.phase = PHASE_REPORT;
      },
    },
  };
  return world;
}

const strandedSession = (i, over = {}) => ({
  sessionId: `sess-${i}`,
  userId: `user-${i}`,
  phase: PHASE_SCORING,
  minutesStuck: SWEEP_MINUTES + 5,
  ...over,
});

test.beforeEach(() => _resetRecoveryLedger());

// ---------------------------------------------------------------------------
// THE PROPERTY ITSELF. Nobody polls; the session still gets scored.
// ---------------------------------------------------------------------------
test('a learner who finished and closed the tab is scored anyway', async () => {
  const w = makeWorld([strandedSession(1)]);
  const out = await sweepStrandedScorings(w.deps);

  assert.equal(out.fired, 1, 'the abandoned session was re-fired');
  assert.deepEqual(w.fired, [{ sessionId: 'sess-1', userId: 'user-1' }]);
});

test('scoring is re-fired under the OWNER of the session, never a blank user', async () => {
  // atomic_begin_scoring re-checks ownership in its WHERE clause, so a sweep that
  // passed the wrong user id would silently no-op rather than fail loudly. The id
  // must come off the session row the sweep just read.
  const w = makeWorld([strandedSession(7, { userId: 'the-real-owner' })]);
  await sweepStrandedScorings(w.deps);
  assert.equal(w.fired[0].userId, 'the-real-owner');
});

// ---------------------------------------------------------------------------
// THE OTHER DIRECTION: what the sweep must NOT touch.
// ---------------------------------------------------------------------------
test('a learner still mid-thought with the tab backgrounded is left alone', async () => {
  // The whole reason the threshold is a ruling and not a default. Anything under
  // the bar is somebody who may still be working.
  const w = makeWorld([
    strandedSession(1, { minutesStuck: SWEEP_MINUTES - 1 }),
    strandedSession(2, { minutesStuck: 1 }),
  ]);
  const out = await sweepStrandedScorings(w.deps);

  assert.equal(out.candidates, 0);
  assert.equal(w.fired.length, 0, 'nothing under the threshold was touched');
});

test('a learner whose Scorer already failed is re-scored on sight, at any age', async () => {
  // Taylor's ruling 2026-09-15. No lease stamp = all three Scorer attempts burned =
  // the learner is looking at "results taking longer than expected" right now. They
  // are not mid-thought, so the 15 minutes does not apply to them — and this matches
  // what the /result poll already does for the same rows.
  const w = makeWorld([strandedSession(1, { minutesStuck: 2, noLeaseStamp: true })]);
  const out = await sweepStrandedScorings(w.deps);

  assert.equal(out.fired, 1, 'swept despite being far under the 15-minute bar');
});

test('on-sight does not become a loop — the spend ceiling still binds', async () => {
  // The floor under the ruling. Without the shared ledger, "sweep a null stamp on
  // sight" plus "a failed Scorer nulls the stamp" is a closed circuit.
  const session = strandedSession(1, { minutesStuck: 2, noLeaseStamp: true, scorerThrows: true });
  const deps = makeWorld([session]).deps;

  let now = Date.now();
  let totalFires = 0;
  for (let pass = 0; pass < 6; pass += 1) {
    session.phase = PHASE_SCORING;
    totalFires += (await sweepStrandedScorings({ ...deps, now: () => now })).fired;
    now += STALE_SCORING_MS + 1000;
  }

  assert.equal(totalFires, MAX_RECOVERY_ATTEMPTS);
});

test('the threshold is exactly the ruled 15 minutes, and the bar is inclusive', async () => {
  // Pins the RULING (Taylor 2026-09-15), not an implementation detail: a later
  // edit that quietly retunes this number has to come back through a ruling.
  assert.equal(SWEEP_MINUTES, 15);

  const w = makeWorld([strandedSession(1, { minutesStuck: SWEEP_MINUTES })]);
  const out = await sweepStrandedScorings(w.deps);
  assert.equal(out.fired, 1, 'a session exactly at the bar is swept');
});

test('a learner who reopened their tab first is not double-fired', async () => {
  // The ops list is point-in-time. Between that read and the fire, the learner's
  // own poll can revive the claim and move the phase — spending a recovery slot
  // on it would take budget the live path may still need.
  const w = makeWorld([strandedSession(1, { phase: PHASE_REPORT })]);
  const out = await sweepStrandedScorings(w.deps);

  assert.equal(w.fired.length, 0);
  assert.equal(out.skipped, 1);
});

test('skipping a reopened tab does not spend that learner recovery budget', async () => {
  // The whole point of re-reading before firing. If the slot were claimed first,
  // the learner whose own poll just revived the claim would silently lose one of
  // their two attempts to a call the sweep never made.
  const w = makeWorld([strandedSession(1, { phase: PHASE_REPORT })]);
  await sweepStrandedScorings(w.deps);

  assert.equal(probeV2._claimRecoverySlot('sess-1', Date.now()), true,
    'the full budget survived the skip');
});

test('the longest-stranded learner is served first, not the newest', async () => {
  // The ops read returns created_at DESC, which puts a 3-month-old abandoned scan
  // behind every fresh strand and under the per-run cap.
  const w = makeWorld([
    strandedSession(1, { minutesStuck: SWEEP_MINUTES + 1 }),
    strandedSession(2, { minutesStuck: 60 * 24 * 81 }),
    strandedSession(3, { minutesStuck: SWEEP_MINUTES + 2 }),
  ]);
  await sweepStrandedScorings(w.deps);

  assert.equal(w.fired[0].sessionId, 'sess-2');
});

// ---------------------------------------------------------------------------
// THE SPEND CEILING. The reason the first version of this fix was a faucet.
// ---------------------------------------------------------------------------
test('the sweep honors the existing per-session recovery ceiling, and does not get its own', async () => {
  // A deterministically-failing Scorer leaves the session looking dead again on
  // every pass. Without a shared ceiling the sweep re-fires it forever.
  const session = strandedSession(1, { scorerThrows: true });
  const deps = makeWorld([session]).deps;

  let now = Date.now();
  const clocked = { ...deps, now: () => now };

  let totalFires = 0;
  for (let pass = 0; pass < 6; pass += 1) {
    session.phase = PHASE_SCORING;             // the failure put it right back
    const out = await sweepStrandedScorings(clocked);
    totalFires += out.fired;
    now += STALE_SCORING_MS + 1000;            // past the minimum spacing every time
  }

  assert.equal(totalFires, MAX_RECOVERY_ATTEMPTS,
    'six sweeps over a deterministically-failing session spent exactly the ceiling');
});

test('the sweep shares the ledger with the /result recovery rather than doubling it', async () => {
  // Burn the budget through the POLL path's own gate, then sweep. If the sweep
  // had a private ledger this would fire anyway and the real ceiling would be 2x.
  assert.equal(probeV2._claimRecoverySlot('sess-1', 1000), true);
  assert.equal(probeV2._claimRecoverySlot('sess-1', 1000 + STALE_SCORING_MS + 1), true);

  const w = makeWorld([strandedSession(1)]);
  const out = await sweepStrandedScorings({ ...w.deps, now: () => 1000 + 2 * STALE_SCORING_MS + 2 });

  assert.equal(w.fired.length, 0, 'the poll path had already spent this session budget');
  assert.equal(out.skipped, 1);
});

test('one sweep run re-fires at most SWEEP_MAX_PER_RUN sessions', async () => {
  const many = Array.from({ length: SWEEP_MAX_PER_RUN + 4 }, (_, i) => strandedSession(i));
  const w = makeWorld(many);
  const out = await sweepStrandedScorings(w.deps);

  assert.equal(out.fired, SWEEP_MAX_PER_RUN);
  assert.equal(out.skipped, 4, 'the overflow is left for the next run, not dropped silently');
});

// ---------------------------------------------------------------------------
// FAIL-SOFT. This runs at boot; it must never be able to take the process down.
// ---------------------------------------------------------------------------
test('an unreadable ops list degrades the sweep to a no-op instead of throwing', async () => {
  const w = makeWorld([strandedSession(1)], { strandedError: true });
  const out = await sweepStrandedScorings(w.deps);

  assert.deepEqual(out, { candidates: 0, fired: 0, skipped: 0 });
});

test('one bad session does not stop the sweep reaching the next learner', async () => {
  const w = makeWorld([
    strandedSession(1, { readThrows: true }),
    strandedSession(2, { scorerThrows: true }),
    strandedSession(3),
  ]);
  const out = await sweepStrandedScorings(w.deps);

  assert.deepEqual(w.fired.map((f) => f.sessionId), ['sess-2', 'sess-3'],
    'a failed read and a failed re-score both left the third learner reachable');
  assert.equal(out.fired, 2);
});

test('a missing dep is a loud error, not a silently inert sweep', async () => {
  // The failure this guards is the one that hurts: a boot hook wired with a typo'd
  // dep name would otherwise run forever, log success, and score nobody.
  await assert.rejects(() => sweepStrandedScorings({ listStranded: async () => ({ rows: [] }) }),
    /requires listStranded, getResult and retriggerScoring/);
});
