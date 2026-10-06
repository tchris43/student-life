// @covers P2 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for shapeProfReport — the PURE core of the prof-facing report.
//
// REWRITTEN FOR AUTO-REPORT (2026-09-01). The disclosure LADDER is gone: no min
// rule, no student-stored level, no told-nothing suppressor. A session belonging to
// a material that shares at all is reported in full — name and gaps. What this
// file still pins: the 'none' material state, the aggregate math, coverage, the
// misconception cohort gate, and the new constant-visibility contract.
//
// Run: node --test tests/unit/probe-v2-prof-report.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeProfReport, REPORT_MODE_ORDER } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Elasticity', p2: 'Revenue direction', p3: 'Pigouvian tax' };

// A completed session helper. There is no studentShareLevel any more —
// shapeProfReport does not read one, and a dead field in the fixture would suggest
// it does.
function sess(over = {}) {
  return {
    sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report',
    disclosedMode: 'named_gaps',
    principleGaps: [{ principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 40 }],
    profReport: 'Alex stalled at the revenue link.',
    ...over,
  };
}

// THE CLASS CHART WAITS FOR FIVE (ruling #81, 2026-10-05). shapeProfReport now
// withholds `aggregate` below 5 completers. Tests about the MEAN MATH pad the class
// with completers scored on nothing: they count toward the five but add nothing to
// any concept's mean or n, so every number those tests pin is unchanged.
function padToFive(sessions, students = sessions.length) {  // students: distinct people in `sessions`
  const pad = [];
  for (let i = students; i < 5; i++) {
    pad.push({ sessionId: `pad${i}`, studentKey: `pad${i}`, name: `Pad ${i}`, completion: 'complete',
      phase: 'probe_v2_report', disclosedMode: 'named_gaps', principleGaps: [] });
  }
  return [...sessions, ...pad];
}

// REPORT_MODE_ORDER survives only as the shares-anything-at-all check and the
// derivation of the professor-material pin. It is NOT a per-student ladder now.
test('REPORT_MODE_ORDER still carries the four modes', () => {
  assert.deepEqual(REPORT_MODE_ORDER, { none: 0, completion: 1, aggregate_gaps: 2, named_gaps: 3 });
});

// ── F3: mode none ─────────────────────────────────────────────────────
test('mode none → reportsDisabled, nothing else', () => {
  const r = shapeProfReport({ reportMode: 'none', sessions: [sess()], principleLabels: LABELS });
  assert.deepEqual(r, { mode: 'none', reportsDisabled: true });
});

// AUTO-REPORT: a material that shares AT ALL shares fully. 'completion' is no
// longer a reduced view — the mat>=2 / mat>=3 ceilings went with the ladder.
// Counter-example: reinstating `if (mat >= 3)` around the students block turns
// this red.
test('any mode above none → roster AND aggregate AND per-student gaps', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ disclosedMode: 'completion' })], principleLabels: LABELS });
  assert.equal(r.mode, 'completion');
  assert.deepEqual(r.roster, [{ sessionId: 's1', name: 'Alex', status: 'completed' }]);
  assert.ok('aggregate' in r, 'no ceiling withholds the class map any more');
  assert.deepEqual(r.students.map((x) => x.name), ['Alex'], 'nor the named per-student gaps');
});

// ── A4: aggregate (anonymous MEAN score) ──────────────────────────────
test('aggregate_gaps → roster + per-principle MEAN score, and per-student too', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: padToFive([
      sess({ disclosedMode: 'aggregate_gaps' }), // p1=80, p2=40
      sess({ sessionId: 's2', name: 'Bo', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p2', score: 20 }, { principle_id: 'p1', score: 60 }] }),
    ]),
    principleLabels: LABELS,
  });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.meanScore, 70, 'mean of 80 and 60');
  assert.equal(p1.n, 2);
  assert.equal(p1.completerCount, 5, 'two scored + three padding completers');
  // THE OLD FIREWALL IS GONE, and that is the change: 'aggregate_gaps' used to mean
  // "class map, nobody named". There is no anonymous middle rung any more, so a
  // material at this mode reports its learners by name like any other.
  assert.deepEqual(r.students.map((x) => x.name).filter((x) => !x.startsWith('Pad')).sort(), ['Alex', 'Bo']);
});

test('named_gaps → roster + aggregate + per-student scores', () => {
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [sess()], principleLabels: LABELS });
  assert.equal(r.mode, 'named_gaps');
  assert.ok(r.aggregate, 'named mode still has the class map');
  assert.equal(r.students.length, 1);
  assert.equal(r.students[0].name, 'Alex');
  // NARROWED 2026-09-19 (Taylor: "I just want the student scores to be reported.
  // Not necessarily the detail beyond."). The Scorer's prose summary no longer
  // crosses at all; what is left is the coverage figure and the scores.
  assert.equal('gaps' in r.students[0], false, 'the prof-facing prose must not cross');
  assert.deepEqual(r.students[0].coverage, { scanned: 2, total: 3 });
  assert.deepEqual(r.students[0].principleGaps, [
    { principleId: 'p1', label: 'Elasticity', score: 80 },
    { principleId: 'p2', label: 'Revenue direction', score: 40 },
  ]);
});

