// @covers S7 (seeded from risk_register.md — claim not yet confirmed by a human)
// Scoring-stampede harness — the SERVER-side half of the "whole class at once"
// load row (notes/pilot_hub.md). The Anthropic rate-limit half was answered by
// arithmetic 2026-08-26 and is closed; this file answers the other half:
//
//   when ~30 probe sessions finish within a few minutes of each other, does any
//   scan get silently left UNSCORED?
//
// It is a PURE harness. No DB, no Anthropic, no server. `beginScoring` here is a
// faithful in-memory re-implementation of the atomic_begin_scoring RPC
// (migrations/028_probe_v2.sql:113) — same WHERE guard, same triple duty
// (ownership / idempotency / stale-lease recovery) — so a contention result here
// is a result about the real claim, not about a mock.
//
// Node is single-threaded, and so is the RPC's UPDATE: the read-modify-write
// below is atomic between awaits exactly as the SQL statement is atomic in
// Postgres. That correspondence is what makes this harness meaningful.
//
// Run: node --test tests/unit/probe-scoring-stampede.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const probeV2 = require('../../lib/probe-v2.js');
const { runScoringTrigger } = probeV2;

const PHASE_ACTIVE = 'probe_v2_active';
const PHASE_SCORING = 'probe_v2_scoring';
const PHASE_REPORT = 'probe_v2_report';

// Real lease is 1 minute (028_probe_v2.sql:130). The harness shortens it so a
// lease-expiry case runs in milliseconds; the RATIO to the work under the claim
// is what the assertions depend on, never the absolute figure.
const LEASE_MS = 60;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A world of N sessions, each owned by its own user, each in probe_v2_active.
// `scorerMs` is how long one Scorer attempt takes; `withTouch` decides whether
// the optional touchScoringLease dep is injected (it is, in production —
// server.js:9172).
function makeWorld({ n = 30, scorerMs = 0, withTouch = true, scorerFails = false } = {}) {
  const sessions = new Map();
  const scorerRuns = new Map();   // sessionId -> how many times the Scorer actually ran
  const persists = new Map();     // sessionId -> how many times reports were committed
  const delayed = new Map();

  for (let i = 0; i < n; i += 1) {
    sessions.set(`s${i}`, { userId: `u${i}`, phase: PHASE_ACTIVE, leaseAt: null });
  }
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);

  const deps = {
    // Mirrors atomic_begin_scoring's WHERE guard, clause for clause.
    beginScoring: async (sessionId, userId, endId) => {
      const s = sessions.get(sessionId);
      if (!s) return false;
      if (s.userId !== userId) return false;                     // ownership
      const staleLease = s.phase === PHASE_SCORING
        && (s.leaseAt === null || Date.now() - s.leaseAt > LEASE_MS);
      if (s.phase !== PHASE_ACTIVE && !staleLease) return false; // idempotency
      s.phase = PHASE_SCORING;
      s.leaseAt = Date.now();
      s.claimedAt = s.claimedAt ?? Date.now();
      s.endId = endId;      // 028:123 — a re-claim REWRITES the end id
      return true;
    },
    countExchanges: async () => 12,
    getPayload: async () => ({ principle_hierarchy: [{ id: 'p1', label: 'DFS' }] }),
    getTranscript: async () => [{ role: 'user', content: 'a' }],
    runScorer: async ({ sessionId }) => {
      bump(scorerRuns, sessionId);
      if (scorerMs) await sleep(scorerMs);
      if (scorerFails) throw new Error('scorer down');
      return { student_report: 'S', prof_report: 'P', principle_gaps: [], lecture_score: 50 };
    },
    touchScoringLease: async (sessionId) => {
      const s = sessions.get(sessionId);
      // Phase-guarded exactly like db.touchProbeScoringLease (db.js:6351).
      if (s && s.phase === PHASE_SCORING) s.leaseAt = Date.now();
    },
    persistReports: async (sessionId) => {
      bump(persists, sessionId);
      sessions.get(sessionId).phase = PHASE_REPORT;
    },
    // Phase-guarded like db.setProbeIncomplete (db.js:6316) — runScoringTrigger:74
    // leans on that guard so a thin-session trigger cannot clobber a session that
    // is concurrently being scored. An unguarded mock would hide that race.
    setIncomplete: async (sessionId) => {
      const s = sessions.get(sessionId);
      if (s && s.phase === PHASE_ACTIVE) s.phase = 'probe_v2_incomplete';
    },
    markResultsDelayed: async (sessionId) => {
      bump(delayed, sessionId);
      sessions.get(sessionId).leaseAt = null;   // db.js:6323 — NULLs the stamp only
    },
  };
  if (!withTouch) delete deps.touchScoringLease;

  return { sessions, deps, scorerRuns, persists, delayed };
}

