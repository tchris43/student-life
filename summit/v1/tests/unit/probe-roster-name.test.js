// CONTRACT TEST — the professor's roster shows a NAME or the word "Anonymous",
// and never anything else (2026-08-27).
//
// THE DEFECT THIS CLOSES. The learner disclosure promises, before Begin, that the
// professor will see the name they give. Until today the probe UI never collected
// one and never sent one: `tester_name` stayed NULL and `shapeProfReport` fell back
// to 'Anonymous'. Measured in prod 2026-08-27: **99 probe sessions, 7 with a name** —
// 92 rendered as "Anonymous". Two failures at once. The copy promised something the
// payload did not deliver (and per the FERPA checklist §§ D and F, the copy is the
// promise and the payload is the bug), and the professor could not award the
// completion credit that the Reynolds pilot's §2.3 alternative-assignment term rests
// on — he cannot give credit to a list of Anonymous.
//
// The fix is a deliberate two-option choice on the probe start screen, and
// `testerName` riding the chat turn. This file pins the OTHER half: whatever the UI
// does, the roster itself must be safe.
//
// WHY IT IS A CONTRACT TEST AND NOT A UNIT TEST. The roster is a shared surface with
// more than one consumer — `class-gap-map.html` renders it, the completion strip
// counts it, and the misconception cohort gate sizes itself against it — and a
// regression here is silent and expensive in the worst direction: the fallback is
// the ONLY thing standing between an anonymous learner and being identified to their
// professor. `user_id` is read and dropped in db.js (getProbeReportsForMaterial)
// before shapeProfReport ever sees it, and `studentKey` is an opaque per-report key
// minted there. That layering is load-bearing, and this test makes it hard to undo
// by accident.
//
// COUNTER-EXAMPLE (injected, run, observed RED, then reverted — see the commit):
//   lib/probe-v2.js, in shapeProfReport's roster map, change
//       name: s.name || 'Anonymous'
//   to fall back to an identifier instead —
//       name: s.name || s.email || s.userId || s.studentKey
//   -> 2 red / 5 green, run 2026-08-27. The two that fail are the whitespace case and
//   the identifier-leak case. 'the named-gaps block uses the same fallback' stays
//   GREEN, and that is correct rather than a hole: its row carries no identifier to
//   leak, so it is testing the fallback, not the reach-for-an-id. Every named case
//   stays green too, which is what shows the fallback is being read rather than the
//   happy path.
//
// Run: node --test tests/unit/probe-roster-name.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeProfReport, PROF_MATERIAL_REPORT_MODE } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Recursion' };

// A session as db.js hands it over. NOTE what is NOT here: no email, no user_id.
// db.js drops both before this function is called; they are added in one test below
// purely to prove the fallback does not reach for them if a future read leaks them in.
const sess = (over = {}) => ({
  sessionId: 's1', name: null, completion: 'complete', phase: 'probe_v2_report',
  disclosedMode: 'named_gaps', studentShareLevel: null,
  principleGaps: [{ principle_id: 'p1', score: 70 }], ...over,
});

const roster = (sessions) => shapeProfReport({
  reportMode: PROF_MATERIAL_REPORT_MODE, sessions, principleLabels: LABELS,
}).roster;

// ── THE NAMED CASE ──────────────────────────────────────────────────────────
test('a session WITH a tester_name renders that name, and nothing else', () => {
  const r = roster([sess({ name: 'Alex Whitmore' })]);
  assert.equal(r.length, 1);
  assert.equal(r[0].name, 'Alex Whitmore');
  // The row carries the session id (the professor's link into the report) and the
  // status. Anything else appearing here is a new thing crossing to the professor,
  // which is a consent decision, not a refactor.
  assert.deepEqual(Object.keys(r[0]).sort(), ['name', 'sessionId', 'status']);
});

// ── THE ANONYMOUS CASES — the ones the counter-example breaks ────────────────
test('no tester_name renders the literal word Anonymous', () => {
  assert.equal(roster([sess({ name: null })])[0].name, 'Anonymous');
});

