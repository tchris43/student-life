// @covers S7 S1 S4
//
// CONTRACT — the probe engine's THIRD answer: "end this scan and score it once."
//
// WHAT THE BORDER IS. A scan ends three ways — the questioner's end signal mid-turn
// (pinned in probe-engine-turn.test.js), the finish button (POST /api/probe/v2/finish)
// or the learner's one answer to the closing problem (POST /api/probe/v2/transfer).
// All three funnel into ONE scoring trigger. Two rescuers re-fire a score that died:
// the learner's own /result poll and the boot/5-minute sweep. This file pins that
// trigger and its rescuers through the handler exports their routes call, so it holds
// on both sides of the probe-engine move (Design B, rulings #111/#115).
//
// WHY IT IS SILENT-EXPENSIVE. Scored twice = double spend and a last-write-wins
// report; scored never = a student who did the work and got nothing, with no error
// anywhere. Both are invisible from the screen.
//
// WHAT EACH TEST PINS, in plain words:
//   * a thin scan (5 exchanges or fewer) is marked incomplete, never claimed or scored
//   * no material payload -> nothing claimed, nothing scored (stays retryable)
//   * the claim is the gate: a lost claim runs NO scorer
//   * the scorer is retried up to 3 times, then "results delayed"
//   * a success writes the student and professor reports to SEPARATE fields, once
//   * finish / closing answer: only the owner, only an active scan; the closing
//     answer is stored BEFORE scoring and nothing is said back about it
//   * finish with a closing problem available poses it instead of scoring
//   * /result re-fires a DEAD claim (no or stale lease stamp), at most a bounded number
//     of times, never a healthy one; the sweep re-fires only real strands, oldest first
//
// HONEST FLOOR. The atomic claim itself is a database function (atomic_begin_scoring);
// here it is faked as "true once". Its single-winner guarantee is pinned by
// tests/unit/probe-scoring-stampede.test.js.
//
// Run: node --test tests/contracts/probe-engine-scoring.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const probeV2 = require('../../lib/probe-v2.js');

const quiet = async (fn) => {
  const e = console.error; const w = console.warn; const l = console.log;
  console.error = () => {}; console.warn = () => {}; console.log = () => {};
  try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; }
};

function scoringDeps(over = {}) {
  const rec = { incomplete: 0, claims: 0, scorerCalls: 0, delayed: 0, persisted: [], scored: [] };
  let claimed = false;
  const deps = {
    countExchanges: async () => 8,
    getPayload: async () => ({ principle_hierarchy: [{ id: 'p1', label: 'One' }] }),
    beginScoring: async () => { rec.claims += 1; if (claimed) return false; claimed = true; return true; },
    getTranscript: async () => [{ role: 'user', content: 'a' }],
    runScorer: async () => { rec.scorerCalls += 1; return { student_report: 'S', prof_report: 'P', principle_gaps: [{ principle_id: 'p1', score: 40 }] }; },
    setIncomplete: async () => { rec.incomplete += 1; },
    markResultsDelayed: async () => { rec.delayed += 1; },
    persistReports: async (sid, r) => { rec.persisted.push(r); },
    onScored: async (sid) => { rec.scored.push(sid); },
    ...over,
  };
  return { deps, rec };
}
const trigger = (deps) => probeV2.runScoringTrigger(deps, { sessionId: 's1', userId: 'u1', endId: 'e1' });

// ── the trigger ──────────────────────────────────────────────────────────────

test('a thin scan (<= 5 exchanges) is marked incomplete and never claimed or scored', async () => {
  const { deps, rec } = scoringDeps({ countExchanges: async () => 5 });
  const r = await trigger(deps);
  assert.deepEqual(r, { scored: false, reason: 'incomplete', exchanges: 5 });
  assert.equal(rec.incomplete, 1);
  assert.equal(rec.claims, 0);
  assert.equal(rec.scorerCalls, 0);
  assert.equal(probeV2.MIN_EXCHANGES_TO_SCORE, 5);
  // COUNTER-EXAMPLE: `<` instead of `<=` scores a five-exchange scan.
});

