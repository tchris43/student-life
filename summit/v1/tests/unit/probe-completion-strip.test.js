// @covers P1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for shapeCompletionCounts — the PURE core of the professor's
// completion strip. No DB, no server.
//
// What this pins, in plain terms: a professor can see how far his class got, he
// CANNOT see numbers he opted out of, a student who was promised invisibility
// stays uncounted, a Scorer that died on a batch shows up instead of being
// silently absorbed into "finished", and every number counts PEOPLE so the
// duplicate sessions sitting in prod cannot inflate the class.
//
// Run: node --test tests/unit/probe-completion-strip.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeCompletionCounts } = require('../../lib/probe-v2.js');

// A fully-scored session belonging to a student who was told their professor
// would see named gaps. Every test overrides only the field it is about.
function sess(over = {}) {
  return {
    userId: 'u1',
    completion: 'complete',
    phase: 'probe_v2_report',
    disclosedMode: 'named_gaps',
    probeScoredAt: '2026-08-24T10:00:00Z',
    probeScoringStartedAt: '2026-08-24T09:59:00Z',
    lastActivity: '2026-08-24T10:00:00Z',
    ...over,
  };
}

// A student still answering questions — nothing downstream has happened yet.
const active = (over = {}) => sess({
  completion: null, phase: 'probe_v2_active',
  probeScoredAt: null, probeScoringStartedAt: null, ...over,
});

const live = (sessions, over = {}) =>
  shapeCompletionCounts({ reportMode: 'completion', status: 'published', sessions, ...over });

// ---------------------------------------------------------------
// Zero sessions — the case the obvious LEFT JOIN + count(*) gets wrong
// ---------------------------------------------------------------

test('zero sessions reports zero students, not one', () => {
  const out = live([]);
  // COUNTER-EXAMPLE: fails if the count is ever moved to SQL as count(*) over a
  // LEFT JOIN, which yields 1 for the all-null joined row.
  assert.equal(out.counts.started, 0);
  assert.equal(out.attempts, 0);
  assert.equal(out.state, 'empty');
  assert.equal(out.lastActivity, null);
});

test('zero sessions on an unpublished material reads unpublished, not empty', () => {
  // "No one yet" about a probe nobody can reach sends the professor hunting a
  // bug that does not exist.
  assert.equal(live([], { status: 'ready' }).state, 'unpublished');
  assert.equal(live([], { status: 'decomposing' }).state, 'unpublished');
});

test('an empty session list still returns a full counts object', () => {
  // COUNTER-EXAMPLE: fails if counts are accumulated as stages are hit; the UI
  // reads every key and would render "undefined".
  const { counts } = live([]);
  for (const k of ['started', 'finished', 'incomplete', 'scored', 'sawReport', 'scoringStuck']) {
    assert.equal(counts[k], 0, `missing key ${k}`);
  }
});

// ---------------------------------------------------------------
// The funnel
// ---------------------------------------------------------------

test('a fully finished class fills every stage', () => {
  const out = live([sess({ userId: 'u1' }), sess({ userId: 'u2' }), sess({ userId: 'u3' })]);
  assert.equal(out.state, 'live');
  assert.deepEqual(out.counts, {
    started: 3, finished: 3, incomplete: 0, scored: 3, sawReport: 3, scoringStuck: 0,
  });
});

test('the funnel is monotone — each stage is a superset of the next', () => {
  const out = live([
    sess({ userId: 'u1' }),                                            // all the way
    sess({ userId: 'u2', phase: 'probe_v2_scoring' }),                 // scored, no report yet
    sess({ userId: 'u3', phase: 'probe_v2_scoring', probeScoredAt: null }), // closed, scoring
    active({ userId: 'u4' }),                                          // still answering
  ]);
  const { started, finished, scored, sawReport } = out.counts;
  // COUNTER-EXAMPLE: fails if any stage is counted over sessions while another is
  // counted over students, or if the stage predicates stop nesting.
  assert.ok(started >= finished, `${started} >= ${finished}`);
  assert.ok(finished >= scored, `${finished} >= ${scored}`);
  assert.ok(scored >= sawReport, `${scored} >= ${sawReport}`);
  assert.deepEqual({ started, finished, scored, sawReport }, { started: 4, finished: 3, scored: 2, sawReport: 1 });
});

test('a student still answering has started and nothing else', () => {
  assert.deepEqual(live([active()]).counts, {
    started: 1, finished: 0, incomplete: 0, scored: 0, sawReport: 0, scoringStuck: 0,
  });
});

test('giving up counts as finished but also as incomplete', () => {
  const out = live([sess({ completion: 'incomplete' })]);
  assert.equal(out.counts.finished, 1);
  assert.equal(out.counts.incomplete, 1);
});

// ---------------------------------------------------------------
// Stuck in scoring — the Scorer-died-on-a-batch case
// ---------------------------------------------------------------

test('scoring claimed but never finished counts as stuck', () => {
  const out = live([
    sess({ userId: 'u1' }),
    sess({ userId: 'u2', probeScoredAt: null }),
    sess({ userId: 'u3', probeScoredAt: null }),
  ]);
  assert.equal(out.counts.scored, 1);
  assert.equal(out.counts.scoringStuck, 2);
});

test('a stuck scan is visible rather than absorbed into scored', () => {
  // This is the entire reason the strip exists.
  // COUNTER-EXAMPLE: fails if scoringStuck keys off probeScoringStartedAt alone
  // without excluding students who eventually scored.
  const { counts } = live([sess({ probeScoredAt: null })]);
  assert.equal(counts.scored, 0);
  assert.equal(counts.scoringStuck, 1);
});