// ── 1. THE STAMPEDE ─────────────────────────────────────────────────────────
// The Reynolds shape: a whole class finishes at once, and each student's finish
// fires the trigger more than once. Server-side the doors are the stream turn's
// end_probe (lib/probe-v2.js:1360), the finish button (:689) and the transfer
// answer (:748); client-side a learner can also hit finish while the stream is
// already ending (public/probe.html:2409, :2418, :2433). Three concurrent
// triggers per session is deliberately MORE adversarial than production.
test('30 sessions x 3 concurrent triggers each: every session scored EXACTLY once', async () => {
  const { sessions, deps, scorerRuns, persists } = makeWorld({ n: 30, scorerMs: 5 });

  const fired = [];
  for (const [sessionId, s] of sessions) {
    for (let k = 0; k < 3; k += 1) {
      fired.push(runScoringTrigger(deps, { sessionId, userId: s.userId, endId: `e${k}` }));
    }
  }
  const results = await Promise.all(fired);

  for (const [sessionId, s] of sessions) {
    assert.equal(scorerRuns.get(sessionId), 1, `${sessionId} ran the Scorer ${scorerRuns.get(sessionId)} times`);
    assert.equal(persists.get(sessionId), 1, `${sessionId} committed reports ${persists.get(sessionId)} times`);
    assert.equal(s.phase, PHASE_REPORT, `${sessionId} ended in ${s.phase}`);
  }
  // Exactly one winner per session; the other two are refused as already_scoring.
  assert.equal(results.filter((r) => r.scored === true).length, 30);
  assert.equal(results.filter((r) => r.reason === 'already_scoring').length, 60);
});

// A non-owner cannot ride the stampede into someone else's score.
test('a non-owner trigger never scores, even racing the real owner', async () => {
  const { sessions, deps, scorerRuns } = makeWorld({ n: 5, scorerMs: 5 });
  const fired = [];
  for (const [sessionId, s] of sessions) {
    fired.push(runScoringTrigger(deps, { sessionId, userId: s.userId, endId: 'own' }));
    fired.push(runScoringTrigger(deps, { sessionId, userId: 'attacker', endId: 'bad' }));
  }
  await Promise.all(fired);
  for (const sessionId of sessions.keys()) assert.equal(scorerRuns.get(sessionId), 1);
});