test('an EMPTY tester_name is anonymous too — not a blank cell', () => {
  // A blank row reads as a bug in the professor's table and invites him to go
  // looking for the missing student. It is also how a trimmed-to-nothing name
  // arrives if the UI ever stops trimming before it sends.
  assert.equal(roster([sess({ name: '' })])[0].name, 'Anonymous');
  assert.equal(roster([sess({ name: '   ' })])[0].name.trim().length > 0, true,
    'whitespace must not render as an empty-looking row');
});

// THE ONE THAT MATTERS. If a future read re-adds the identifiers db.js currently
// drops, the fallback must still not reach for them. This is the shape a real
// regression takes: someone widens the select, and the roster quietly starts
// identifying the learners who chose not to be identified.
test('an identifier riding along on the row is NEVER used as the name', () => {
  const leaky = sess({
    name: null,
    email: 'student@example.edu',
    userId: '9f1c6b52-0000-4000-8000-000000000000',
    studentKey: 'k-17',
    testerName: 'should-not-be-read',
  });
  const row = roster([leaky])[0];
  assert.equal(row.name, 'Anonymous');
  for (const leak of ['student@example.edu', '9f1c6b52-0000-4000-8000-000000000000', 'k-17', 'should-not-be-read']) {
    assert.ok(!JSON.stringify(row).includes(leak),
      `the roster row leaked ${leak} — an anonymous learner must stay anonymous`);
  }
});

// ── MIXED, WHICH IS WHAT A REAL CLASS LOOKS LIKE ────────────────────────────
// Both routes are real choices offered on the start screen, so both appear in the
// same table. The named ones are the ones the professor can give credit to; the
// anonymous ones still count toward the class totals (§4 of the pilot understanding).
test('a mixed class lists both, in input order, without collapsing them together', () => {
  const r = roster([
    sess({ sessionId: 'a', studentKey: 'ka', name: 'Alex Whitmore' }),
    sess({ sessionId: 'b', studentKey: 'kb', name: null }),
    sess({ sessionId: 'c', studentKey: 'kc', name: null }),
  ]);
  assert.deepEqual(r.map((x) => x.name), ['Alex Whitmore', 'Anonymous', 'Anonymous']);
  // Two anonymous learners are TWO learners. Folding them into one row would
  // under-report the class and could push a real cohort below the misconception
  // gate, hiding findings the class consented to share.
  assert.equal(r.length, 3);
});

// A NULL NAME IS NOW A LEGACY ROW, NOT A CHOICE (auto-report, 2026-09-01). The start
// screen requires a name, so a fresh session always carries one. This test used to
// say "an anonymous learner still feeds the class totals" and defend the anonymous
// route as a real, unpenalised option; that route is gone. What survives, and what
// this now pins, is that a row WITHOUT a name still counts in full rather than being
// dropped -- the 92-of-99 legacy sessions, and any future null, must not silently
// vanish from a professor's class map.
test('a session with no stored name still feeds the class totals', () => {
  const out = shapeProfReport({
    reportMode: PROF_MATERIAL_REPORT_MODE,
    // Four named completers scored on nothing: the class chart waits for 5 (ruling
    // #81), and these add nothing to p1's mean or n.
    sessions: [sess({ name: null }), ...Array.from({ length: 4 }, (_, i) => ({ sessionId: `pad${i}`, studentKey: `pad${i}`, name: `Pad ${i}`, completion: 'complete', phase: 'probe_v2_report', principleGaps: [] }))],
    principleLabels: LABELS,
  });
  const p1 = out.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1);
  assert.equal(p1.meanScore, 70);
  assert.equal(out.students.length, 5, 'and it reaches the named block like any other');
  assert.equal(out.students[0].name, 'Anonymous', 'under the fallback, never an identifier');
});

// The named per-student block is the top rung. It must carry the same fallback: a
// learner who shared their gaps but stayed anonymous appears there WITHOUT a name,
// not with an identifier standing in for one.
test('the named-gaps block uses the same fallback, not an identifier', () => {
  const out = shapeProfReport({
    reportMode: PROF_MATERIAL_REPORT_MODE,
    sessions: [sess({ name: null })],
    principleLabels: LABELS,
  });
  assert.equal(out.students.length, 1);
  assert.equal(out.students[0].name, 'Anonymous');
});
