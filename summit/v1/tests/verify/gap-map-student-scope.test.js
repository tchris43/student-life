// @covers P8
//
// BUG (Taylor, 2026-09-19): clicking one student in the class gap map opens more
// than that student's scores. Taylor's ruling, same day: *"I just want the student
// scores to be reported. Not necessarily the detail beyond. Maybe a small tag about
// misconception is fine. The same info the student saw would be fine."*
//
// WHAT IS ACTUALLY THERE, in plain words: there is no per-student endpoint. The
// page fetches the whole class in one read (GET /api/probe/v2/material/:id/reports,
// public/class-gap-map.html:1171) and toggleStudentDetail (:913) just expands rows
// it already holds. So the scope is settled entirely by what shapeProfReport puts
// in `students[]` (lib/probe-v2.js:2762), and today that is:
//     { sessionId, name, status, gaps, principleGaps: [{principleId, label, score}] }
// `gaps` is the Scorer's PROF-FACING prose about the learner, with a coverage header
// glued on by _withCoverage. It is not what the student saw — the student's own
// report is a different artifact (probe_student_report) and this one is written for
// a grader. That prose is the "detail beyond" the ruling removes.
//
// THE NARROWED CONTRACT these tests pin:
//   1. the per-student prose summary does NOT cross. Scores do.
//   2. a concept row may carry a SHORT misconception tag — the matcher's <=80-char
//      paraphrase, `card.label`, which is exactly what already crosses in the
//      anonymous aggregate block — and nothing else off the card. The verbatim
//      quote, the belief sentence, the scorer note, the matched problem and the
//      explanation all stay on the learner's side.
//   3. coverage survives as DATA. It is load-bearing (a professor reading 38/100
//      with no denominator was the whole reason _withCoverage exists) and today it
//      only exists as a sentence glued to the prose being removed. Dropping the
//      prose must not silently drop the denominator with it.
//   4. the allowlist stays an allowlist, and nothing verbatim ever crosses.
//
// NOTE THIS IS A NARROWING, NOT A WIDENING. Everything asserted here is strictly
// less than what a professor reads today, so it opens no new consent question: the
// <=80-char label already crosses under P5, and free prose about a named learner
// already crosses under auto-report. The MIN_MISCONCEPTION_CLASS_SIZE cohort gate on
// the ANONYMOUS pooled block is untouched and must stay untouched — it is a separate
// promise (a small class cannot have "someone believes X" read back as "you believe
// X") and is not what this row is about.
//
// RED-BEFORE-GREEN: `gaps` is present today, `coverage` and `misconception` do not
// exist at all, so tests 1-4 fail on their assertions.
//
// NOT COVERED HERE: the RENDERING. class-gap-map.html's toggleStudentDetail reads
// `st.gaps` and `pg.label` directly, so it needs its own edit — a green run here
// does not mean the professor's screen changed.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeProfReport } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Base case', p2: 'Recursive step', p3: 'Memoisation' };

// The matcher's <=80-char paraphrase — what already crosses in the aggregate block.
const TAG = 'Recursive Fibonacci is O(n) because it makes n calls';

// THE LOADED FIXTURE. A real session row: scores, the prof-facing prose, and the
// full cards column — which holds VERBATIM QUOTES (db.js:7667). Everything under
// "must never cross" is what leaks the day the mapper stops being an allowlist.
function sess(over = {}) {
  return {
    sessionId: 'probe-v2-aaa111',
    name: 'Alex',
    completion: 'complete',
    phase: 'probe_v2_report',
    disclosedMode: 'named_gaps',
    principleGaps: [
      { principle_id: 'p1', score: 80 },
      { principle_id: 'p2', score: 35 },
    ],
    profReport: 'Alex stalled at the recursive step.',
    cards: [
      {
        principle_id: 'p2',
        principle: 'Recursive step',
        kind: 'misconception',
        label: TAG,
        belief: 'They counted the depth of the recursion rather than the number of calls.',
        scorer_note: 'Produced cold with minimal elaboration.',
        quote: 'it just keeps calling itself until it stops',
        quote_turn: 4821,
        explanation: 'Each call spawns two more, so the call count is exponential.',
        problem: { id: 'LC509', title: 'Fibonacci Number', url: 'https://example.test/lc509' },
        score: 35,
      },
      { principle_id: 'p1', kind: 'held', label: null, score: 80 },
    ],

    // ── none of the following may reach the professor ──
    messages: [
      { role: 'user', content: 'I think it just keeps calling itself until it stops.' },
      { role: 'assistant', content: 'What makes it stop?' },
    ],
    transcript: 'full session transcript text',
    email: 'alex@example.edu',
    userId: 'user-uuid-1234',
    ...over,
  };
}