// ── A6: the min rule — each session capped at the STUDENT's own level ──
// REVISED 2026-08-03: the cap used to be disclosed_mode (what the student was TOLD).
// It is now student_share_level (what the student CHOSE). Same min rule, different
// second operand.
// ══ THE AUTO-REPORT CONTRACT TEST (2026-09-01) ═══════════════════════
// THE INVARIANT: for a material that shares at all, EVERY session is visible at the
// top of the old ladder, and nothing about the session can lower that. This is the
// surface every consumer now relies on -- class-gap-map.html, the completion strip,
// and the professor's per-student view all assume `students` is populated whenever
// `reportsDisabled` is absent.
//
// COUNTER-EXAMPLES (each turns this red):
//   * reinstate the per-session ceiling: eff = Math.min(mat, ...) with a stored level
//   * reinstate the told-nothing suppressor: disclosedMode === 'none' -> invisible
//   * reinstate the mat>=3 guard around the students block
test('CONTRACT: visibility is constant -- no session-level field can reduce it', () => {
  const sessions = [
    sess({ sessionId: 'a', name: 'A' }),
    // Every field that USED to reduce a session's visibility, set to its most
    // restrictive historical value. None may have any effect now.
    sess({ sessionId: 'b', name: 'B', disclosedMode: 'none' }),
    sess({ sessionId: 'c', name: 'C', disclosedMode: 'completion' }),
    sess({ sessionId: 'd', name: 'D', studentShareLevel: 'completion' }),
    sess({ sessionId: 'e', name: 'E', studentShareLevel: null }),
  ];
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions, principleLabels: LABELS });
  assert.deepEqual(r.roster.map((x) => x.name).sort(), ['A', 'B', 'C', 'D', 'E'],
    'every session reaches the roster -- the told-nothing suppressor is gone');
  assert.deepEqual(r.students.map((x) => x.name).sort(), ['A', 'B', 'C', 'D', 'E'],
    'and every session reaches the NAMED per-student gaps');
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').n, 5,
    'and every session feeds the aggregate denominator');
});

// The ONE thing that still withholds everything: the material shares nothing at all.
// That is a learner's own project probe, which has no professor audience -- not a
// rung on a ladder. Counter-example: dropping the mat===0 early return.
test('CONTRACT: a material at none still reports nothing, whatever the sessions hold', () => {
  const r = shapeProfReport({
    reportMode: 'none',
    sessions: [sess({ studentShareLevel: 'named_gaps' })],
    principleLabels: LABELS,
  });
  assert.deepEqual(r, { mode: 'none', reportsDisabled: true });
});

// THE ABANDONED-PROBE CASE, as the spec words it: "started and did not finish, and
// no gap content." Taylor ruled 2026-09-01 that the row IS named -- an unattributable
// ghost row is worse for the professor than a named unfinished one.
//
// It holds STRUCTURALLY, not by a filter: an unscored session simply has no
// profReport and no principleGaps. Counter-example: writing gap content before
// scoring completes would surface it here, which is exactly what this pins.
test('CONTRACT: an unfinished session is named, with no gap content', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({
      sessionId: 'u', name: 'Unfinished', completion: null, phase: 'probe_v2_active',
      principleGaps: null, profReport: null,
    })],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.roster, [{ sessionId: 'u', name: 'Unfinished', status: 'in_progress' }]);
  assert.equal(r.students.length, 1, 'named, so the professor can tell who has not finished');
  assert.equal(r.students[0].name, 'Unfinished');
  assert.equal('gaps' in r.students[0], false, 'and NO gap content');
  assert.deepEqual(r.students[0].principleGaps, [], 'nor any scores');
  assert.deepEqual(r.students[0].coverage, { scanned: 0, total: 3 },
    'zero of three is a fact about the session; an absent field reads as a broken report');
  assert.equal(r.aggregateWithheld.have, 0,
    'an unfinished session contributes nothing to the class map (not even a completer)');
});

// ── statuses (F4 + in-progress + incomplete) ──────────────────────────
test('status mapping: completed / incomplete / pending / in_progress', () => {
  const sessions = [
    sess({ sessionId: 'a', name: 'A', completion: 'complete', phase: 'probe_v2_report' }),
    sess({ sessionId: 'b', name: 'B', completion: 'incomplete', phase: 'probe_v2_incomplete' }),
    sess({ sessionId: 'c', name: 'C', completion: null, phase: 'probe_v2_scoring' }),
    sess({ sessionId: 'd', name: 'D', completion: null, phase: 'probe_v2_active' }),
  ];
  const r = shapeProfReport({ reportMode: 'completion', sessions: sessions.map((s) => ({ ...s, disclosedMode: 'completion' })), principleLabels: LABELS });
  assert.deepEqual(Object.fromEntries(r.roster.map((x) => [x.name, x.status])), { A: 'completed', B: 'incomplete', C: 'pending', D: 'in_progress' });
});