// ── 2. THE LEASE UNDER SLOW WORK ────────────────────────────────────────────
// The lease is what stops a second finish-click buying a second Scorer. It is
// only refreshed AFTER the Scorer returns (lib/probe-v2.js:169), so a Scorer
// slower than the lease window is re-claimable mid-run. Under a stampede the
// event loop is busier and every score is slower, which is exactly when this
// widens. Cost is pennies + last-write-wins, never a lost report — assert that.
test('a Scorer slower than the lease admits a second run, but still lands exactly one report', async () => {
  const { sessions, deps, scorerRuns, persists } = makeWorld({ n: 1, scorerMs: LEASE_MS * 3 });
  const first = runScoringTrigger(deps, { sessionId: 's0', userId: 'u0', endId: 'e1' });
  await sleep(LEASE_MS * 2);                       // lease goes stale mid-Scorer
  const second = runScoringTrigger(deps, { sessionId: 's0', userId: 'u0', endId: 'e2' });
  await Promise.all([first, second]);

  assert.equal(scorerRuns.get('s0'), 2, 'stale lease re-claim is by design (028:108)');
  assert.equal(sessions.get('s0').phase, PHASE_REPORT);
  assert.equal(persists.get('s0'), 2, 'both runs commit; last write wins, nothing is lost');
  assert.equal(sessions.get('s0').endId, 'e2', 'the re-claim rewrote probe_end_id (028:123)');
});

// The refresh is what keeps that from happening once the Scorer is done and the
// enrichment steps (card build, up to 150s) run under the same claim. Exercised
// WITH the enrichment deps injected, and against a no-touch control arm — without
// both, the assertion cannot tell a re-stamp from the original claim stamp.
//
// NOTE, and it is a real limit rather than a test artefact: the refresh at
// lib/probe-v2.js:169 fires BEFORE the card build, not during it. It buys a fresh
// minute at the START of an enrichment whose own ceiling is 150s
// (CARD_BUILD_TIMEOUT_MS), so a slow build still ends with a stale-looking claim.
// The cost of that is a duplicate score, never a lost report — test 3 above.
test('touchScoringLease is what keeps the claim alive across post-Scorer enrichment', async () => {
  // Enrichment deps take longer than a whole lease window, as a real card build does.
  const enrich = () => ({
    buildCards: async () => { await sleep(LEASE_MS * 2); return [{ c: 1 }]; },
    persistCards: async () => {},
  });

  const on = makeWorld({ n: 1, scorerMs: LEASE_MS * 2, withTouch: true });
  Object.assign(on.deps, enrich());
  await runScoringTrigger(on.deps, { sessionId: 's0', userId: 'u0', endId: 'e1' });
  const onSession = on.sessions.get('s0');
  assert.ok(
    onSession.leaseAt - onSession.claimedAt >= LEASE_MS,
    'with the dep, the lease stamp moved forward past the original claim',
  );

  const off = makeWorld({ n: 1, scorerMs: LEASE_MS * 2, withTouch: false });
  Object.assign(off.deps, enrich());
  await runScoringTrigger(off.deps, { sessionId: 's0', userId: 'u0', endId: 'e1' });
  const offSession = off.sessions.get('s0');
  assert.equal(
    offSession.leaseAt, offSession.claimedAt,
    'CONTROL: without the dep the stamp never moves — the claim looks dead mid-enrichment',
  );
});

// ── 3. THE FAILURE THAT ACTUALLY LOSES A SCAN ───────────────────────────────
// CHARACTERIZATION, not a wish. These pin what the code does TODAY so the gap is
// visible in the suite rather than in a paragraph. They drive the REAL handlers,
// so a future fix flips them red instead of leaving them green.
//
// The stale-lease re-trigger shipped 2026-08-28 (section 4 below), so the ONE
// characterization test left here pins what still holds: a failed Scorer chain
// RELEASES the claim rather than wedging it.
test('CHARACTERIZATION: all Scorer attempts fail -> results_delayed, lease NULLed, session left in scoring', async () => {
  const { sessions, deps, delayed, scorerRuns } = makeWorld({ n: 1, scorerFails: true });
  const r = await runScoringTrigger(deps, { sessionId: 's0', userId: 'u0', endId: 'e1' });

  assert.equal(r.reason, 'results_delayed');
  assert.equal(scorerRuns.get('s0'), 3, 'SCORER_MAX_ATTEMPTS');
  assert.equal(delayed.get('s0'), 1);
  assert.equal(sessions.get('s0').phase, PHASE_SCORING, 'phase stays scoring — re-claimable in principle');
  assert.equal(sessions.get('s0').leaseAt, null, 'lease NULLed so a re-claim would succeed instantly');
});

