// Tests for the class-report shape namer — public/gap-shape.js.
//
// The sentence this returns is shown to a professor as a FINDING. "The class splits
// in two" changes what they do on Thursday, so every case below is a claim being
// checked, not a formatting assertion. The counter-example for the whole file: a
// function that guesses a shape sends a professor to reteach a divide that is not
// there, wastes a lecture, and costs their trust in the rest of the page.

const test = require('node:test');
const assert = require('node:assert');
const { shapeOfScores } = require('../../public/gap-shape.js');

// ── the four real cases ──────────────────────────────────────────────────
test('a tight low clump reads as almost nobody having it', () => {
  const s = [12, 15, 18, 19, 21, 22, 24, 25, 26, 28, 28, 30, 31, 33, 34, 35];
  assert.equal(shapeOfScores(s), 'Almost nobody has this.');
});

// THE load-bearing case: a split class and a wide-spread class both have a large
// standard deviation. Counter-example: checking spread before bimodality reports
// "spread wide" here, and the one shape that most changes a professor's response
// never surfaces.
test('a split class is named as a split, not as spread', () => {
  const s = [18, 20, 22, 24, 25, 27, 28, 29, 31, 33, 34, 36, 74, 76, 78, 80, 82, 84, 86, 88];
  assert.equal(shapeOfScores(s), 'The class splits in two.');
});

test('a genuinely scattered class is named as spread, not as a split', () => {
  const s = [22, 28, 33, 38, 42, 46, 50, 53, 55, 58, 60, 62, 64, 66, 68, 70, 72, 75, 78, 94];
  assert.equal(shapeOfScores(s), 'Spread wide — no shared story.');
});

// The bin-boundary case the dot strip exists to protect: one clump just short of
// the line. Counter-example: reporting this as two groups (which a 10-point
// histogram does, splitting it across the 40s and 50s bins) sends a professor to
// reteach a divide that does not exist.
test('a clump just under 70 is a nudge, not a reteach', () => {
  const s = [56, 57, 57, 58, 58, 59, 59, 60, 60, 61, 61, 62, 62, 63, 64, 65, 66, 68];
  assert.equal(shapeOfScores(s), 'Bunched just under the line.');
});

test('a class that mostly holds the concept is named as solid', () => {
  const s = [72, 75, 76, 78, 79, 80, 81, 82, 83, 84, 85, 86, 88, 89, 90, 92];
  assert.equal(shapeOfScores(s), 'Solid across the room.');
});

// ── saying nothing is a real outcome ─────────────────────────────────────
// Counter-example for this group: a function that always returns SOMETHING prints a
// confident finding over three students, which is exactly the false precision that
// makes a professor distrust the page.
test('too few students → no claim at all', () => {
  for (const s of [[], [50], [40, 60], [30, 50, 70]]) {
    assert.equal(shapeOfScores(s), '', JSON.stringify(s) + ' must make no claim');
  }
});

test('a shape it cannot justify returns empty rather than guessing', () => {
  // Middling, moderately spread, no clump, no split, mean under 55 — genuinely
  // shapeless. The honest answer is silence.
  assert.equal(shapeOfScores([38, 42, 45, 48, 52, 55, 58, 62, 66, 70]), '');
});

// ── input hygiene ────────────────────────────────────────────────────────
// Scores are model-authored and arrive through a JSON payload. Counter-example:
// letting a null into the mean produces NaN, and NaN comparisons are all false, so
// the function silently returns '' for a class that HAS a shape — a wrong answer
// that looks exactly like the honest one.
test('non-numeric entries are dropped, not allowed to poison the mean', () => {
  const clean = [12, 15, 18, 19, 21, 22, 24, 25, 26, 28, 28, 30, 31, 33, 34, 35];
  const dirty = clean.concat([null, undefined, NaN, 'x', Infinity]);
  assert.equal(shapeOfScores(dirty), shapeOfScores(clean));
});

test('a non-array never throws', () => {
  for (const bad of [null, undefined, 42, 'scores', {}]) {
    assert.equal(shapeOfScores(bad), '');
  }
});

test('input is not mutated — the caller still owns its array order', () => {
  const s = [80, 20, 50, 90, 10, 60, 30, 70];
  const copy = s.slice();
  shapeOfScores(s);
  assert.deepEqual(s, copy);
});
