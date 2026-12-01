// Jev scorer — code counts what Jev decides (shared-todo #378, DARK).
//
// The acceptance cases are Scott's own, from #378 §1 (CS 393, O(2n + 5)), updated to
// his #389 answers (2026-11-20) and #394 (2026-11-27): no extension on the probe
// (score = k/n), NO term question (gap class = concept | none), and a principle whose
// seed was never posed is "partial evidence": counted on produced links only, nothing missing.
// Each test names the change that would make it fail.
//
// Run: node --test tests/unit/jev-scorer.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const {
  readJevScorerConfig, loadScorerBank, buildPrincipleQuestions,
  scorePrinciple, scoreLecture, stepVerdictRows,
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
const posed = { seedPosed: true };

// Counter-example: change the band to `p > theta`, or count uncertain steps in k.
test('Scott right case: all three produced, term used correctly → 3/3 = 100, class none', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.91, step__s2: 0.88, step__s3: 0.96, term_used: 0.9 }), cfg, posed);
  assert.deepStrictEqual([r.k, r.n, r.score, r.gapClass], [3, 3, 100, 'none']);
});

// Counter-example: use scoring_path.length (4, input step included) as n → 25.
test('Scott wrong case: only the conclusion → 1/3 = 33, class concept', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.12, step__s2: 0.09, step__s3: 0.95, term_used: 0.9 }), cfg, posed);
  assert.deepStrictEqual([r.k, r.n, r.score, r.gapClass], [1, 3, 33, 'concept']);
  assert.deepStrictEqual(r.stepVerdicts.map((v) => v.verdict), ['absent', 'absent', 'produced']);
});

// Counter-example: treat 0.40–0.70 as produced, or as absent in the verdict label.
test('uncertain band: 0.40 <= p < 0.70 is reported, not counted; edges are closed below', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.70, step__s2: 0.40, step__s3: 0.3999, term_used: 1 }), cfg, posed);
  assert.deepStrictEqual(r.stepVerdicts.map((v) => v.verdict), ['produced', 'uncertain', 'absent']);
  assert.strictEqual(r.k, 1);
});

// #394 change 1: the term question is dropped entirely.
// Counter-example: keep a term check, or ever return class 'term'.
test('gap class is only concept or none; a low term answer cannot create a term gap', () => {
  const allLinks = { step__s1: 0.9, step__s2: 0.9, step__s3: 0.9 };
  assert.strictEqual(scorePrinciple(bigO, ans({ ...allLinks, term_used: 0.2 }), cfg, posed).gapClass, 'none');
  assert.strictEqual(scorePrinciple(bigO, ans({ ...allLinks, step__s1: 0.1 }), cfg, posed).gapClass, 'concept');
});

// #389 pick 2: no extension on the probe at all.
// Counter-example: keep the 0.70·k/n + 0.30·j/m blend, or ask extension questions.
test('no extension on the probe: score = k/n and no extension question is asked', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.1, step__s3: 0.9, term_used: 1 }), cfg, posed);
  assert.strictEqual(r.score, 67);
  const { questions } = buildPrincipleQuestions(bigO, loadScorerBank());
  assert.deepStrictEqual(Object.keys(questions).sort(), ['step__s1', 'step__s2', 'step__s3']);
  assert.match(questions.step__s2.instructions, /drop lower-order terms/);
});

// #389 pick 4: n = derivable links; a mismatch with scoring_n is flagged, not fatal.
// Counter-example: set n = scoring_n (k could exceed n), or drop the flag.
test('n is the derivable-link count; a disagreeing scoring_n is flagged', () => {
  const drifted = { ...bigO, scoring_n: 2 };
  const r = scorePrinciple(drifted, ans({ step__s1: 0.9, step__s2: 0.9, step__s3: 0.9, term_used: 1 }), cfg, posed);
  assert.deepStrictEqual([r.n, r.score], [3, 100]);
  assert.deepStrictEqual(r.nMismatch, { scoring_n: 2, derivable: 3 });
  assert.strictEqual(scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.9, step__s3: 0.9, term_used: 1 }), cfg, posed).nMismatch, null);
});

