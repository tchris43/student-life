// Unit tests for shapeProfReport — the PURE core of the prof-facing report: the
// disclosure ladder (min rule), the firewall (no student attached to a score below
// named mode), the aggregate math (per-principle MEAN score, batch 3), and the
// failure/edge cases. No DB, no server.
//
// Run: node --test tests/unit/probe-v2-prof-report.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeProfReport, REPORT_MODE_ORDER } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Elasticity', p2: 'Revenue direction', p3: 'Pigouvian tax' };

// A completed session helper. principleGaps now carries per-principle SCORES 0-100.
// studentShareLevel (migration 064) defaults to a fully opted-in student, so the
// pre-existing ladder/firewall/aggregate tests below keep exercising what they were
// written to exercise. The opt-in contract itself is tested in its own block at the
// bottom, where the field is set explicitly every time.
function sess(over = {}) {
  return {
    sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report',
    disclosedMode: 'named_gaps',
    studentShareLevel: 'named_gaps',
    principleGaps: [{ principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 40 }],
    profReport: 'Alex stalled at the revenue link.',
    ...over,
  };
}

test('REPORT_MODE_ORDER is the 0..3 ladder', () => {
  assert.deepEqual(REPORT_MODE_ORDER, { none: 0, completion: 1, aggregate_gaps: 2, named_gaps: 3 });
});

// ── F3: mode none ─────────────────────────────────────────────────────
test('mode none → reportsDisabled, nothing else', () => {
  const r = shapeProfReport({ reportMode: 'none', sessions: [sess()], principleLabels: LABELS });
  assert.deepEqual(r, { mode: 'none', reportsDisabled: true });
});

// ── A3: completion only ───────────────────────────────────────────────
test('completion mode → roster only, no aggregate/students', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ disclosedMode: 'completion' })], principleLabels: LABELS });
  assert.equal(r.mode, 'completion');
  assert.deepEqual(r.roster, [{ sessionId: 's1', name: 'Alex', status: 'completed' }]);
  assert.ok(!('aggregate' in r), 'no aggregate at completion');
  assert.ok(!('students' in r), 'no per-student scores at completion');
});

// ── A4: aggregate (anonymous MEAN score) ──────────────────────────────
test('aggregate_gaps → roster + per-principle MEAN score, NEVER per-student (firewall)', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [
      sess({ disclosedMode: 'aggregate_gaps' }), // p1=80, p2=40
      sess({ sessionId: 's2', name: 'Bo', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p2', score: 20 }, { principle_id: 'p1', score: 60 }] }),
    ],
    principleLabels: LABELS,
  });
  assert.equal(r.mode, 'aggregate_gaps');
  assert.equal(r.roster.length, 2);
  assert.ok(!('students' in r), 'FIREWALL: no per-student scores in anonymous mode');
  const byId = Object.fromEntries(r.aggregate.map((a) => [a.principleId, a]));
  assert.equal(byId.p1.meanScore, 70, 'p1 mean = (80+60)/2');
  assert.equal(byId.p2.meanScore, 30, 'p2 mean = (40+20)/2');
  assert.equal(byId.p3.meanScore, null, 'a principle nobody was scored on → null (still shown)');
  assert.equal(byId.p1.n, 2, 'n = completers scored on this principle');
  assert.equal(byId.p3.n, 0);
  assert.equal(byId.p1.completerCount, 2, 'completerCount = total completers');
});

// ── A5: named scores ──────────────────────────────────────────────────
test('named_gaps → roster + aggregate + per-student scores', () => {
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [sess()], principleLabels: LABELS });
  assert.equal(r.mode, 'named_gaps');
  assert.ok(r.aggregate, 'named mode still has the class map');
  assert.equal(r.students.length, 1);
  assert.equal(r.students[0].name, 'Alex');
  // The Scorer's text now rides under a computed coverage header (see the coverage
  // block at the bottom); this test is about the named-mode SHAPE, so it pins that
  // the report survives, not the exact string.
  assert.ok(r.students[0].gaps.endsWith('Alex stalled at the revenue link.'));
  assert.deepEqual(r.students[0].principleGaps, [
    { principleId: 'p1', label: 'Elasticity', score: 80 },
    { principleId: 'p2', label: 'Revenue direction', score: 40 },
  ]);
});