// ── F2: empty ─────────────────────────────────────────────────────────
test('F2: no sessions → empty roster; aggregate all-null with n=0', () => {
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions: [], principleLabels: LABELS });
  assert.deepEqual(r.roster, []);
  assert.ok(r.aggregate.every((a) => a.meanScore === null && a.n === 0));
});

// ── completers-only denominator ───────────────────────────────────────
test('aggregate denominator = completers only — an incomplete session contributes no score', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: padToFive([
      sess({ sessionId: 'done', disclosedMode: 'aggregate_gaps', completion: 'complete', principleGaps: [{ principle_id: 'p1', score: 55 }] }),
      sess({ sessionId: 'inc', disclosedMode: 'aggregate_gaps', completion: 'incomplete', phase: 'probe_v2_incomplete', principleGaps: [{ principle_id: 'p1', score: 10 }] }),
    ]).concat([{ sessionId: 'pad-extra', studentKey: 'pad-extra', name: 'Pad x', completion: 'complete', phase: 'probe_v2_report', principleGaps: [] }]),
    principleLabels: LABELS,
  });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'only the 1 completer is counted');
  assert.equal(p1.meanScore, 55, "the incomplete session's score is excluded");
});

// ── unprobed principle → absent → null mean (not zero) ─────────────────
// The numeric model has no 'not_probed' entry: a principle a session wasn't scored
// on is simply omitted. Its mean is null over 0 entries, never a misleading 0.
test('a principle nobody was scored on → meanScore null, n 0 (never a false 0)', () => {
  const sessions = [
    sess({ sessionId: 'a', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 70 }] }),
    sess({ sessionId: 'b', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 50 }] }),
  ];
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions: padToFive(sessions), principleLabels: LABELS });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  const p2 = r.aggregate.find((a) => a.principleId === 'p2');
  assert.equal(p1.meanScore, 60);
  assert.equal(p1.n, 2);
  assert.equal(p2.meanScore, null, 'nobody scored on p2 → null, not 0');
  assert.equal(p2.n, 0);
});

// ── transition-safety: mixed old {status} + new {score} rows ───────────
// Care item: pre-batch-3 rows hold {status} (no numeric score). The mean must skip
// them, never NaN. Counter-example: a mean that includes undefined → NaN meanScore.
test('transition-safe: old {status} rows are skipped; mean over numeric entries only', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: padToFive([
      sess({ sessionId: 'old', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', status: 'gap' }] }),
      sess({ sessionId: 'new', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 90 }] }),
    ]),
    principleLabels: LABELS,
  });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.meanScore, 90, 'old {status} row skipped → mean over the one numeric entry');
  assert.equal(p1.n, 1, 'only the scored (new) completer counts');
});

// ── F8: no suppression ────────────────────────────────────────────────
test('F8: a 2-person class in named_gaps shows both students (no suppression)', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ sessionId: 'a', name: 'A' }), sess({ sessionId: 'b', name: 'B' })],
    principleLabels: LABELS,
  });
  assert.equal(r.students.length, 2);
});

// ── F9: unknown principle id ──────────────────────────────────────────
test('F9: a score on an unknown principle id is ignored (no phantom concept)', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [{ principle_id: 'p1', score: 65 }, { principle_id: 'GHOST', score: 10 }] })],
    principleLabels: LABELS,
  });
  assert.ok(!r.aggregate.some((a) => a.principleId === 'GHOST'));
  assert.ok(!r.students[0].principleGaps.some((g) => g.principleId === 'GHOST'));
  assert.equal(r.students[0].principleGaps.length, 1);
});

// ── name fallback ─────────────────────────────────────────────────────
test('null name falls back to Anonymous', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ name: null, disclosedMode: 'completion' })], principleLabels: LABELS });
  assert.equal(r.roster[0].name, 'Anonymous');
});

// ══ THE STUDENT OPT-IN CONTRACT IS DELETED (auto-report, 2026-09-01) ══
//
// Every test that stood here asserted the ladder: never-answered degrades to
// completion, a professor's bump cannot escalate a student, a student may raise or
// lower, revocation is retroactive, the professor's ceiling still caps. All of them
// described `sessions.student_share_level`, which no longer gates anything.
//
// THE ONE THAT MATTERED MOST, said out loud rather than deleted quietly:
// "CONTRACT: lowering the share level retroactively clears the prof view." Taylor
// ruled 2026-09-01 that the revocation model is gone. Privacy policy §7 now states
// the opposite in the learner's own words -- once results reach the professor they
// cannot be un-told -- and the learner's real out is the §2.3 alternative
// assignment, taken INSTEAD of using Summit. Do not reintroduce a revocation test
// without re-ruling the consent model; a passing test here would mean the product
// grew back a promise the policy says it does not make.
//
// What replaced them is the constant-visibility contract further up this file.

