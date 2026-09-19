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

// ---------------------------------------------------------------------------
// THE CEILING THAT SURVIVES A RESTART (migration 105, 2026-09-18)
//
// WHAT THE IN-PROCESS CEILING ABOVE CANNOT BOUND. Every ceiling test above resets
// its budget the moment the process does, because `_claimRecoverySlot` counts in a
// Map. That was harmless while the only re-fire trigger was the learner's /result
// poll — a poll only happens while a process is already up. The BOOT SWEEP broke
// that: it runs at boot, so a crash-looping service re-sweeps with a fresh budget
// every time, and a deterministically-failing Scorer costs three Sonnet calls a
// boot, forever.
//
// The fix is a per-session counter on the row, claimed atomically (migration 105),
// injected as `claimPersistentRecoverySlot`. DARK by default: without the flag the
// dep is absent and every assertion above still describes the shipped behaviour.
//
// COUNTER-EXAMPLES, injected and run red 2026-09-18, then restored:
//   delete the `if (!persistentOk)` skip in lib/probe-v2.js
//       -> 'survives a restart', 'a refused persisted slot' and 'per session, not
//          shared across the class' all red (3 fail)
//   make the dep AUTHORITATIVE (skip `_claimRecoverySlot` when it is present)
//       -> 'second ceiling, not a replacement' red
//   default the dep to a refusing stub, so the sweep INVENTS a ceiling instead of
//   taking one (this is what "dark" failing to mean "absent" looks like in code)
//       -> 'flag off means the dep is absent' red, and 9 pre-105 cases with it
//   change the fail-open catch to `persistentOk = false`
//       -> 'a ceiling that explodes never costs a learner their score' red
//
// HONEST FLOOR on the last one: it proves the SWEEP treats an absent dep as no
// ceiling. It does not reach the server.js line that decides whether the dep is
// built at all — that gate is one `isFlagOn` call and is covered only by
// feature-flags' own tests plus the `[boot] ... ARMED` log line. A typo in the flag
// NAME would leave the ceiling dark with nothing here going red.
// ---------------------------------------------------------------------------

// A persisted ledger standing in for the sessions columns.
//
// HONEST LIMIT, stated because the shape invites the opposite reading: this is a JS
// re-implementation of atomic_claim_recovery_slot's WHERE clause, NOT the clause. It
// pins how the SWEEP behaves given a ceiling that answers yes or no, which is what
// every case below is actually about. The SQL itself has no coverage here — an
// off-by-one (`<` vs `<=`), a wrong make_interval divisor, or a missing grant passes
// all six of these green. That gap needs a Postgres-backed contract test on the
// function, and it is called out in the report rather than papered over.
function makePersistedLedger(clock) {
  const rows = new Map();   // sessionId -> { attempts, lastAt }
  return {
    rows,
    reset: async (sessionId) => { rows.delete(sessionId); },
    claim: async (sessionId) => {
      const now = clock();
      const prior = rows.get(sessionId) || { attempts: 0, lastAt: null };
      if (prior.attempts >= MAX_RECOVERY_ATTEMPTS) return false;
      if (prior.lastAt !== null && now - prior.lastAt < STALE_SCORING_MS) return false;
      rows.set(sessionId, { attempts: prior.attempts + 1, lastAt: now });
      return true;
    },
  };
}

// THE PROPERTY THIS WHOLE BLOCK EXISTS FOR.
test('the recovery ceiling survives a restart — a crash loop cannot re-buy the budget', async () => {
  const session = strandedSession(1, { scorerThrows: true });
  let now = Date.now();
  const ledger = makePersistedLedger(() => now);
  const base = makeWorld([session]).deps;
  const w = makeWorld([session]);

  let totalFires = 0;
  // Six BOOTS, not six sweeps: the in-memory ledger is wiped between each, exactly
  // as a restarting process wipes it. Pre-105 this scores 6 x MAX_RECOVERY_ATTEMPTS.
  for (let boot = 0; boot < 6; boot += 1) {
    _resetRecoveryLedger();
    session.phase = PHASE_SCORING;             // the failed Scorer put it right back
    const out = await sweepStrandedScorings({
      ...w.deps,
      claimPersistentRecoverySlot: ledger.claim,
      now: () => now,
    });
    totalFires += out.fired;
    now += STALE_SCORING_MS + 1000;            // past the spacing on every boot
  }

  assert.equal(totalFires, MAX_RECOVERY_ATTEMPTS,
    'six boots spent the ceiling ONCE — the counter is on the row, not in the process');
  assert.equal(ledger.rows.get('sess-1').attempts, MAX_RECOVERY_ATTEMPTS);
  assert.ok(base, 'harness sanity');
});