function report(sessions) {
  return shapeProfReport({ reportMode: 'named_gaps', sessions, principleLabels: LABELS });
}

// ── 1. The prose stops crossing ──────────────────────────────────────────────

test('the per-student prose summary does not reach the professor', () => {
  // THE RULING. COUNTER-EXAMPLE: this is the live behaviour — `gaps` carries
  // _withCoverage(s.profReport, ...), a paragraph the Scorer wrote about this named
  // learner for a grader's eyes. It is the "detail beyond" the ruling removes.
  const r = report([sess()]);
  const s = r.students[0];
  assert.equal('gaps' in s, false, 'the prof-facing prose is still being sent');
  assert.equal(JSON.stringify(s).includes('stalled at the recursive step'), false);
});

test('a student entry exposes only the allowlisted fields', () => {
  // COUNTER-EXAMPLE: rewriting the `out.students = visible.map(...)` body as
  // `({ ...s, ... })` — the obvious "keep everything" refactor — turns this red with
  // the transcript, the cards, the quote and the learner's email all listed.
  const r = report([sess()]);
  assert.equal(r.students.length, 1);
  assert.deepEqual(Object.keys(r.students[0]).sort(),
    ['coverage', 'name', 'principleGaps', 'sessionId', 'status']);
});

// ── 2. The small misconception tag, and nothing else off the card ────────────

test('a scored concept carries the short misconception tag', () => {
  // The "small tag about misconception is fine" half of the ruling. The tag is the
  // matcher's <=80-char paraphrase, the same field the anonymous aggregate block
  // already crosses. COUNTER-EXAMPLE: dropping it leaves the professor a bare number
  // with nothing to teach to, which is what the aggregate misconceptions block was
  // built to fix in the first place.
  const r = report([sess()]);
  const p2 = r.students[0].principleGaps.find((g) => g.principleId === 'p2');
  assert.equal(p2.misconception, TAG);
});

test('the tag is the ONLY thing taken off the card', () => {
  // The load-bearing privacy assertion. `cards` holds the learner's verbatim quote,
  // the belief sentence, the grader-facing scorer note, the explanation and the
  // matched practice problem. COUNTER-EXAMPLE: attaching the whole card — the
  // shortest way to get the tag across — ships every one of them to the professor.
  const s = sess();
  const card = s.cards[0];
  const blob = JSON.stringify(report([s]).students[0]);
  for (const forbidden of [card.belief, card.scorer_note, card.quote, card.explanation,
    card.problem.title, card.problem.url, String(card.quote_turn)]) {
    assert.equal(blob.includes(forbidden), false, `"${forbidden}" reached the professor`);
  }
});

test('a concept with no misconception card carries no tag rather than an empty one', () => {
  // The negative case. p1 is HELD — the learner got it right — and a `misconception:
  // null` key on a concept nobody missed invites a renderer to print an empty chip
  // under a green row. COUNTER-EXAMPLE: defaulting the field to null on every row.
  const r = report([sess()]);
  const p1 = r.students[0].principleGaps.find((g) => g.principleId === 'p1');
  assert.equal('misconception' in p1, false);
});

test('a concept row is an id, a label, a number, and at most the tag', () => {
  // COUNTER-EXAMPLE: spreading `g` or the card instead of naming fields would carry
  // through whatever the Scorer happened to write on the row.
  const r = report([sess()]);
  for (const g of r.students[0].principleGaps) {
    for (const k of Object.keys(g)) {
      assert.ok(['principleId', 'label', 'score', 'misconception'].includes(k),
        `unexpected field "${k}" on a concept row`);
    }
    assert.equal(typeof g.score, 'number');
  }
});

// ── 3. Coverage survives the prose it was glued to ───────────────────────────

test('coverage crosses as data, not as a sentence on a paragraph being deleted', () => {
  // COUNTER-EXAMPLE: deleting `gaps` and stopping there. _withCoverage is the only
  // thing that tells a professor a 35 was scored over 2 of 3 concepts; losing it
  // returns the report to handing out scores with an invisible denominator, which is
  // the failure _withCoverage was written for (lib/probe-v2.js:2412).
  const r = report([sess()]);
  assert.deepEqual(r.students[0].coverage, { scanned: 2, total: 3 });
});