// ── Coverage denominator (2026-08-20) ─────────────────────────────────
// A Gap-Finder scans a SUBSET of the hierarchy — 8 of 31 on the live "Interview
// Prep" material — and the lecture score is a mean over only what it probed. The
// prof report never said so: it handed over a score and a teaching list with the
// denominator invisible. Taylor ruled 2026-08-20 that the line is COMPUTED here
// rather than asked of the Scorer, because the Scorer's own arithmetic was wrong
// on the live report (8 scored + 22 listed unprobed = 30, on a 31-concept map).
//
// Read-time on purpose: it repairs every already-scored session, not just future
// ones. Plain text on purpose: the only consumer renders via textContent
// (public/class-gap-map.html:532), so markdown would surface as literal asterisks.
test('coverage crosses as data: probed of total', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess()],                       // probes p1, p2 — of p1/p2/p3
    principleLabels: LABELS,
  });
  assert.deepEqual(r.students[0].coverage, { scanned: 2, total: 3 });
});

test('coverage at full coverage leaves nothing unscanned', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [
      { principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 40 }, { principle_id: 'p3', score: 60 },
    ] })],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.students[0].coverage, { scanned: 3, total: 3 });
});

// The numerator must be the KNOWN gaps, not the raw array — a Scorer that drifts
// and emits a phantom id would otherwise inflate coverage toward "all covered",
// which is the exact direction that hides the problem this figure exists to show.
test('a phantom principle_id does not inflate the numerator', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [
      { principle_id: 'p1', score: 80 }, { principle_id: 'ghost', score: 99 },
    ] })],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.students[0].coverage, { scanned: 1, total: 3 });
});

// No hierarchy = no denominator = no opinion. Same null-is-load-bearing rule as
// deriveGapfinderTargetAreas: never invent a total to divide by. The client keys
// its coverage line on a truthy `total`, so 0 renders nothing rather than "0 of 0".
test('empty principleLabels → a zero total, and no invented denominator', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess()],
    principleLabels: {},
  });
  assert.deepEqual(r.students[0].coverage, { scanned: 0, total: 0 });
});

// NEGATIVE case, rewritten for the narrowed contract. class-gap-map.html used to
// show "No gap detail recorded" when `gaps` was falsy AND there were no scores; it
// now keys that fallback on the scores alone, because there is no prose left to key
// on. A student with neither must still shape into a clean row.
test('a student with neither report nor scores still shapes cleanly', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ profReport: null, principleGaps: [] })],
    principleLabels: LABELS,
  });
  assert.equal('gaps' in r.students[0], false);
  assert.deepEqual(r.students[0].principleGaps, []);
  assert.deepEqual(r.students[0].coverage, { scanned: 0, total: 3 });
});

// ══════════════════════════════════════════════════════════════════════
// AGGREGATE MISCONCEPTIONS (walk 2026-08-26, blocker 7 — spec A12/F11)
//
// Taylor: "It is cool to see these principles, but it would also be helpful to
// actually see the specific misconceptions that the class has if they opt in to
// share." Ruled 2026-08-26: aggregate_gaps rung, label only, minimum 2 students.
//
// These are CONSENT tests. Every one of them is the promise made to a learner in
// the aggregate_gaps disclosure notice, written as a check.
// ══════════════════════════════════════════════════════════════════════

const { MIN_MISCONCEPTION_COHORT } = require('../../lib/probe-v2.js');

// A card as the matcher actually writes it — a clean paraphrase label ON TOP of
// verbatim learner prose in `quote`, `explanation` and `belief`. The shape is
// copied from prod (24 of 25 misconception cards carry a quote).
function card(principleId, label, over = {}) {
  return {
    kind: 'misconception',
    principle_id: principleId,
    label,
    belief: 'You said "the same work over and over again" is what makes it DP.',
    explanation: 'You said "the same work over and over again" — but repetition alone is not enough.',
    quote: 'the same work over and over again',
    quote_turn: '4021',
    ...over,
  };
}

const agg = (sessions, extra = {}) => shapeProfReport({
  reportMode: 'aggregate_gaps', sessions, principleLabels: LABELS, includeMisconceptions: true, ...extra,
});

// A completer who shared at aggregate level, holding the given cards.
const holder = (cards, over = {}) => sess({
  completion: 'complete', disclosedMode: 'aggregate_gaps', studentShareLevel: 'aggregate_gaps', cards, ...over,
});

// Sharing completers who missed NOTHING. Present only to lift the cohort over
// MIN_MISCONCEPTION_CLASS_SIZE so a test about the per-concept floor is not
// silently answered by the cohort gate instead. The gate has its own tests below.
const filler = (n = 3) => Array.from({ length: n }, (_, i) => holder([], { sessionId: 'fill' + i }));

