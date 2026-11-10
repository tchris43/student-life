// Jev scorer — code counts what Jev decides (shared-todo #378, DARK).
//
// The acceptance cases are Scott's own, from #378 §1 (CS 393, O(2n + 5)). Each test
// names the change that would make it fail.
//
// Run: node --test tests/unit/jev-scorer.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  readJevScorerConfig, loadScorerBank, buildPrincipleQuestions,
  scorePrinciple, scoreLecture, stepVerdictRows, rubricBullets,
} = require('../../lib/probe/jev-scorer.js');

const cfg = readJevScorerConfig({});

const bigO = {
  unit_id: 'p1',
  name: 'Big-O simplification',
  seed: {
    problem: "A colleague says it's O(2n + 5)...",
    answer: 'O(n)',
    rubric: 'x',
    extensions: [{ condition: 'c', answer: 'a', rubric: '- names the dominant term\n- says why the constant drops' }],
  },
  scoring_n: 3,
  scoring_path: [
    { step_key: 's1', kind: 'derivable', element: 'constants', canonical: 'drop constant factors', builds_on: [] },
    { step_key: 's2', kind: 'derivable', element: 'lower order', canonical: 'drop lower-order terms', builds_on: [] },
    { step_key: 's3', kind: 'derivable', element: 'bound', canonical: 'the bound is O(n)', builds_on: ['s1', 's2'] },
    { step_key: 'i1', kind: 'input', leaf_ref: 'leaf', prompt: 'p' },
  ],
};

const ans = (o) => Object.fromEntries(Object.entries(o).map(([k, p]) => [k, { type: 'noul', noul: p }]));

// Counter-example: change the band to `p > theta`, or count uncertain steps in k.
test('Scott right case: all three produced → 3/3 = 100, no gap class', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.91, step__s2: 0.88, step__s3: 0.96, term_gap: 0.1, seed_posed: 0.9 }), cfg);
  assert.deepStrictEqual([r.k, r.n, r.score, r.gapClass], [3, 3, 100, null]);
});

// Counter-example: use scoring_path.length (4, input step included) as n → 25.
test('Scott wrong case: only the conclusion → 1/3 = 33, class concept', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.12, step__s2: 0.09, step__s3: 0.95, term_gap: 0.1, seed_posed: 0.9 }), cfg);
  assert.deepStrictEqual([r.k, r.n, r.score, r.gapClass], [1, 3, 33, 'concept']);
  assert.deepStrictEqual(r.stepVerdicts.map((v) => v.verdict), ['absent', 'absent', 'produced']);
});

// Counter-example: treat 0.40–0.70 as produced, or as absent in the verdict label.
test('uncertain band: 0.40 <= p < 0.70 is reported, not counted; edges are closed below', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.70, step__s2: 0.40, step__s3: 0.3999, term_gap: 0, seed_posed: 1 }), cfg);
  assert.deepStrictEqual(r.stepVerdicts.map((v) => v.verdict), ['produced', 'uncertain', 'absent']);
  assert.strictEqual(r.k, 1);
});

// Counter-example: let a term gap fall through to "concept" when k < n.
test('term_gap >= 0.70 wins over concept', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.1, step__s2: 0.9, step__s3: 0.9, term_gap: 0.8, seed_posed: 1 }), cfg);
  assert.strictEqual(r.gapClass, 'term');
});

// Counter-example: multiply coverage by 0.70 when no extension was posed.
test('extension posed → 0.70·k/n + 0.30·j/m; not posed → pure k/n', () => {
  const a = ans({ step__s1: 0.9, step__s2: 0.1, step__s3: 0.9, ext__0: 0.9, ext__1: 0.2, term_gap: 0, seed_posed: 1 });
  const withExt = scorePrinciple(bigO, a, cfg, { extensionIndex: 0 });
  assert.deepStrictEqual([withExt.j, withExt.m], [1, 2]);
  assert.strictEqual(withExt.score, Math.round(100 * (0.7 * 2 / 3 + 0.3 * 1 / 2)));   // 62
  assert.strictEqual(scorePrinciple(bigO, a, cfg).score, 67);
});