test('a refused persisted slot stops the re-fire and costs nothing', async () => {
  const w = makeWorld([strandedSession(1)]);
  const out = await sweepStrandedScorings({
    ...w.deps,
    claimPersistentRecoverySlot: async () => false,
  });

  assert.equal(w.fired.length, 0, 'no Scorer chain was bought');
  assert.equal(out.fired, 0);
  assert.equal(out.skipped, 1, 'and it is reported as skipped, not as fired');
});

// The direction that would quietly DOUBLE the ceiling rather than hold it.
test('the persisted slot is a SECOND ceiling, not a replacement for the in-process one', async () => {
  // Burn the in-process budget through the poll path, as a learner with an open tab
  // does, then sweep with a persisted ledger that is still completely untouched.
  probeV2._claimRecoverySlot('sess-1', 1000);
  probeV2._claimRecoverySlot('sess-1', 1000 + STALE_SCORING_MS + 1);

  const w = makeWorld([strandedSession(1)]);
  const ledger = makePersistedLedger(() => 1000 + 2 * STALE_SCORING_MS + 2);
  const out = await sweepStrandedScorings({
    ...w.deps,
    claimPersistentRecoverySlot: ledger.claim,
    now: () => 1000 + 2 * STALE_SCORING_MS + 2,
  });

  assert.equal(w.fired.length, 0, 'a fresh persisted budget must not overrule a spent in-process one');
  assert.equal(out.skipped, 1);
  assert.equal(ledger.rows.size, 0, 'and the persisted slot was never even consulted');
});

// DARK MEANS ABSENT. Not "present and returning true" — the dep does not exist.
test('flag off means the dep is absent and the sweep is its pre-105 self', async () => {
  const w = makeWorld([strandedSession(1)]);
  const out = await sweepStrandedScorings(w.deps);   // no claimPersistentRecoverySlot

  assert.equal(out.fired, 1, 'the learner is still rescued with the ceiling dark');
  assert.deepEqual(w.fired, [{ sessionId: 'sess-1', userId: 'user-1' }]);
});

// FAIL OPEN, deliberately. db.claimProbeRecoverySlot swallows its own errors, but
// the sweep must not depend on that — a ceiling check is a spend guard, and losing
// it costs pennies, while failing closed costs a learner the report they finished.
test('a ceiling that explodes never costs a learner their score', async () => {
  const w = makeWorld([strandedSession(1)]);
  const out = await sweepStrandedScorings({
    ...w.deps,
    claimPersistentRecoverySlot: async () => { throw new Error('105 not applied'); },
  });

  assert.equal(out.fired, 1, 'the sweep degraded to the in-process ceiling and scored them');
  assert.deepEqual(w.fired, [{ sessionId: 'sess-1', userId: 'user-1' }]);
});

// One student's exhausted durable budget cannot become a class-wide outage — the
// same property the in-process ledger already carries, re-asserted on the new one
// because it is a different data structure with a different key.
test('the persisted ceiling is per session, not shared across the class', async () => {
  let now = Date.now();
  const ledger = makePersistedLedger(() => now);
  await ledger.claim('sess-1');
  now += STALE_SCORING_MS + 1;
  await ledger.claim('sess-1');                 // sess-1 is now exhausted

  const w = makeWorld([strandedSession(1), strandedSession(2)]);
  const out = await sweepStrandedScorings({
    ...w.deps,
    claimPersistentRecoverySlot: ledger.claim,
    now: () => now,
  });

  assert.deepEqual(w.fired.map((f) => f.sessionId), ['sess-2'],
    'the exhausted session was skipped and the other learner was still rescued');
  assert.equal(out.fired, 1);
  assert.equal(out.skipped, 1);
});

// ---------------------------------------------------------------------------
// A RESCUE THAT WORKED HANDS ITS SLOT BACK (Taylor's ruling 2026-09-19)
//
// The persisted counter as first written only ever climbed, which quietly turned
// "the ceiling survives a restart" into "two sweep rescues per session, ever". A
// session that burned both slots on two unrelated transient failures was then
// permanently unrescuable, with nothing but a log line saying so. Taylor ruled that
// a successful score returns the slot, so the counter accumulates FAILED rescues.
//
// COUNTER-EXAMPLE, injected and run red 2026-09-19, then restored:
//   delete the `resetPersistentRecoverySlot` call in lib/probe-v2.js
//       -> 'a rescued session that strands again months later is rescued again' red,
//          asserting 2 !== 3: the third strand is refused and never scored.
//
// HONEST LIMIT, and it is a big one — read it before trusting the green.
// These cases re-strand the session BY HAND. Production cannot: a scored session is
// left in probe_v2_report, the sweep only admits probe_v2_scoring, and no path walks
// a row back (verified 2026-09-19 — the only probe_v2_active writers are a fresh
// insert and convertSessionToProbeV2, guarded on phase='intake'). So what these pin
// is the WIRING of the reset, not a behaviour any learner can currently reach, and
// the lifetime-cap exposure the ruling aimed at is NOT closed by it: the sessions
// that get locked out are the ones whose rescues fail, and those never reach the
// reset. Open fork for Taylor.
// ---------------------------------------------------------------------------