test('the minimum is the mode\'s: a mode that grades from 3 scores 3 exchanges and not 2; a failed lookup claims nothing (#163)', async () => {
  const three = scoringDeps({ countExchanges: async () => 3, incompleteAtOrBelow: async () => 2 });
  assert.equal((await trigger(three.deps)).scored, true);
  const two = scoringDeps({ countExchanges: async () => 2, incompleteAtOrBelow: async () => 2 });
  assert.deepEqual(await trigger(two.deps), { scored: false, reason: 'incomplete', exchanges: 2 });
  const broken = scoringDeps({ incompleteAtOrBelow: async () => { throw new Error('no session row'); } });
  await assert.rejects(() => trigger(broken.deps));
  assert.equal(broken.rec.incomplete + broken.rec.claims, 0, 'left untouched, so it can be retried');
  // COUNTER-EXAMPLE: keep comparing against MIN_EXCHANGES_TO_SCORE and the 3-exchange
  // interview is marked incomplete; catch the lookup failure and fall back to 5 and a
  // 3-5 exchange interview is marked incomplete for good.
});

test('no payload: nothing is claimed and nothing is scored', async () => {
  const { deps, rec } = scoringDeps({ getPayload: async () => null });
  const r = await quiet(() => trigger(deps));
  assert.equal(r.reason, 'no_payload');
  assert.equal(rec.claims, 0);
  assert.equal(rec.scorerCalls, 0);
});

test('scored exactly once: a second trigger loses the claim and runs no scorer', async () => {
  const { deps, rec } = scoringDeps();
  assert.deepEqual(await trigger(deps), { scored: true });
  assert.deepEqual(await trigger(deps), { scored: false, reason: 'already_scoring' });
  assert.equal(rec.scorerCalls, 1);
  assert.equal(rec.persisted.length, 1);
  assert.deepEqual(rec.scored, ['s1'], 'the post-score hook runs once');
  // COUNTER-EXAMPLE: claim AFTER the scorer runs and both triggers pay for a scorer.
});

test('success: student and professor reports land in SEPARATE fields', async () => {
  const { deps, rec } = scoringDeps();
  await trigger(deps);
  const w = rec.persisted[0];
  assert.equal(w.student, 'S');
  assert.equal(w.prof, 'P');
  assert.deepEqual(w.principleGaps, [{ principle_id: 'p1', score: 40 }]);
  // COUNTER-EXAMPLE: write one combined report and /result can no longer hand the
  // student theirs without the professor's.
});

test('the scorer is retried 3 times, then the scan is marked "results delayed"', async () => {
  const { deps, rec } = scoringDeps({ runScorer: async () => { rec.scorerCalls += 1; throw new Error('boom'); } });
  const r = await trigger(deps);
  assert.equal(r.reason, 'results_delayed');
  assert.equal(rec.scorerCalls, 3);
  assert.equal(rec.delayed, 1);
  assert.equal(rec.persisted.length, 0);
});

// ── finish / closing answer ──────────────────────────────────────────────────