// ── driving the real handlers ───────────────────────────────────────────────
// Minimal express doubles. `sent` records what the handler actually answered.
function fakeRes() {
  const out = { code: null, body: null };
  return {
    out,
    status(c) { out.code = c; return this; },
    json(b) { out.body = b; return this; },
  };
}

// ── 4. THE RECOVERY (2026-08-28) ────────────────────────────────────────────
// /result is now the door back in. It re-fires scoring when the claim is dead, so
// atomic_begin_scoring's stale-lease branch (028:130) finally has a caller.
//
// These REPLACE the characterization tests that pinned the gap. They were red
// against the pre-fix code by construction: the old handler had no re-fire at all.

// Drive the real handler with a stranded session and a live re-fire dep.
function resultDeps({ startedAt, onRetrigger }) {
  return {
    isValidSessionId: () => true,
    getProbeResult: async () => ({
      userId: 'u0', phase: PHASE_SCORING, shareMode: 'none', scoringStartedAt: startedAt,
    }),
    getTransfer: async () => null,
    retriggerScoring: onRetrigger,
  };
}
const RESULT_REQ = { user_id: 'u0', params: { sessionId: 's0' } };

// The recovery budget lives in a module-level Map, so every test that exercises
// the re-fire must start from a clean one or it inherits the previous test's count.
test.beforeEach(() => probeV2._resetRecoveryLedger());

test('a DEAD claim is re-fired by /result, and the poll still answers immediately', async () => {
  let fired = null;
  const res = fakeRes();
  const stale = new Date(Date.now() - probeV2.STALE_SCORING_MS - 1000).toISOString();

  await probeV2.handleProbeV2Result(RESULT_REQ, res, resultDeps({
    startedAt: stale,
    // A re-score takes minutes. If the handler awaited it, this never-settling
    // promise would hang the test — which is the assertion.
    onRetrigger: (sessionId, userId) => { fired = { sessionId, userId }; return new Promise(() => {}); },
  }));

  assert.deepEqual(fired, { sessionId: 's0', userId: 'u0' }, 'the re-fire ran with the session owner');
  assert.equal(res.out.code, 200);
  assert.equal(res.out.body.status, 'results_delayed', 'the poll is answered NOW; the next one finds ready');
});

// markProbeResultsDelayed NULLs the stamp precisely to mean "free to re-claim"
// (db.js:6323). A null must therefore read as dead, not as "just started".
test('a NULL lease stamp counts as dead — the results_delayed path recovers', async () => {
  let fired = 0;
  const res = fakeRes();
  await probeV2.handleProbeV2Result(RESULT_REQ, res,
    resultDeps({ startedAt: null, onRetrigger: async () => { fired += 1; } }));
  assert.equal(fired, 1);
  assert.equal(res.out.body.status, 'results_delayed');
});

// The expensive mistake in the other direction: re-firing a HEALTHY score bills a
// second Scorer on every 2.5s poll. This is the guard against that.
test('a LIVE claim is left alone — a healthy score is never re-fired', async () => {
  let fired = 0;
  const res = fakeRes();
  const fresh = new Date(Date.now() - 5000).toISOString();
  await probeV2.handleProbeV2Result(RESULT_REQ, res,
    resultDeps({ startedAt: fresh, onRetrigger: async () => { fired += 1; } }));
  assert.equal(fired, 0, 'five seconds into a score is not a dead claimant');
  assert.equal(res.out.body.status, 'results_delayed');
});