// THE PROPERTY. Rescue, score, strand again later, get rescued again.
test('a rescued session that strands again months later is rescued again', async () => {
  const session = strandedSession(1);
  let now = Date.now();
  const ledger = makePersistedLedger(() => now);
  const w = makeWorld([session]);
  // The real retriggerScoring is runScoringTrigger, which answers { scored: true }.
  const deps = {
    ...w.deps,
    retriggerScoring: async (sessionId, userId) => {
      w.fired.push({ sessionId, userId });
      session.phase = PHASE_REPORT;
      return { scored: true };
    },
    claimPersistentRecoverySlot: ledger.claim,
    resetPersistentRecoverySlot: ledger.reset,
  };

  // Three separate strands, each far apart, each one successfully rescued. Without
  // the reset the third is refused outright — the budget is MAX_RECOVERY_ATTEMPTS.
  for (let strand = 0; strand < 3; strand += 1) {
    _resetRecoveryLedger();                    // a restart between each, as in life
    session.phase = PHASE_SCORING;
    now += 30 * 24 * 60 * 60 * 1000;           // a month later
    await sweepStrandedScorings({ ...deps, now: () => now });
  }

  assert.equal(w.fired.length, 3, 'every strand was rescued — a working rescue is not a strike');
  assert.equal(ledger.rows.has('sess-1'), false, 'the successful rescue left the budget clean');
});

// THE OTHER DIRECTION, and the one that would turn the ceiling into a faucet.
// runScoringTrigger resolves happily with scored:false for no_payload, a thin
// session, already_scoring and results_delayed — the deterministic failures the
// ceiling exists to bound. None of them may hand the slot back.
test('a rescue that did NOT score keeps the slot spent', async () => {
  const session = strandedSession(1);
  let now = Date.now();
  const ledger = makePersistedLedger(() => now);
  const w = makeWorld([session]);
  const resets = [];

  for (const reason of ['no_payload', 'results_delayed', 'incomplete']) {
    _resetRecoveryLedger();
    session.phase = PHASE_SCORING;
    now += STALE_SCORING_MS + 1000;
    await sweepStrandedScorings({
      ...w.deps,
      retriggerScoring: async () => ({ scored: false, reason }),
      claimPersistentRecoverySlot: ledger.claim,
      resetPersistentRecoverySlot: async (id) => { resets.push(id); ledger.rows.delete(id); },
      now: () => now,
    });
  }

  assert.deepEqual(resets, [], 'a resolved-but-unscored trigger is NOT a success');
  assert.equal(ledger.rows.get('sess-1').attempts, MAX_RECOVERY_ATTEMPTS,
    'the budget was spent and stayed spent after the cap');
});

// A throwing re-score is a failure too — the slot stays spent, and the throw must
// not take the sweep down.
test('a re-score that throws never resets the slot', async () => {
  const w = makeWorld([strandedSession(1, { scorerThrows: true })]);
  const resets = [];
  const out = await sweepStrandedScorings({
    ...w.deps,
    claimPersistentRecoverySlot: async () => true,
    resetPersistentRecoverySlot: async (id) => { resets.push(id); },
  });

  assert.deepEqual(resets, [], 'the slot stays spent when the rescue exploded');
  assert.equal(out.fired, 1, 'and the attempt is still counted as made');
});

// The reset is part of the same dark surface. Off, the dep is absent and a scored
// rescue simply does not reach for it.
test('flag off means no reset dep either, and a scored rescue still works', async () => {
  const session = strandedSession(1);
  const w = makeWorld([session]);
  const out = await sweepStrandedScorings({
    ...w.deps,
    retriggerScoring: async (sessionId, userId) => {
      w.fired.push({ sessionId, userId });
      session.phase = PHASE_REPORT;
      return { scored: true };
    },
  });

  assert.equal(out.fired, 1);
  assert.deepEqual(w.fired, [{ sessionId: 'sess-1', userId: 'user-1' }]);
});

// A reset that explodes must not cost the learner anything — the score already
// landed by the time it runs.
test('a reset that throws does not undo a score that already landed', async () => {
  const session = strandedSession(1);
  const w = makeWorld([session]);
  const out = await sweepStrandedScorings({
    ...w.deps,
    retriggerScoring: async (sessionId, userId) => {
      w.fired.push({ sessionId, userId });
      session.phase = PHASE_REPORT;
      return { scored: true };
    },
    claimPersistentRecoverySlot: async () => true,
    resetPersistentRecoverySlot: async () => { throw new Error('105 not applied'); },
  });

  assert.equal(out.fired, 1, 'the sweep finished the run and reported the rescue');
  assert.equal(session.phase, PHASE_REPORT, 'the learner keeps their report');
});