test('aggregate misconceptions: a concept two students missed is reported, with its beliefs', () => {
  const r = agg([
    holder([card('p1', 'Recursive Fibonacci is O(n)')], { sessionId: 'a' }),
    holder([card('p1', 'One index is enough to key the memo')], { sessionId: 'b' }),
    ...filler(),
  ]);
  assert.equal(r.misconceptions.length, 1);
  assert.equal(r.misconceptions[0].principleId, 'p1');
  assert.equal(r.misconceptions[0].studentCount, 2);
  assert.deepEqual(r.misconceptions[0].beliefs,
    ['One index is enough to key the memo', 'Recursive Fibonacci is O(n)']);
});

// THE PRIVACY FLOOR. One student's belief, unpooled, is very nearly a name in a
// small class — F8's no-suppression rule was ruled about SCORES and is
// deliberately not inherited here.
// Counter-example: change the `< MIN_MISCONCEPTION_COHORT` guard to `< 1` → red.
test('aggregate misconceptions: ONE student is below the floor and is suppressed entirely', () => {
  const r = agg([holder([card('p1', 'Recursive Fibonacci is O(n)')], { sessionId: 'a' })]);
  assert.deepEqual(r.misconceptions, []);
  assert.equal(r.misconceptionFloor, MIN_MISCONCEPTION_COHORT);
});

// THE FIELD FIREWALL — the single most load-bearing test here. Verbatim learner
// prose lives on every card and NONE of it may cross at an anonymous rung.
// Counter-example: spread `...c` into the belief entry instead of taking `label` → red.
test('aggregate misconceptions: NO verbatim learner text crosses — label only', () => {
  const r = agg([
    holder([card('p1', 'Recursive Fibonacci is O(n)')], { sessionId: 'a' }),
    holder([card('p1', 'Repeated work alone triggers DP')], { sessionId: 'b' }),
    ...filler(),
  ]);
  const blob = JSON.stringify(r.misconceptions);
  assert.ok(!blob.includes('the same work over and over again'), 'no verbatim quote');
  assert.ok(!blob.includes('You said'), 'no second-person belief written for the learner');
  assert.ok(!blob.includes('4021'), 'no transcript turn id');
  for (const m of r.misconceptions) {
    assert.deepEqual(Object.keys(m).sort(), ['beliefs', 'label', 'principleId', 'studentCount']);
  }
});

// Source order is completer order is roster order. Unsorted, a professor could line
// the two lists up and re-attribute a belief to a student.
// Counter-example: drop the `.sort()` on beliefs → red.
test('aggregate misconceptions: beliefs are SORTED, not in student order', () => {
  const r = agg([
    holder([card('p1', 'zzz belief')], { sessionId: 'a' }),
    holder([card('p1', 'aaa belief')], { sessionId: 'b' }),
    ...filler(),
  ]);
  assert.deepEqual(r.misconceptions[0].beliefs, ['aaa belief', 'zzz belief']);
});

// A student below the aggregate rung is not in the cohort — the same ladder that
// governs the mean scores governs the beliefs, or the two halves of one map
// disagree about who is in the class.
test('aggregate misconceptions: a completion-only student contributes nothing', () => {
  const r = agg([
    holder([card('p1', 'Recursive Fibonacci is O(n)')], { sessionId: 'a' }),
    holder([card('p1', 'Repeated work alone triggers DP')], { sessionId: 'b', studentShareLevel: 'completion' }),
  ]);
  assert.deepEqual(r.misconceptions, [], 'only one qualifying student left → below the floor');
});

// disclosed_mode 'none' outranks everything, here as everywhere.
test('aggregate misconceptions: a told-nothing student is invisible even at the floor', () => {
  const r = agg([
    holder([card('p1', 'a belief')], { sessionId: 'a' }),
    holder([card('p1', 'b belief')], { sessionId: 'b', disclosedMode: 'none' }),
  ]);
  assert.deepEqual(r.misconceptions, []);
});

// Only completers. An in-flight student's half-formed cards are not class data.
test('aggregate misconceptions: an unfinished student is not in the cohort', () => {
  const r = agg([
    holder([card('p1', 'a belief')], { sessionId: 'a' }),
    holder([card('p1', 'b belief')], { sessionId: 'b', completion: null, phase: 'probe_v2_active' }),
  ]);
  assert.deepEqual(r.misconceptions, []);
});

// F9 parity: a matcher that drifts must never invent a concept the material lacks.
test('aggregate misconceptions: a card on an unknown principle is dropped', () => {
  const r = agg([
    holder([card('ghost', 'a belief'), card('p1', 'real belief one')], { sessionId: 'a' }),
    holder([card('ghost', 'b belief'), card('p1', 'real belief two')], { sessionId: 'b' }),
    ...filler(),
  ]);
  assert.deepEqual(r.misconceptions.map((m) => m.principleId), ['p1']);
});