// The threshold has to clear the longest LEGITIMATE gap between lease stamps: the
// first touchScoringLease fires only after the Scorer returns, so a full 3-attempt
// chain (~68s/attempt on recorded usage) runs under the original claim stamp.
test('STALE_SCORING_MS clears a worst-case 3-attempt Scorer chain', () => {
  const worstCaseScorerChain = 3 * 68 * 1000;   // SCORER_MAX_ATTEMPTS x observed latency
  assert.ok(
    probeV2.STALE_SCORING_MS > worstCaseScorerChain,
    `threshold ${probeV2.STALE_SCORING_MS}ms must exceed the ${worstCaseScorerChain}ms chain or healthy runs get double-scored`,
  );
});

// An unreadable stamp must fail toward "someone is working on it". The other
// direction re-fires the Scorer on every single poll.
test('an unparseable lease stamp is treated as LIVE, not dead', () => {
  assert.equal(probeV2._scoringClaimIsDead('not-a-date'), false);
  assert.equal(probeV2._scoringClaimIsDead(null), true);
  assert.equal(probeV2._scoringClaimIsDead(new Date(Date.now() - 1000).toISOString()), false);
});

// Without the dep — any caller that does not inject it — the handler must behave
// exactly as it did before 2026-08-28.
test('no retriggerScoring dep -> the pre-fix behaviour, unchanged', async () => {
  const res = fakeRes();
  await probeV2.handleProbeV2Result(RESULT_REQ, res, {
    isValidSessionId: () => true,
    getProbeResult: async () => ({ userId: 'u0', phase: PHASE_SCORING, shareMode: 'none', scoringStartedAt: null }),
    getTransfer: async () => null,
  });
  assert.equal(res.out.body.status, 'results_delayed');
});

// A re-fire that BLOWS UP must not cost the learner their polling loop. If the poll
// 500s, the client stops asking and the report is lost for a second reason.
test('a throwing re-fire never breaks the poll', async () => {
  const res = fakeRes();
  await probeV2.handleProbeV2Result(RESULT_REQ, res, resultDeps({
    startedAt: null,
    onRetrigger: () => { throw new Error('db down'); },
  }));
  assert.equal(res.out.code, 200);
  assert.equal(res.out.body.status, 'results_delayed');

  const rejecting = fakeRes();
  await probeV2.handleProbeV2Result(RESULT_REQ, rejecting, resultDeps({
    startedAt: null,
    onRetrigger: async () => { throw new Error('scorer down'); },
  }));
  assert.equal(rejecting.out.code, 200);
});

// END TO END: strand a session the way a dead process does, then let the learner's
// poll revive it. This is the whole row in one test.
test('END TO END: a stranded scan is recovered by the learner polling /result', async () => {
  const { sessions, deps, persists } = makeWorld({ n: 1, scorerFails: true });

  // 1. The scan finishes. Every Scorer attempt fails -> stranded in scoring.
  await runScoringTrigger(deps, { sessionId: 's0', userId: 'u0', endId: 'e1' });
  assert.equal(sessions.get('s0').phase, PHASE_SCORING);
  assert.equal(persists.get('s0'), undefined, 'no report yet');

  // 2. The Scorer comes back (transient outage over).
  deps.runScorer = async () => ({ student_report: 'S', prof_report: 'P', principle_gaps: [] });

  // 3. The learner's poll notices the dead claim and re-fires.
  const res = fakeRes();
  let refire;
  await probeV2.handleProbeV2Result(RESULT_REQ, res, {
    isValidSessionId: () => true,
    getProbeResult: async () => ({
      userId: 'u0', phase: sessions.get('s0').phase, shareMode: 'none',
      scoringStartedAt: sessions.get('s0').leaseAt ? new Date(sessions.get('s0').leaseAt).toISOString() : null,
    }),
    getTransfer: async () => null,
    retriggerScoring: (sessionId, userId) => {
      refire = runScoringTrigger(deps, { sessionId, userId, endId: 'e2' });
      return refire;
    },
  });
  assert.equal(res.out.body.status, 'results_delayed', 'this poll still says wait');

  // 4. The NEXT poll finds a real report.
  await refire;
  assert.equal(sessions.get('s0').phase, PHASE_REPORT);
  assert.equal(persists.get('s0'), 1, 'the learner got their report after all');
});

