// @covers S5 (seeded from risk_register.md — claim not yet confirmed by a human)
// =====================================================================
// computed-score.test.js — #321, the score computed from parts
// =====================================================================
// WHAT THIS PINS. The number the learner and the professor see is derived from
// the element counts Agent 4 emitted, not from the number A4 typed.
//
// WHY IT IS A CONTRACT TEST. The bug it replaces was invisible for months and
// looked completely normal: three Isaiah sessions at 44%, 67% and 71% coverage
// all stored 62. Nothing threw, no test went red, the card rendered fine. A
// model-typed number drifts toward a familiar-feeling value, and the only
// evidence is a query nobody was running.
//
// THE ASSERTION THAT MATTERS MOST is the absent-transfer case. It is the most
// common shape in production and the easiest to get backwards, and getting it
// backwards silently cuts every affected learner's score to 70% of itself.

const test = require('node:test');
const assert = require('node:assert');
const {
  computeSessionScore,
  RUBRIC_VERSION_COMPUTED,
} = require('../../lib/computed-score');

// ---------------------------------------------------------------------------
// Scott's own worked example
// ---------------------------------------------------------------------------

test("Scott's Isaiah case computes 39, not the 62 A4 typed", () => {
  // From #321 verbatim: "8/18 coverage with a 1/4 transfer gives
  // round(100 x [0.70*0.444 + 0.30*0.25]) = 39. Stored 39, not 62."
  const r = computeSessionScore({
    score: 62,                       // what A4 typed, and what used to be stored
    principle_scores: [
      { node_key: 'a', k: 3, n: 7 },
      { node_key: 'b', k: 3, n: 7 },
      { node_key: 'c', k: 2, n: 4 },
    ],
    application_score: { j: 1, m: 4 },
  });
  assert.strictEqual(r.sumK, 8);
  assert.strictEqual(r.sumN, 18);
  assert.strictEqual(r.score, 39);
});

test('the two OTHER Isaiah sessions separate out, instead of all reading 62', () => {
  // The actual defect was not that 62 was wrong — it was that 44%, 67% and 71%
  // coverage all produced the SAME number. Distinctness is the property.
  const at67 = computeSessionScore({ score: 62, principle_scores: [{ k: 12, n: 18 }] });
  const at71 = computeSessionScore({ score: 62, principle_scores: [{ k: 5, n: 7 }] });
  assert.strictEqual(at67.score, 67);
  assert.strictEqual(at71.score, 71);
  assert.notStrictEqual(at67.score, at71.score);
});

// ---------------------------------------------------------------------------
// The renormalisation — the case that is easy to get backwards
// ---------------------------------------------------------------------------

test('an ABSENT transfer renormalises to coverage alone', () => {
  // Scott: "frequently ABSENT (the session ends before the close is posed) —
  // this is normal, not an error."
  // COUNTER-EXAMPLE: treat absent as 0/m. This returns 62 instead of 89 —
  // every learner whose session simply ran out of time loses 30% of their score
  // for something they were never asked to do.
  const r = computeSessionScore({ principle_scores: [{ k: 8, n: 9 }] });
  assert.strictEqual(r.transferUsed, false);
  assert.strictEqual(r.score, 89);
});

test('an explicitly ZERO transfer is NOT the same as an absent one', () => {
  // The positive/negative pair. j:0 means the learner was asked and produced
  // nothing, which SHOULD cost the 30%. Only absence renormalises.
  const posed = computeSessionScore({
    principle_scores: [{ k: 8, n: 9 }],
    application_score: { j: 0, m: 4 },
  });
  assert.strictEqual(posed.transferUsed, true);
  assert.strictEqual(posed.score, 62);
});

test('m = 0 is treated as no transfer, not as a division', () => {
  const r = computeSessionScore({
    principle_scores: [{ k: 8, n: 9 }],
    application_score: { j: 0, m: 0 },
  });
  assert.strictEqual(r.transferUsed, false);
  assert.strictEqual(r.score, 89);
});

// ---------------------------------------------------------------------------
// When it must NOT compute — the legacy fallbacks
// ---------------------------------------------------------------------------