// ── A6: the min rule — each session capped at the STUDENT's own level ──
// REVISED 2026-08-03: the cap used to be disclosed_mode (what the student was TOLD).
// It is now student_share_level (what the student CHOSE). Same min rule, different
// second operand.
test('A6: material named_gaps, but a student who opted in only at completion → in roster, NOT in scores/aggregate', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [
      sess({ sessionId: 'full', name: 'Full', studentShareLevel: 'named_gaps' }),
      sess({ sessionId: 'comp', name: 'Comp', studentShareLevel: 'completion', principleGaps: [{ principle_id: 'p1', score: 30 }] }),
    ],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.roster.map((x) => x.name).sort(), ['Comp', 'Full']);
  assert.deepEqual(r.students.map((x) => x.name), ['Full']);
  // the completion-only student's scores do NOT feed the aggregate (eff<2)
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'only the fully opted-in completer counts toward the aggregate');
  assert.equal(p1.meanScore, 80, "Comp's score excluded → mean = Full's 80");
});

test('min rule other direction: material completion, student opted in at named → only completion shown (no leak from over-opt-in)', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ studentShareLevel: 'named_gaps' })], principleLabels: LABELS });
  assert.ok(!('students' in r) && !('aggregate' in r), 'viewing at completion shows only completion');
  assert.equal(r.roster[0].status, 'completed');
});

// The one job disclosed_mode still does, and why it stays write-once. A student who
// probed while the material shared NOTHING was told nothing would reach their prof;
// a later report_mode bump must not reach back and break that promise — not even to
// surface their completion.
// Counter-example: dropping the disclosedMode===none early return → this student
// appears in the roster the moment the prof raises their level.
test('told-nothing → session invisible entirely, even though completion is normally a floor', () => {
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [sess({ disclosedMode: 'none' })], principleLabels: LABELS });
  assert.equal(r.roster.length, 0);
});

test('told-nothing suppressor outranks even an explicit opt-in on that session', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ disclosedMode: 'none', studentShareLevel: 'named_gaps' })],
    principleLabels: LABELS,
  });
  assert.equal(r.roster.length, 0, 'the promise made at probe start wins');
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
    sessions: [
      sess({ sessionId: 'done', disclosedMode: 'aggregate_gaps', completion: 'complete', principleGaps: [{ principle_id: 'p1', score: 55 }] }),
      sess({ sessionId: 'inc', disclosedMode: 'aggregate_gaps', completion: 'incomplete', phase: 'probe_v2_incomplete', principleGaps: [{ principle_id: 'p1', score: 10 }] }),
    ],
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
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions, principleLabels: LABELS });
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
    sessions: [
      sess({ sessionId: 'old', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', status: 'gap' }] }),
      sess({ sessionId: 'new', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 90 }] }),
    ],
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

// ══ Student opt-in contract (migration 064, spec § Consent) ═══════════
// Taylor ruled 2026-08-03. Completion is the FLOOR — always visible when the prof
// configured above "nothing". Everything above it needs the student's own stored
// level, which they may raise OR lower at any time.

test('OPT-IN: never answered (null) → completion only, even at material named_gaps', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ studentShareLevel: null })],
    principleLabels: LABELS,
  });
  assert.equal(r.roster.length, 1, 'completion is the floor — silence still shows completion');
  assert.equal(r.roster[0].status, 'completed');
  assert.deepEqual(r.students, [], 'no per-student scores without an opt-in');
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 0, 'and no contribution to the anonymous class map either');
  assert.equal(p1.meanScore, null);
});

// THE load-bearing one. Storing the concrete level rather than a boolean is what
// makes this hold: a student who agreed to ANONYMOUS must not become NAMED because
// the professor later raised their own setting.
// Counter-example: storing the opt-in as a boolean "yes" meaning "whatever the prof
// configured" → this student appears by name the instant the prof bumps.
test('OPT-IN: a prof raising their level does NOT escalate a student who opted in lower', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',                                  // prof bumped up later
    sessions: [sess({ studentShareLevel: 'aggregate_gaps' })], // student agreed to anonymous
    principleLabels: LABELS,
  });
  assert.deepEqual(r.students, [], 'FIREWALL: not named — they only agreed to anonymous');
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'but they DO still feed the anonymous class map they agreed to');
  assert.equal(p1.meanScore, 80);
});