// #394 change 2. Scott's Econ 378 case: seed not asked, his strong answer still earns links.
// Counter-example: score the unasked principle 0 or "absent", or average it into the lecture.
test('seed never posed → partial evidence: produced links counted, nothing missing, out of the lecture mean', () => {
  const p1 = scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.9, step__s3: 0.9 }), cfg, posed);
  const p2 = scorePrinciple({ ...bigO, unit_id: 'p2' }, ans({ step__s1: 0.9, step__s2: 0.1, step__s3: 0.2 }), cfg, { seedPosed: false });
  assert.deepStrictEqual([p2.partial, p2.k, p2.score, p2.gapClass], [true, 1, null, null]);
  const lec = scoreLecture([p1, p2]);
  assert.strictEqual(lec.lecture_score, 100);
  assert.deepStrictEqual(lec.principle_gaps, [{ principle_id: 'p1', score: 100 }]);
  assert.deepStrictEqual(lec.gap_classes, [{ principle_id: 'p1', class: 'none' }]);
  assert.deepStrictEqual(lec.partial_evidence, [{
    principle_id: 'p2', produced_links: 1,
    professor_label: 'different question asked — partial evidence',
    student_label: 'this was covered with a different question',
  }]);
});

// Counter-example: return 0 (or NaN) instead of null when nothing was measurable.
test('no derivable steps / nothing probed → null, never a phantom 0', () => {
  const r = scorePrinciple({ unit_id: 'old', scoring_path: [] }, ans({ term_used: 1 }), cfg, posed);
  assert.strictEqual(r.score, null);
  assert.strictEqual(scoreLecture([r]).lecture_score, null);
});

// Counter-example: default a missing answer to 0 (silently "absent").
test('a step with no Jev answer throws instead of scoring absent', () => {
  assert.throws(() => scorePrinciple(bigO, ans({ step__s1: 0.9, term_used: 1 }), cfg, posed), /no answer for p1\/s2/);
});

test('stepVerdictRows: one row per (unit, step) carrying p, verdict and turn ids', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.5, step__s3: 0.1, term_used: 1 }), cfg, posed);
  const rows = stepVerdictRows('sess', [r], cfg, { p1: [11, 13] });
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual(rows[1], { session_id: 'sess', unit_id: 'p1', step_key: 's2', p: 0.5, verdict: 'uncertain', theta: 0.70, jev_model: 'jev-1.14.0', turn_ids: [11, 13], partial_evidence: false });
  // Counter-example: drop theta/jev_model → every insert hits migration 116's NOT NULL.
});

// #394 change 2. Counter-example: write "absent" rows for a partial principle (the student is
// told they missed links never asked), or forget the flag (the professor can't see it is partial).
test('stepVerdictRows: a partial principle writes only its produced links, flagged partial_evidence', () => {
  const r = scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.1, step__s3: 0.5 }), cfg, { seedPosed: false });
  const rows = stepVerdictRows('sess', [r], cfg);
  assert.deepStrictEqual(rows.map((x) => [x.step_key, x.verdict, x.partial_evidence]), [['s1', 'produced', true]]);
  const normal = stepVerdictRows('sess', [scorePrinciple(bigO, ans({ step__s1: 0.9, step__s2: 0.1, step__s3: 0.5 }), cfg, posed)], cfg);
  assert.ok(normal.every((x) => x.partial_evidence === false));
});

// Counter-example: forget the pin, or leave the old 1.13.0 default.
test('config: Scott defaults (jev-1.14.0, whole-session links) and env overrides', () => {
  assert.strictEqual(cfg.model, 'jev-1.14.0');
  assert.strictEqual(cfg.linkScope, 'whole');
  assert.strictEqual(readJevScorerConfig({ JEV_LINK_SCOPE: 'slice' }).linkScope, 'slice');
  assert.strictEqual(readJevScorerConfig({ JEV_LINK_SCOPE: 'junk' }).linkScope, 'whole');
  assert.deepStrictEqual(readJevScorerConfig({ JEV_THETA: '0.8' }).theta, 0.8);
  assert.deepStrictEqual(readJevScorerConfig({ JEV_THETA: 'junk' }).theta, 0.70);
});