// Counter-example: keep a seed-not-posed principle in the mean.
test('seed_posed < 0.50 → principle omitted from principle_gaps and lecture_score', () => {
  const p1 = scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.9, step__s3: 0.9, term_gap: 0, seed_posed: 0.9 }), cfg);
  const p2 = scorePrinciple({ ...bigO, unit_id: 'p2' }, ans({ step__s1: 0, step__s2: 0, step__s3: 0, term_gap: 0, seed_posed: 0.3 }), cfg);
  const lec = scoreLecture([p1, p2]);
  assert.strictEqual(lec.lecture_score, 100);
  assert.deepStrictEqual(lec.principle_gaps, [{ principle_id: 'p1', score: 100 }]);
  assert.deepStrictEqual(lec.omitted, [{ principle_id: 'p2', reason: 'seed_not_posed' }]);
});

// Counter-example: return 0 (or NaN) instead of null when nothing was measurable.
test('no derivable steps / nothing probed → null, never a phantom 0', () => {
  const r = scorePrinciple({ unit_id: 'old', scoring_path: [] }, ans({ term_gap: 0, seed_posed: 1 }), cfg);
  assert.strictEqual(r.score, null);
  assert.strictEqual(scoreLecture([r]).lecture_score, null);
});

// Counter-example: default a missing answer to 0 (silently "absent").
test('a step with no Jev answer throws instead of scoring absent', () => {
  assert.throws(() => scorePrinciple(bigO, ans({ step__s1: 0.9, term_gap: 0, seed_posed: 1 }), cfg), /no answer for p1\/s2/);
});

test('questions: one per derivable step with its canonical; extension bullets only when posed', () => {
  const bank = loadScorerBank();
  const { questions } = buildPrincipleQuestions(bigO, bank);
  assert.deepStrictEqual(Object.keys(questions).sort(), ['seed_posed', 'step__s1', 'step__s2', 'step__s3', 'term_gap']);
  assert.match(questions.step__s2.instructions, /drop lower-order terms/);
  const withExt = buildPrincipleQuestions(bigO, bank, { extensionIndex: 0 }).questions;
  assert.match(withExt.ext__1.instructions, /says why the constant drops/);
});

test('rubricBullets: bulleted lines split; an unbulleted rubric is one bullet', () => {
  assert.deepStrictEqual(rubricBullets('- a\n* b\n2) c\n'), ['a', 'b', 'c']);
  assert.deepStrictEqual(rubricBullets('one whole sentence'), ['one whole sentence']);
});

test('stepVerdictRows: one row per (unit, step) carrying p, verdict and turn ids', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.5, step__s3: 0.1, term_gap: 0, seed_posed: 1 }), cfg);
  const rows = stepVerdictRows('sess', [r], cfg, { p1: [11, 13] });
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual(rows[1], { session_id: 'sess', unit_id: 'p1', step_key: 's2', p: 0.5, verdict: 'uncertain', theta: 0.70, jev_model: 'jev-1.13.0', turn_ids: [11, 13] });
  // Counter-example: drop theta/jev_model → every insert hits migration 116's NOT NULL.
});

// Counter-example: write rows for a principle whose seed was never posed.
test('stepVerdictRows: an omitted (never-posed) principle writes no rows', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.1, step__s2: 0.1, step__s3: 0.1, term_gap: 0, seed_posed: 0.2 }), cfg);
  assert.deepStrictEqual(stepVerdictRows('sess', [r], cfg), []);
});

test('config reads env overrides and falls back to Scott defaults', () => {
  assert.deepStrictEqual(readJevScorerConfig({ JEV_THETA: '0.8' }).theta, 0.8);
  assert.deepStrictEqual(readJevScorerConfig({ JEV_THETA: 'junk' }).theta, 0.70);
});