// Only kind==='misconception'. 'held'/'gap'/'unprobed' rows describe an ABSENCE,
// not a belief — reporting them as beliefs the class holds would be a false claim.
test('aggregate misconceptions: held / gap / unprobed cards are not beliefs', () => {
  const notBeliefs = [
    card('p1', 'x', { kind: 'held' }), card('p1', 'y', { kind: 'gap' }), card('p1', 'z', { kind: 'unprobed' }),
  ];
  const r = agg([
    holder(notBeliefs, { sessionId: 'a' }),
    holder(notBeliefs, { sessionId: 'b' }),
  ]);
  assert.deepEqual(r.misconceptions, []);
});

// DARK BY DEFAULT. Without the flag the response must be byte-identical to today's.
// Counter-example: default `includeMisconceptions` to true → red.
test('aggregate misconceptions: absent entirely unless explicitly included', () => {
  const sessions = [
    holder([card('p1', 'a belief')], { sessionId: 'a' }),
    holder([card('p1', 'b belief')], { sessionId: 'b' }),
  ];
  const off = shapeProfReport({ reportMode: 'aggregate_gaps', sessions, principleLabels: LABELS });
  assert.equal('misconceptions' in off, false);
  assert.equal('misconceptionFloor' in off, false);
});

// AUTO-REPORT: 'completion' is no longer a reduced rung, so the misconception block
// rides it like any other sharing mode. The gate that matters here is the COHORT
// SIZE, tested below and unchanged -- it is a separate promise (a small class must
// not let "someone believes X" be read as "you believe X"), not part of the removed
// ladder. Counter-example: dropping MIN_MISCONCEPTION_CLASS_SIZE turns the gate
// tests below red, which is the check that actually protects a learner now.
test('aggregate misconceptions: present at any sharing mode, cohort permitting', () => {
  const r = shapeProfReport({
    reportMode: 'completion', includeMisconceptions: true, principleLabels: LABELS,
    sessions: [
      holder([card('p1', 'a belief')], { sessionId: 'a', disclosedMode: 'completion' }),
      holder([card('p1', 'b belief')], { sessionId: 'b', disclosedMode: 'completion' }),
    ],
  });
  assert.equal('misconceptions' in r, true, 'the mode no longer withholds it');
  assert.deepEqual(r.misconceptions, [], 'but a 2-student cohort is still below the floor');
  assert.equal(r.misconceptionsWithheld.reason, 'cohort_too_small');
});

// A cohort that clears the floor but whose cards carry no usable label says nothing.
test('aggregate misconceptions: a concept with no label text is omitted, not shown blank', () => {
  const r = agg([
    holder([card('p1', '   ')], { sessionId: 'a' }),
    holder([card('p1', null)], { sessionId: 'b' }),
  ]);
  assert.deepEqual(r.misconceptions, []);
});

// A session that never got cards (flag was off, matcher died) must not throw.
test('aggregate misconceptions: null / non-array cards are tolerated', () => {
  const r = agg([
    holder(null, { sessionId: 'a' }), holder(undefined, { sessionId: 'b' }),
    holder('nonsense', { sessionId: 'c' }), holder([null, 42], { sessionId: 'd' }),
  ]);
  assert.deepEqual(r.misconceptions, []);
});

// Most-missed first — the concept a professor should spend Thursday on.
test('aggregate misconceptions: ordered by how many students missed the concept', () => {
  const r = agg([
    holder([card('p1', 'one'), card('p2', 'alpha')], { sessionId: 'a' }),
    holder([card('p1', 'two'), card('p2', 'beta')], { sessionId: 'b' }),
    holder([card('p2', 'gamma')], { sessionId: 'c' }),
    ...filler(2),
  ]);
  assert.deepEqual(r.misconceptions.map((m) => [m.principleId, m.studentCount]), [['p2', 3], ['p1', 2]]);
});

// One student holding two cards on the same concept is ONE student. A per-card
// count would clear the floor with a single learner behind it — the exact
// re-identification the floor exists to prevent.
// Counter-example: count cards instead of students → red.
test('aggregate misconceptions: the count is STUDENTS, never cards', () => {
  const r = agg([holder([card('p1', 'one'), card('p1', 'two')], { sessionId: 'a' })]);
  assert.deepEqual(r.misconceptions, [], 'two cards, one student → still below the floor');
});

// ══════════════════════════════════════════════════════════════════════
// THE COHORT GATE (intent-check finding 2026-08-26, ruled the same day)
//
// MIN_MISCONCEPTION_COHORT alone protects a class of thirty and does nothing for a
// class of three: the roster ships in the SAME response, by name, so "2 students
// missed this" beside a two-person roster names both of them. These pin the second,
// independent gate — the pool must be big enough to hide in.
// ══════════════════════════════════════════════════════════════════════

const { MIN_MISCONCEPTION_CLASS_SIZE } = require('../../lib/probe-v2.js');