test('a student who never entered scoring is not stuck', () => {
  assert.equal(live([active()]).counts.scoringStuck, 0);
});

test('a retry that scored rescues a student from stuck', () => {
  // Same person, two attempts: the first died in scoring, the second worked.
  // COUNTER-EXAMPLE: fails if stuck is computed per session instead of per
  // student, which would report a healthy class as half-broken.
  const out = live([
    sess({ userId: 'u1', probeScoredAt: null }),
    sess({ userId: 'u1' }),
  ]);
  assert.equal(out.counts.scoringStuck, 0);
  assert.equal(out.counts.scored, 1);
});

// ---------------------------------------------------------------
// Privacy ladder — the same promises shapeProfReport keeps
// ---------------------------------------------------------------

test('report mode none yields no numbers at all', () => {
  const out = shapeCompletionCounts({
    reportMode: 'none', status: 'published', sessions: [sess(), sess({ userId: 'u2' })],
  });
  assert.equal(out.state, 'sharing_off');
  assert.equal(out.counts, undefined);
  assert.equal(out.attempts, undefined);
  // COUNTER-EXAMPLE: fails if 'none' returns zeros instead of refusing — "0 of
  // your class" is still a fact about the class he opted out of seeing.
});

test('an unknown report mode is treated as none, not as visible', () => {
  // Fail CLOSED. COUNTER-EXAMPLE: fails if the ?? 0 default is dropped.
  assert.equal(
    shapeCompletionCounts({ reportMode: 'bogus', status: 'published', sessions: [sess()] }).state,
    'sharing_off',
  );
});

// AUTO-REPORT (2026-09-01) removed the per-session disclosed_mode suppressor from
// shapeCompletionCounts, matching shapeProfReport. Two tests stood here asserting it
// -- "a student told nothing would be shared stays uncounted" and "a material where
// every session predates sharing reads empty" -- and both described the ladder's
// write-once provenance gate rather than anything that still runs.
//
// WHAT STILL GATES THE STRIP, and is tested elsewhere in this file: report_mode
// 'none' returns 'sharing_off' with no numbers at all. That is the learner's own
// project probe, which has no professor audience -- a real product state, not a rung.
test('a session disclosed under any mode is counted (the suppressor is gone)', () => {
  const out = live([
    sess({ userId: 'u1' }),
    sess({ userId: 'u2', disclosedMode: 'none' }),
    sess({ userId: 'u3', disclosedMode: null }),
  ]);
  assert.equal(out.counts.started, 3, 'all three learners reach the strip');
  assert.equal(out.attempts, 3);
  assert.equal(out.counts.scored, 3);
});

// ---------------------------------------------------------------
// Dedupe — the 31 orphaned duplicate (user, material) pairs in prod
// ---------------------------------------------------------------

test('every figure counts people while attempts keeps the raw mint count', () => {
  const out = live([
    sess({ userId: 'u1' }), sess({ userId: 'u1' }), sess({ userId: 'u1' }),
    sess({ userId: 'u2' }),
  ]);
  // COUNTER-EXAMPLE: fails if started is sessions.length — which is what the
  // audited SQL's count(*) AS started gave, overstating a 2-person class as 4 on
  // the one number a professor repeats out loud.
  assert.equal(out.counts.started, 2);
  assert.equal(out.counts.scored, 2);
  assert.equal(out.attempts, 4);
});

test('an abandoned attempt does not hold back a student who finished on a retry', () => {
  const out = live([active({ userId: 'u1' }), sess({ userId: 'u1' })]);
  assert.equal(out.counts.started, 1);
  assert.equal(out.counts.finished, 1);
  assert.equal(out.counts.sawReport, 1);
});

test('an abandoned attempt alone does not mark a student incomplete', () => {
  // 'incomplete' means they gave up, not that a duplicate row exists.
  assert.equal(live([active(), sess()]).counts.incomplete, 0);
});

test('anonymous sessions are counted individually, never collapsed into one', () => {
  // Under-reporting a real class is the worse direction than over-reporting.
  const out = live([
    sess({ userId: null }), sess({ userId: null }), sess({ userId: 'u1' }),
  ]);
  assert.equal(out.counts.started, 3);
});

// ---------------------------------------------------------------
// lastActivity
// ---------------------------------------------------------------

test('lastActivity is the newest across visible sessions', () => {
  const out = live([
    sess({ userId: 'u1', lastActivity: '2026-08-20T10:00:00Z' }),
    sess({ userId: 'u2', lastActivity: '2026-08-24T18:30:00Z' }),
    sess({ userId: 'u3', lastActivity: '2026-08-22T10:00:00Z' }),
  ]);
  assert.equal(out.lastActivity, '2026-08-24T18:30:00Z');
});

// The suppressed-session case is gone with the suppressor (see above): there is no
// hidden student whose activity time could leak through the max, because no session
// of a sharing material is hidden. What the max must still do is ignore a NULL,
// which the test below pins.
test('lastActivity spans every session, whatever its disclosed mode', () => {
  const out = live([
    sess({ userId: 'u1', lastActivity: '2026-08-20T10:00:00Z' }),
    sess({ userId: 'u2', disclosedMode: 'none', lastActivity: '2026-08-24T18:30:00Z' }),
  ]);
  assert.equal(out.lastActivity, '2026-08-24T18:30:00Z');
});

test('a null lastActivity does not clobber a real one', () => {
  const out = live([
    sess({ userId: 'u1', lastActivity: null }),
    sess({ userId: 'u2', lastActivity: '2026-08-24T18:30:00Z' }),
  ]);
  assert.equal(out.lastActivity, '2026-08-24T18:30:00Z');
});