test('no principle_scores → null, so the caller keeps the legacy path', () => {
  // Scott's instruction: leave the legacy path untouched on a row with no
  // scoring_path. null, never 0.
  assert.strictEqual(computeSessionScore({ score: 62 }), null);
  assert.strictEqual(computeSessionScore({ score: 62, principle_scores: [] }), null);
});

test('a zero denominator → null, NOT a score of 0', () => {
  // Taylor ruled 2026-08-25. COUNTER-EXAMPLE: return 0 here. The learner is told
  // they produced nothing, when the truth is that nothing could be measured —
  // and the row looks identical to a genuine total miss.
  assert.strictEqual(computeSessionScore({ principle_scores: [{ k: 0, n: 0 }] }), null);
});

test('garbage in principle_scores does not crash or poison the sum', () => {
  const r = computeSessionScore({
    principle_scores: [
      { k: 2, n: 4 },
      null,
      { k: 'three', n: 4 },   // non-integer — skipped, not coerced
      { k: -1, n: 4 },        // negative — skipped
    ],
  });
  assert.strictEqual(r.sumK, 2);
  assert.strictEqual(r.sumN, 4);
  assert.strictEqual(r.score, 50);
});

test('unreadable entries are COUNTED, because dropping them inflates the score', () => {
  // Intent-check finding, 2026-08-25. A skipped entry leaves the denominator as
  // well as the numerator, so a principle the learner produced NOTHING on — whose
  // n came back unreadable — silently raises the score. Here: 2/4 alone reads
  // 50%, when the honest picture is 2 of 8. The arithmetic still can't include
  // what it can't read, so the fix is to make the omission ATTRIBUTABLE.
  //
  // COUNTER-EXAMPLE: drop `malformed` from the return. This test goes red, and in
  // production an inflated score becomes indistinguishable from an honest one.
  const r = computeSessionScore({
    principle_scores: [{ k: 2, n: 4 }, { k: 0, n: 'four' }, null],
  });
  assert.strictEqual(r.malformed, 2);
  assert.strictEqual(r.sumN, 4);
});

test('a fully readable array reports zero malformed', () => {
  // The negative half — `malformed` must not fire on the normal path, or the
  // warning it drives becomes noise and stops being read.
  const r = computeSessionScore({ principle_scores: [{ k: 2, n: 4 }, { k: 1, n: 2 }] });
  assert.strictEqual(r.malformed, 0);
});

test('k greater than n is clamped, not discarded', () => {
  // A miscount should cost accuracy on one principle, never drop the whole
  // session to the legacy path.
  const r = computeSessionScore({ principle_scores: [{ k: 9, n: 4 }, { k: 2, n: 4 }] });
  assert.strictEqual(r.sumK, 6);
  assert.strictEqual(r.sumN, 8);
  assert.strictEqual(r.score, 75);
});

test('j greater than m cannot push the score past 100', () => {
  const r = computeSessionScore({
    principle_scores: [{ k: 4, n: 4 }],
    application_score: { j: 9, m: 4 },
  });
  assert.strictEqual(r.score, 100);
});

// ---------------------------------------------------------------------------
// The version stamp
// ---------------------------------------------------------------------------

test('a computed result carries the computed rubric version', () => {
  // Per-row, not global. COUNTER-EXAMPLE: bump the global RUBRIC_VERSION
  // constant instead. Every legacy-path row then also reads v2-computed, and the
  // distinction the bump exists to draw is destroyed on exactly the rows it was
  // meant to separate.
  const r = computeSessionScore({ principle_scores: [{ k: 1, n: 2 }] });
  assert.strictEqual(r.rubricVersion, RUBRIC_VERSION_COMPUTED);
  assert.ok(/computed/.test(RUBRIC_VERSION_COMPUTED));
});

test('a perfect session is 100 and an empty one is 0', () => {
  assert.strictEqual(computeSessionScore({ principle_scores: [{ k: 5, n: 5 }] }).score, 100);
  assert.strictEqual(computeSessionScore({ principle_scores: [{ k: 0, n: 5 }] }).score, 0);
});