function httpRes() {
  return { statusCode: null, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}
function closeDeps(over = {}) {
  const rec = { triggered: [], transfer: [] };
  return {
    rec,
    deps: {
      isValidSessionId: () => true,
      getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active' }),
      runScoringTrigger: async (sd, a) => { rec.triggered.push({ sd, a }); return { scored: true }; },
      scoringDeps: { tag: 'sd' },
      newEndId: () => 'end-x',
      setTransfer: async (sid, row) => { rec.transfer.push(row); },
      ...over,
    },
  };
}

test('finish: owner + active only, then scores once with the owner as claimant', async () => {
  for (const [meta, code] of [[null, 404], [{ userId: 'u2', phase: 'probe_v2_active' }, 404], [{ userId: 'u1', phase: 'probe_v2_scoring' }, 409]]) {
    const { deps, rec } = closeDeps({ getSessionMeta: async () => meta });
    const res = httpRes();
    await probeV2.handleProbeV2Close({ user_id: 'u1', body: { sessionId: 's1' } }, res, deps);
    assert.equal(res.statusCode, code);
    assert.equal(rec.triggered.length, 0);
  }
  const { deps, rec } = closeDeps();
  const res = httpRes();
  await probeV2.handleProbeV2Close({ user_id: 'u1', body: { sessionId: 's1' } }, res, deps);
  assert.deepEqual(res.body, { ok: true, scored: true });
  assert.deepEqual(rec.triggered[0].a, { sessionId: 's1', userId: 'u1', endId: 'end-x' });
  assert.deepEqual(rec.triggered[0].sd, { tag: 'sd' });
  const anon = httpRes();
  await probeV2.handleProbeV2Close({ user_id: null, body: { sessionId: 's1' } }, anon, deps);
  assert.equal(anon.statusCode, 401);
});

test('finish with a closing problem available: the problem is posed instead of scoring', async () => {
  const { deps, rec } = closeDeps({ poseTransfer: async () => ({ problem: 'Q?' }) });
  const res = httpRes();
  await probeV2.handleProbeV2Close({ user_id: 'u1', body: { sessionId: 's1' } }, res, deps);
  assert.deepEqual(res.body, { ok: true, status: 'transfer', problem: 'Q?' });
  assert.equal(rec.triggered.length, 0);
});

test('closing answer: stored first (capped), then scored; nothing is said back about it', async () => {
  const { deps, rec } = closeDeps();
  const res = httpRes();
  const long = 'x'.repeat(25000);
  await probeV2.handleProbeV2TransferAnswer({ user_id: 'u1', body: { sessionId: 's1', answer: long } }, res, deps);
  assert.equal(rec.transfer[0].learner_answer.length, 20000);
  assert.ok(rec.transfer[0].answered_at);
  assert.equal(rec.triggered.length, 1);
  assert.deepEqual(res.body, { ok: true, scored: true }, 'no feedback on the answer, structurally');
  const blank = closeDeps();
  await probeV2.handleProbeV2TransferAnswer({ user_id: 'u1', body: { sessionId: 's1' } }, httpRes(), blank.deps);
  assert.equal(blank.rec.transfer[0].learner_answer, '', 'a blank answer is still an answer');
  const wrong = closeDeps({ getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_report' }) });
  const wres = httpRes();
  await probeV2.handleProbeV2TransferAnswer({ user_id: 'u1', body: { sessionId: 's1', answer: 'a' } }, wres, wrong.deps);
  assert.equal(wres.statusCode, 409);
  assert.equal(wrong.rec.transfer.length, 0);
});

// ── stranded-scoring recovery: the /result poll ──────────────────────────────

function resultRes() { return httpRes(); }
function resultDeps({ stamp, phase = 'probe_v2_scoring' }, fired) {
  return {
    isValidSessionId: () => true,
    getProbeResult: async () => ({ userId: 'u1', phase, scoringStartedAt: stamp, shareMode: 'none' }),
    retriggerScoring: (sid, uid) => { fired.push([sid, uid]); return Promise.resolve(); },
  };
}

test('/result re-fires a DEAD claim (no stamp, or older than the stale window), never a fresh one', async () => {
  probeV2._resetRecoveryLedger();
  const fired = [];
  const fresh = resultRes();
  await quiet(() => probeV2.handleProbeV2Result({ user_id: 'u1', params: { sessionId: 'fresh' } }, fresh, resultDeps({ stamp: new Date().toISOString() }, fired)));
  assert.equal(fresh.body.status, 'results_delayed');
  assert.equal(fired.length, 0, 'a healthy in-flight score is left alone');

  const nullStamp = resultRes();
  await quiet(() => probeV2.handleProbeV2Result({ user_id: 'u1', params: { sessionId: 'dead1' } }, nullStamp, resultDeps({ stamp: null }, fired)));
  const old = new Date(Date.now() - probeV2.STALE_SCORING_MS - 1000).toISOString();
  await quiet(() => probeV2.handleProbeV2Result({ user_id: 'u1', params: { sessionId: 'dead2' } }, resultRes(), resultDeps({ stamp: old }, fired)));
  assert.deepEqual(fired, [['dead1', 'u1'], ['dead2', 'u1']]);
  // an unparseable stamp is treated as "someone is on it" (the cheap mistake)
  await quiet(() => probeV2.handleProbeV2Result({ user_id: 'u1', params: { sessionId: 'garbled' } }, resultRes(), resultDeps({ stamp: 'not-a-date' }, fired)));
  assert.equal(fired.length, 2);
  // COUNTER-EXAMPLE: re-fire on every 'scoring' poll and a healthy scan is scored
  // twice; never re-fire and a dead claim strands the student forever.
});

test('/result recovery is bounded: the same dead session is not re-fired on every poll', async () => {
  probeV2._resetRecoveryLedger();
  const fired = [];
  for (let i = 0; i < 5; i += 1) {
    await quiet(() => probeV2.handleProbeV2Result({ user_id: 'u1', params: { sessionId: 'dead' } }, resultRes(), resultDeps({ stamp: null }, fired)));
  }
  assert.equal(fired.length, 1, 'the spacing window holds back immediate re-fires');
  assert.equal(probeV2.MAX_RECOVERY_ATTEMPTS, 2);
  probeV2._resetRecoveryLedger();
});

// ── stranded-scoring recovery: the sweep ─────────────────────────────────────

test('sweep: re-fires stale strands (and no-stamp rows on sight), oldest first, skips the rest', async () => {
  probeV2._resetRecoveryLedger();
  const fired = [];
  const phases = { a: 'probe_v2_scoring', b: 'probe_v2_scoring', c: 'probe_v2_scoring', moved: 'probe_v2_report', fresh: 'probe_v2_scoring' };
  const r = await quiet(() => probeV2.sweepStrandedScorings({
    listStranded: async () => ({ rows: [
      { sessionId: 'fresh', minutesStuck: 3 },
      { sessionId: 'a', minutesStuck: 20 },
      { sessionId: 'b', minutesStuck: 90 },
      { sessionId: 'c', minutesStuck: 1, noLeaseStamp: true },
      { sessionId: 'moved', minutesStuck: 60 },
    ] }),
    getResult: async (sid) => ({ userId: 'u-' + sid, phase: phases[sid] }),
    retriggerScoring: async (sid, uid) => { fired.push([sid, uid]); return { scored: true }; },
  }));
  assert.deepEqual(fired.map((f) => f[0]), ['b', 'a', 'c'], 'oldest first; the fresh one waits; a moved one is skipped');
  assert.deepEqual(fired[0], ['b', 'u-b'], 're-fired as the session OWN user');
  assert.deepEqual(r, { candidates: 4, fired: 3, skipped: 1 });
  probeV2._resetRecoveryLedger();
  // COUNTER-EXAMPLE: skip the re-read of the phase and a session the learner's own
  // poll already rescued is scored a second time.
});

test('sweep shares the poll ceiling: a session the poll just re-fired is not swept again', async () => {
  probeV2._resetRecoveryLedger();
  const fired = [];
  await quiet(() => probeV2.handleProbeV2Result({ user_id: 'u1', params: { sessionId: 'x' } }, resultRes(), resultDeps({ stamp: null }, fired)));
  const r = await quiet(() => probeV2.sweepStrandedScorings({
    listStranded: async () => ({ rows: [{ sessionId: 'x', minutesStuck: 30 }] }),
    getResult: async () => ({ userId: 'u1', phase: 'probe_v2_scoring' }),
    retriggerScoring: async (sid) => { fired.push([sid]); return { scored: true }; },
  }));
  assert.equal(fired.length, 1);
  assert.equal(r.skipped, 1);
  probeV2._resetRecoveryLedger();
});