// Fork 1 as Taylor ruled it: raising later is allowed. The student was told
// "completion only" at probe start and afterwards chose to share everything —
// disclosed_mode does not cap them (it is provenance, not the gate).
test('OPT-IN: a student may raise ABOVE what they were told at probe start', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ disclosedMode: 'completion', studentShareLevel: 'named_gaps' })],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.students.map((x) => x.name), ['Alex']);
});

test('OPT-IN: a student may lower again — the prof view follows immediately', () => {
  const opted = sess({ studentShareLevel: 'named_gaps' });
  const lowered = sess({ studentShareLevel: 'completion' });
  assert.equal(shapeProfReport({ reportMode: 'named_gaps', sessions: [opted], principleLabels: LABELS }).students.length, 1);
  assert.deepEqual(shapeProfReport({ reportMode: 'named_gaps', sessions: [lowered], principleLabels: LABELS }).students, []);
});

// CONTRACT (2026-08-26, fall-pilot Tier 2 — student-initiated sharing). REVOCATION
// IS RETROACTIVE. shapeProfReport reads the student's CURRENT stored level on every
// call — nothing anywhere in the prof read path snapshots it — so lowering the level
// strips already-shared material from the very NEXT professor read, including the
// pre-rendered probe_prof_report prose. It stops at the completion FLOOR and no
// lower; that half is deliberate and is why the student-facing copy cannot say
// "your professor will see nothing."
//
// COUNTER-EXAMPLE (both proven red by running them, 2026-08-26): in shapeProfReport,
// either raise the floor — Math.max(1, student) -> Math.max(3, student) — or make the
// effective level read the write-once snapshot instead of the live value —
// REPORT_MODE_ORDER[s.studentShareLevel] -> REPORT_MODE_ORDER[s.disclosedMode].
// The second is the shape a real regression would take. (Dropping the material cap,
// Math.min(mat, ...), does NOT fail here — that is the prof-ceiling invariant, pinned
// by the 'a prof LOWERING their level' test below, not this one.)
//
// "The student can take it back" is what makes the pilot legal without a BYU FERPA
// review. Do not weaken this test; rule on the behavior first.
test('CONTRACT: lowering the share level retroactively clears the prof view, down to the completion floor', () => {
  const shared = sess({ studentShareLevel: 'named_gaps' });
  const revoked = { ...shared, studentShareLevel: 'completion' };   // SAME session, level lowered

  const before = shapeProfReport({ reportMode: 'named_gaps', sessions: [shared], principleLabels: LABELS });
  assert.equal(before.students.length, 1, 'precondition: this session was fully visible');
  assert.match(before.students[0].gaps, /stalled at the revenue link/);
  assert.equal(before.aggregate.find((a) => a.principleId === 'p1').n, 1);

  const after = shapeProfReport({ reportMode: 'named_gaps', sessions: [revoked], principleLabels: LABELS });
  assert.deepEqual(after.students, [], 'named per-student gaps are gone');
  assert.equal(after.aggregate.find((a) => a.principleId === 'p1').n, 0,
    'and the session no longer feeds the anonymous aggregate either');
  assert.equal(after.aggregate.find((a) => a.principleId === 'p1').meanScore, null);
  assert.ok(!/stalled at the revenue link/.test(JSON.stringify(after)),
    'the stored prof-facing prose must not reach the response by ANY other path');

  // THE FLOOR, pinned deliberately: revocation stops at 'completion'. The professor
  // still sees that this student completed the scan.
  assert.equal(after.roster.length, 1);
  assert.equal(after.roster[0].status, 'completed');
});

test('OPT-IN: a prof LOWERING their level still caps a fully opted-in student', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [sess({ studentShareLevel: 'named_gaps' })],
    principleLabels: LABELS,
  });
  assert.ok(!('students' in r), 'the prof ceiling still binds — opt-in is a cap, not an override');
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').n, 1);
});

// Defense in depth behind db.setStudentShareLevel's whitelist: a level that isn't on
// the ladder reads as ordinal 0, which the completion floor lifts to 1 — so a garbage
// value degrades to completion-only rather than to invisible or to full exposure.
test('OPT-IN: an unrecognized stored level degrades to completion only', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ studentShareLevel: 'EVERYTHING_PLEASE' })],
    principleLabels: LABELS,
  });
  assert.equal(r.roster.length, 1);
  assert.deepEqual(r.students, []);
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').n, 0);
});