test('an unscored session reports zero coverage rather than omitting it', () => {
  // First-use case: the learner started and never finished. Ruled by Taylor
  // 2026-09-01 — a named row, a status, and no gap content. "0 of 3" is a fact about
  // the session; a missing field reads as a broken report.
  const r = report([sess({
    completion: null, phase: 'probe_v2_chat', profReport: null, principleGaps: [], cards: null,
  })]);
  const s = r.students[0];
  assert.equal(s.name, 'Alex');
  assert.equal(s.status, 'in_progress');
  assert.deepEqual(s.principleGaps, []);
  assert.deepEqual(s.coverage, { scanned: 0, total: 3 });
});

// ── 4. The boundary that already held, kept held ─────────────────────────────

test('no transcript or account identifier crosses into the student entry', () => {
  // Already true — pinned so the re-shaping above cannot quietly undo it.
  // COUNTER-EXAMPLE: proven by running it — replacing the allowlist with a spread
  // turns this red on the transcript and the email.
  const s = sess();
  const blob = JSON.stringify(report([s]).students[0]);
  for (const forbidden of [s.transcript, s.email, s.userId]) {
    assert.equal(blob.includes(forbidden), false, `"${forbidden}" reached the professor`);
  }
  for (const m of s.messages) {
    assert.equal(blob.includes(m.content), false, 'a transcript turn reached the professor');
  }
});

test('a concept the Scorer invented is dropped rather than shown', () => {
  // A drifted principle_id has no label, so a row for it would read as a blank
  // concept with a real number attached. COUNTER-EXAMPLE: removing the
  // `principle_id in labels` guard in _knownGaps renders that row.
  const r = report([sess({
    principleGaps: [{ principle_id: 'p1', score: 80 }, { principle_id: 'ghost_concept', score: 5 }],
  })]);
  assert.deepEqual(r.students[0].principleGaps.map((g) => g.principleId), ['p1']);
});

test('with two students, neither entry carries the other one', () => {
  // The scope claim itself. COUNTER-EXAMPLE: any change that builds the per-student
  // detail from the class array rather than the session row — an easy mistake when
  // adding "how you compare to the class" — shows up here immediately.
  const bo = sess({
    sessionId: 'probe-v2-bbb222', name: 'Bo',
    principleGaps: [{ principle_id: 'p1', score: 10 }, { principle_id: 'p3', score: 90 }],
    profReport: 'Bo never reached memoisation cleanly.',
    cards: [{ principle_id: 'p1', kind: 'misconception', label: 'A base case is optional', score: 10 }],
  });
  const r = report([sess(), bo]);
  const alex = r.students.find((x) => x.name === 'Alex');
  const bee = r.students.find((x) => x.name === 'Bo');

  assert.deepEqual(alex.principleGaps.map((g) => [g.principleId, g.score]), [['p1', 80], ['p2', 35]]);
  assert.deepEqual(bee.principleGaps.map((g) => [g.principleId, g.score]), [['p1', 10], ['p3', 90]]);
  assert.equal(JSON.stringify(alex).includes('A base case is optional'), false,
    "Bo's misconception tag appeared on Alex's row");
  assert.equal(JSON.stringify(bee).includes(TAG), false,
    "Alex's misconception tag appeared on Bo's row");
});

// ── 5. The anonymous pooled block is a DIFFERENT promise, unchanged ──────────

test('the aggregate misconception cohort gate is untouched by the per-student tag', () => {
  // The separate promise: a small class cannot have "someone believes X" read back
  // as "you believe X", so the pooled anonymous list needs a cohort. Narrowing the
  // per-student entry must not be taken as licence to relax it. COUNTER-EXAMPLE:
  // lowering MIN_MISCONCEPTION_CLASS_SIZE because "the tag already crosses per
  // student anyway" — a different disclosure with a different gate.
  // The pooled block is opt-in (`includeMisconceptions`), so it is asked for here
  // explicitly — the per-student path above never turns it on.
  const r = shapeProfReport({
    reportMode: 'named_gaps', sessions: [sess()], principleLabels: LABELS,
    includeMisconceptions: true,
  });
  assert.deepEqual(r.misconceptions, []);
  assert.equal(r.misconceptionsWithheld.reason, 'cohort_too_small');
});