// N students who all share at aggregate level and all missed p1.
const cohortOf = (n) => Array.from({ length: n }, (_, i) =>
  holder([card('p1', 'belief ' + i)], { sessionId: 's' + i }));

// THE FINDING, as a test. Two students out of two is not anonymous.
// Counter-example (proven red 2026-08-26): delete the completerCount guard → red.
test('cohort gate: a two-person class gets NO beliefs, however many missed the concept', () => {
  const r = agg(cohortOf(2));
  assert.deepEqual(r.misconceptions, []);
  assert.deepEqual(r.misconceptionsWithheld, { reason: 'cohort_too_small', need: MIN_MISCONCEPTION_CLASS_SIZE, have: 2 });
});

test('cohort gate: withheld at one student below the line, released at the line', () => {
  const below = agg(cohortOf(MIN_MISCONCEPTION_CLASS_SIZE - 1));
  assert.deepEqual(below.misconceptions, [], 'one short → nothing');
  assert.equal(below.misconceptionsWithheld.have, MIN_MISCONCEPTION_CLASS_SIZE - 1);

  const at = agg(cohortOf(MIN_MISCONCEPTION_CLASS_SIZE));
  assert.equal(at.misconceptions.length, 1, 'at the line → released');
  assert.equal(at.misconceptions[0].studentCount, MIN_MISCONCEPTION_CLASS_SIZE);
  assert.equal('misconceptionsWithheld' in at, false, 'and no withheld marker once released');
});

// THE DENOMINATOR IS THE WHOLE SHARING COHORT, not the students who missed it.
// A large class where only 2 people held a belief must still show it — that is the
// case the feature exists for.
test('cohort gate: counts everyone who shared, not everyone who missed', () => {
  const missed = [holder([card('p1', 'x')], { sessionId: 'a' }), holder([card('p1', 'y')], { sessionId: 'b' })];
  const clean = Array.from({ length: 4 }, (_, i) => holder([], { sessionId: 'c' + i }));
  const r = agg([...missed, ...clean]);
  assert.equal(r.misconceptions.length, 1, '6 sharing completers clears the gate');
  assert.equal(r.misconceptions[0].studentCount, 2, 'and only the 2 who missed it are counted');
});

// AUTO-REPORT: there is no opt-in, so every COMPLETER is in the pool. The
// denominator is completion and nothing else -- an unfinished session still cannot
// prop a small class over the gate, which is the half of this test that survives.
// Counter-example: counting `visible` instead of `completers` → red.
test('cohort gate: unfinished students do not count toward the pool', () => {
  const r = agg([
    ...cohortOf(3),
    ...Array.from({ length: 4 }, (_, i) => holder([card('p1', 'z' + i)], {
      sessionId: 'n' + i, completion: null, phase: 'probe_v2_active',
    })),
  ]);
  assert.deepEqual(r.misconceptions, [], '7 sessions but only 3 completed → still withheld');
  assert.equal(r.misconceptionsWithheld.have, 3);
});

// The withheld marker must never carry the suppressed data — the whole point is
// that it did not leave the shaper.
test('cohort gate: the withheld marker carries no beliefs', () => {
  const r = agg(cohortOf(2));
  const blob = JSON.stringify(r.misconceptionsWithheld);
  assert.ok(!blob.includes('belief'), 'no suppressed belief text rides along');
  assert.deepEqual(Object.keys(r.misconceptionsWithheld).sort(), ['have', 'need', 'reason']);
});

// RE-RULED 2026-10-05 (ruling #81, "both should wait for 5"): the class chart's
// means now wait for 5 too — F8 no longer holds for the class chart. The roster
// (and each student's own scores) still shows in a small class.
test('cohort gate: a small class withholds the class chart too, but keeps the roster', () => {
  const r = agg(cohortOf(2));
  assert.deepEqual(r.aggregate, []);
  assert.deepEqual(r.aggregateWithheld, { reason: 'cohort_too_small', need: 5, have: 2 });
  assert.equal(r.roster.length, 2);
});

// ══════════════════════════════════════════════════════════════════════
// ONE STUDENT = ONE ROW (2026-08-26). shapeProfReport counted SESSIONS end to
// end, so a learner who re-took a scan appeared once per attempt: N roster rows,
// N in completerCount (the mean's denominator), and N toward the misconception
// cohort gate. Measured in prod on material a440311c — ONE student, NINE complete
// sessions at named_gaps, which clears the 5-student "crowd to hide in" gate by
// itself. Taylor ruled 2026-08-26: dedupe by student, keep the LATEST attempt,
// matching the ruling shapeCompletionCounts already implements.
//
// studentKey is an OPAQUE per-report key minted in db.js, never the user_id --
// identity still does not reach this function. A session WITHOUT one (legacy
// caller, anonymous mint) is never collapsed: under-reporting a real class is the
// worse direction, same call shapeCompletionCounts documents.
// ══════════════════════════════════════════════════════════════════════