// ── 5. THE RECOVERY BUDGET ──────────────────────────────────────────────────
// The re-fire is what makes two of runScoringTrigger's non-scoring outcomes
// self-perpetuating: a deterministic Scorer failure NULLs the stamp (which reads as
// dead), and no_payload / thin-session never write one at all. Without a cap the
// learner's own 2.5s poll becomes an unbounded Scorer faucet. These pin the cap.

test('a session is recovered at most MAX_RECOVERY_ATTEMPTS times per process', () => {
  probeV2._resetRecoveryLedger();
  const t0 = 1_000_000;
  // Spaced far enough apart that only the ATTEMPT CAP can be what stops it.
  const spaced = (i) => t0 + i * (probeV2.STALE_SCORING_MS + 1);
  const taken = [];
  for (let i = 0; i < probeV2.MAX_RECOVERY_ATTEMPTS + 3; i += 1) {
    taken.push(probeV2._claimRecoverySlot('s0', spaced(i)));
  }
  assert.equal(taken.filter(Boolean).length, probeV2.MAX_RECOVERY_ATTEMPTS);
  assert.equal(taken[probeV2.MAX_RECOVERY_ATTEMPTS], false, 'the attempt past the cap is refused');
});

// The spacing rule is the half that covers no_payload and the thin-session branch:
// neither writes a lease stamp, so the stamp cannot serve as their clock.
test('recovery attempts are spaced by STALE_SCORING_MS even with no lease stamp to read', () => {
  probeV2._resetRecoveryLedger();
  const t0 = 1_000_000;
  assert.equal(probeV2._claimRecoverySlot('s0', t0), true, 'first attempt is allowed');
  assert.equal(probeV2._claimRecoverySlot('s0', t0 + 2500), false, 'a poll 2.5s later is refused');
  assert.equal(probeV2._claimRecoverySlot('s0', t0 + probeV2.STALE_SCORING_MS - 1), false);
  assert.equal(probeV2._claimRecoverySlot('s0', t0 + probeV2.STALE_SCORING_MS + 1), true, 'past the window it is allowed');
});

// The end-to-end shape of the faucet this closes: a Scorer that ALWAYS fails, polled
// hard. Without the cap this re-fires on every poll whose stamp is NULL.
test('a deterministically failing Scorer cannot be re-fired without limit by polling', async () => {
  probeV2._resetRecoveryLedger();
  let refires = 0;
  const res = () => fakeRes();
  // 40 polls, all seeing a NULL stamp (what markResultsDelayed leaves behind).
  for (let i = 0; i < 40; i += 1) {
    await probeV2.handleProbeV2Result(RESULT_REQ, res(), resultDeps({
      startedAt: null,
      onRetrigger: async () => { refires += 1; throw new Error('scorer always fails'); },
    }));
  }
  assert.equal(refires, 1, 'the spacing rule allows one re-fire across a burst of polls');
  assert.ok(refires <= probeV2.MAX_RECOVERY_ATTEMPTS);
});

// The cap must NOT be global: one learner exhausting their budget cannot stop another
// student's stranded scan from being recovered. At Reynolds' scale that would turn a
// single bad payload into a class-wide outage.
test('the recovery budget is PER SESSION, not shared across the class', () => {
  probeV2._resetRecoveryLedger();
  const t0 = 1_000_000;
  for (let i = 0; i < probeV2.MAX_RECOVERY_ATTEMPTS + 2; i += 1) {
    probeV2._claimRecoverySlot('exhausted', t0 + i * (probeV2.STALE_SCORING_MS + 1));
  }
  assert.equal(probeV2._claimRecoverySlot('exhausted', t0 + 10 * probeV2.STALE_SCORING_MS), false);
  assert.equal(probeV2._claimRecoverySlot('a-different-student', t0), true);
});