test('OPT-IN: material none still shows nothing, whatever the student opted into', () => {
  const r = shapeProfReport({
    reportMode: 'none',
    sessions: [sess({ studentShareLevel: 'named_gaps' })],
    principleLabels: LABELS,
  });
  assert.deepEqual(r, { mode: 'none', reportsDisabled: true });
});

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
test('coverage line states probed-of-total and is prepended to the report', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess()],                       // probes p1, p2 — of p1/p2/p3
    principleLabels: LABELS,
  });
  const gaps = r.students[0].gaps;
  assert.match(gaps, /^Coverage: 2 of 3 concepts scanned\./,
    'coverage header leads the report');
  assert.match(gaps, /1 was never asked about/, 'singular for exactly one unprobed');
  assert.ok(gaps.endsWith('Alex stalled at the revenue link.'),
    "the Scorer's own report survives intact underneath");
  assert.ok(!gaps.includes('**'), 'plain text — the consumer renders textContent');
});

test('coverage line omits the unprobed clause at full coverage', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [
      { principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 40 }, { principle_id: 'p3', score: 60 },
    ] })],
    principleLabels: LABELS,
  });
  assert.match(r.students[0].gaps, /^Coverage: 3 of 3 concepts scanned\./);
  assert.ok(!/never asked about/.test(r.students[0].gaps),
    'nothing was skipped, so nothing is claimed skipped');
});

// The numerator must be the KNOWN gaps, not the raw array — a Scorer that drifts
// and emits a phantom id would otherwise inflate coverage toward "all covered",
// which is the exact direction that hides the problem this line exists to show.
test('a phantom principle_id does not inflate the numerator', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [
      { principle_id: 'p1', score: 80 }, { principle_id: 'ghost', score: 99 },
    ] })],
    principleLabels: LABELS,
  });
  assert.match(r.students[0].gaps, /^Coverage: 1 of 3 concepts scanned\./);
});

// NEGATIVE case. class-gap-map.html:554 shows "No gap detail recorded" only when
// gaps is falsy AND there are no principle scores. Turning null into a coverage
// string would silently kill that branch for a student who has no report at all.
test('no prof report → gaps stays null, never a bare coverage header', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ profReport: null })],
    principleLabels: LABELS,
  });
  assert.equal(r.students[0].gaps, null);
});

// No hierarchy = no denominator = no opinion. Same null-is-load-bearing rule as
// deriveGapfinderTargetAreas: never invent a total to divide by.
test('empty principleLabels → report passes through unchanged', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess()],
    principleLabels: {},
  });
  assert.equal(r.students[0].gaps, 'Alex stalled at the revenue link.');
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

// The block rides the aggregate branch, so 'completion' must never carry it — that
// rung's notice promises the professor sees completion and nothing else.
test('aggregate misconceptions: never present at the completion rung', () => {
  const r = shapeProfReport({
    reportMode: 'completion', includeMisconceptions: true, principleLabels: LABELS,
    sessions: [
      holder([card('p1', 'a belief')], { sessionId: 'a', disclosedMode: 'completion' }),
      holder([card('p1', 'b belief')], { sessionId: 'b', disclosedMode: 'completion' }),
    ],
  });
  assert.equal('misconceptions' in r, false);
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

// A student who did not opt in is not in the pool — so they cannot be used to prop
// a small class over the gate. Consent gates the denominator too.
// Counter-example: count `visible` instead of `completers` → red.
test('cohort gate: non-sharing students do not count toward the pool', () => {
  const r = agg([
    ...cohortOf(3),
    ...Array.from({ length: 4 }, (_, i) => holder([card('p1', 'z' + i)], { sessionId: 'n' + i, studentShareLevel: 'completion' })),
  ]);
  assert.deepEqual(r.misconceptions, [], '7 completers but only 3 shared → still withheld');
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

// The gate is about beliefs only. Scores were ruled long ago under F8 (no
// small-class suppression) and must not start disappearing in small classes.
test('cohort gate: the mean scores are untouched in a small class', () => {
  const r = agg(cohortOf(2));
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.completerCount, 2, 'F8 still holds for scores');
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
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').completerCount, 1);
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').n, 1, 'the mean is over one student');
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
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [newer, older], principleLabels: LABELS });
  assert.equal(r.students[0].sessionId, 'stu1-a2');
  // .gaps carries the coverage banner ahead of the narrative -- match, don't equal.
  assert.match(r.students[0].gaps, /NEW narrative/);
  assert.doesNotMatch(r.students[0].gaps, /OLD narrative/);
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