// Two attempts by the same student, oldest first.
const attempt = (key, n, over = {}) => sess({
  studentKey: key, sessionId: `${key}-a${n}`, createdAt: `2026-08-0${n}T00:00:00Z`, ...over,
});

test('dedupe: nine attempts by one student are ONE roster row', () => {
  const nine = Array.from({ length: 9 }, (_, i) => attempt('stu1', i + 1));
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: nine, principleLabels: LABELS });
  assert.equal(r.roster.length, 1, 'one student, one row');
  assert.equal(r.students.length, 1, 'and one named-gaps entry');
});

test('dedupe: completerCount counts students, not attempts', () => {
  const nine = Array.from({ length: 9 }, (_, i) => attempt('stu1', i + 1));
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: nine, principleLabels: LABELS });
  assert.equal(r.aggregateWithheld.have, 1, 'one student, not nine (the class chart counts people)');
  const padded = shapeProfReport({ reportMode: 'named_gaps', sessions: padToFive(nine, 1), principleLabels: LABELS });
  assert.equal(padded.aggregate.find((a) => a.principleId === 'p1').n, 1, 'the mean is over one student');
});

// THE PRIVACY ONE. The gate exists so a professor cannot read a small class's
// beliefs back to an individual. Counting sessions let one person be the crowd.
test('dedupe: one student with nine attempts does NOT clear the 5-student cohort gate', () => {
  const nine = Array.from({ length: 9 }, (_, i) => attempt('stu1', i + 1, {
    disclosedMode: 'aggregate_gaps', studentShareLevel: 'aggregate_gaps', cards: [card('p1', 'DP is just repetition')],
  }));
  const r = agg(nine);
  assert.deepEqual(r.misconceptions, [], 'nothing crosses');
  assert.equal(r.misconceptionsWithheld.reason, 'cohort_too_small');
  assert.equal(r.misconceptionsWithheld.have, 1, 'the class is one person, not nine');
});

test('dedupe: the LATEST attempt is the one shown', () => {
  const older = attempt('stu1', 1, { profReport: 'OLD narrative', principleGaps: [{ principle_id: 'p1', score: 10 }] });
  const newer = attempt('stu1', 2, { profReport: 'NEW narrative', principleGaps: [{ principle_id: 'p1', score: 90 }] });
  // Passed oldest-last on purpose: the pick must come from createdAt, not array order.
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: padToFive([newer, older], 1), principleLabels: LABELS });
  assert.equal(r.students[0].sessionId, 'stu1-a2');
  // The prose narrative no longer crosses (2026-09-19), so the LATEST-attempt pick
  // is pinned on the score instead -- which is the field a professor now reads.
  assert.equal(JSON.stringify(r.students[0]).includes('narrative'), false);
  assert.deepEqual(r.students[0].principleGaps, [{ principleId: 'p1', label: 'Elasticity', score: 90 }]);
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').meanScore, 90, 'the old score is not averaged in');
});

test('dedupe: a completed attempt outranks a later abandoned one', () => {
  const done = attempt('stu1', 1, { completion: 'complete' });
  const quit = attempt('stu1', 2, { completion: null, phase: 'probe_v2_active' });
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [done, quit], principleLabels: LABELS });
  assert.equal(r.roster.length, 1);
  assert.equal(r.roster[0].status, 'completed', 'the student finished; a later restart does not un-finish them');
});

// NEGATIVE — the over-collapse direction. Five real students must still be five.
test('dedupe: five distinct students still clear the gate', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((k) => attempt(k, 1, {
    disclosedMode: 'aggregate_gaps', studentShareLevel: 'aggregate_gaps', cards: [card('p1', 'DP is just repetition')],
  }));
  const r = agg(five);
  assert.equal(r.roster.length, 5);
  assert.equal(r.misconceptions.length, 1, 'a real cohort is not suppressed');
  assert.equal(r.misconceptions[0].studentCount, 5);
});

// Legacy/anonymous rows carry no key and must NOT be folded into one phantom learner.
test('dedupe: sessions with no studentKey are never collapsed', () => {
  const anon = [sess({ sessionId: 'x1' }), sess({ sessionId: 'x2' }), sess({ sessionId: 'x3' })];
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: anon, principleLabels: LABELS });
  assert.equal(r.roster.length, 3, 'three unkeyed rows stay three');
});

// The roster had no documented sort before the dedupe, and the UI renders it as
// given. COUNTER-EXAMPLE (proven red 2026-08-26): return
// `[...winnerFor.values(), ...loose]` from _latestPerStudent and the unkeyed row
// jumps to the end, silently reordering what a professor sees.
test('dedupe: input order is preserved, keyed and unkeyed alike', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [attempt('a', 1), sess({ sessionId: 'anon' }), attempt('b', 1), attempt('a', 2)],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.roster.map((x) => x.sessionId), ['a-a2', 'anon', 'b-a1'],
    'student a holds their FIRST slot, showing their LATEST attempt');
});
