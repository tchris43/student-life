// #344 item 2 — what makes a probe carve publishable.
//
// The probe now carves on `decompose_source`, the Master Decomposer's contract. But
// a probe is NOT a project: it has no curriculum, no spine, no mastery archetype, no
// standard of mastery, and deliberately no `tension` (a probe opens on a problem,
// not a bet). Running the project validator over it would reject every correct probe
// carve; running nothing would let a broken one reach a professor.
//
// WHAT A BROKEN CARVE COSTS. It is silent at carve time and loud in front of a
// class: a node with no seed is a principle the Gap-Finder cannot ask about; a
// missing `scoring_n` makes k/n read NaN in the Scorer; a `step_key` colliding with
// a `unit_id` makes two different things answer to one name in the scoring path.
//
// SCOTT'S #300 SPLIT IS HONOURED HERE, and it is the subtle one: a MISSING
// scoring_n is a hard reject (k/n goes NaN — genuinely broken), while a MISMATCH
// between scoring_n and the derivable count is a WARNING, not a rejection. The count
// drifts run to run and blocking a real carve on drift was the wrong trade.
//
// Run: node --test tests/unit/probe-carve-validate.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validateProbeCarve } = require('../../lib/probe-carve-validate.js');

const NODE = (id) => ({
  unit_id: id,
  label: 'Principle ' + id,
  depends_on: [],
  open_question: 'What holds this up?',
  scoring_n: 1,
  scoring_path: [
    { step_key: id + '_s1', kind: 'input', prompt: 'the term', leaf_ref: id + '_lf1' },
    { step_key: id + '_s2', kind: 'derivable', element: 'the move', prompt: 'why?', canonical: 'because', builds_on: [id + '_s1'] },
  ],
  leaves: [{ leaf_key: id + '_lf1', label: 'a term', canonical_text: 'its meaning', class: 'term', kind: 'recall', input: true }],
  seed: { problem: 'A problem.', answer: 'An answer.', rubric: 'A rubric.', extensions: [{ condition: 'if', answer: 'a', rubric: 'r' }] },
});

const CARVE = () => ({
  depth_target: 'exam level',
  decomposed_source_material: 'facts and links',
  decomposition: [NODE('u1'), NODE('u2')],
});

const v = (c) => validateProbeCarve(c === undefined ? CARVE() : c);

test('a well-formed probe carve validates clean', () => {
  const r = v();
  assert.equal(r.valid, true, JSON.stringify(r.errors));
  assert.deepEqual(r.warnings, []);
});

// ── what a probe does NOT need ───────────────────────────────────────

test('a probe carve is not required to carry project-arc fields', () => {
  // The counter-example that makes this test load-bearing: point the PROJECT
  // validator at a probe carve and every one of these absences is an error, so every
  // correct probe carve is rejected.
  const r = v();
  assert.equal(r.valid, true);
  const joined = r.errors.join(' ');
  for (const absent of ['curriculum', 'spine', 'mastery_archetype', 'standard_of_mastery']) {
    assert.equal(joined.includes(absent), false, `must not demand ${absent}`);
  }
});

test('tension is rejected — a probe opens on a problem, not a bet', () => {
  const c = CARVE();
  c.decomposition[0].tension = { instances: [] };
  const r = v(c);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /tension/.test(e)));
});

// ── what a probe DOES need ───────────────────────────────────────────

test('a node with no seed is rejected', () => {
  const c = CARVE();
  delete c.decomposition[1].seed;
  const r = v(c);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /u2/.test(e) && /seed/.test(e)));
});

test('a seed missing answer, rubric or problem is rejected', () => {
  for (const field of ['problem', 'answer', 'rubric']) {
    const c = CARVE();
    delete c.decomposition[0].seed[field];
    assert.equal(v(c).valid, false, `${field} must be required`);
  }
});

test('an extension missing any of condition/answer/rubric is rejected', () => {
  // Scott: "never emit an extension missing one." A half-formed extension reaches
  // the Scorer as a gradeable item with no key.
  for (const field of ['condition', 'answer', 'rubric']) {
    const c = CARVE();
    delete c.decomposition[0].seed.extensions[0][field];
    assert.equal(v(c).valid, false, `extension.${field} must be required`);
  }
});

test('an empty extensions array is fine', () => {
  const c = CARVE();
  c.decomposition[0].seed.extensions = [];
  assert.equal(v(c).valid, true);
});

test('a missing open_question is rejected', () => {
  const c = CARVE();
  delete c.decomposition[0].open_question;
  assert.equal(v(c).valid, false);
});

test('a missing top-level depth_target is rejected', () => {
  const c = CARVE();
  delete c.depth_target;
  const r = v(c);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /depth_target/.test(e)));
});

// ── scoring_n: Scott's #300 split ────────────────────────────────────

test('a MISSING scoring_n is a hard reject', () => {
  // k/n reads NaN downstream. Genuinely broken, not drift.
  const c = CARVE();
  delete c.decomposition[0].scoring_n;
  const r = v(c);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /scoring_n/.test(e)));
});

test('a MISMATCHED scoring_n is a WARNING, not a rejection', () => {
  // #300: the count drifts run to run, and blocking a real carve on drift was the
  // wrong trade. This is the assertion that would flip if someone "tightened" it.
  const c = CARVE();
  c.decomposition[0].scoring_n = 5;   // actual derivable count is 1
  const r = v(c);
  assert.equal(r.valid, true, 'a mismatch must not reject');
  assert.ok(r.warnings.some((w) => /scoring_n/.test(w) && /u1/.test(w)), r.warnings.join('; '));
});

// ── step shape ───────────────────────────────────────────────────────

test('a derivable step missing element, canonical or builds_on is rejected', () => {
  for (const field of ['element', 'canonical', 'builds_on']) {
    const c = CARVE();
    delete c.decomposition[0].scoring_path[1][field];
    assert.equal(v(c).valid, false, `derivable step needs ${field}`);
  }
});

test('an input step must carry leaf_ref and must NOT carry canonical', () => {
  const a = CARVE();
  delete a.decomposition[0].scoring_path[0].leaf_ref;
  assert.equal(v(a).valid, false, 'input step needs leaf_ref');

  const b = CARVE();
  b.decomposition[0].scoring_path[0].canonical = 'the answer';
  const r = v(b);
  assert.equal(r.valid, false, 'an input step carrying a canonical is a leaked answer in the wrong slot');
});

test('an input step whose leaf_ref names no leaf is rejected', () => {
  const c = CARVE();
  c.decomposition[0].scoring_path[0].leaf_ref = 'nope';
  assert.equal(v(c).valid, false);
});

// ── key disjointness ─────────────────────────────────────────────────

test('a step_key colliding with a unit_id is rejected', () => {
  // Two different things answering to one name in the scoring path. Scott calls the
  // disjointness out three separate times in the prompt.
  const c = CARVE();
  c.decomposition[0].scoring_path[0].step_key = 'u2';
  const r = v(c);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /u2/.test(e)));
});

test('a leaf_key colliding with a unit_id is rejected', () => {
  const c = CARVE();
  c.decomposition[0].leaves[0].leaf_key = 'u2';
  assert.equal(v(c).valid, false);
});

test('duplicate unit_ids are rejected', () => {
  const c = CARVE();
  c.decomposition[1].unit_id = 'u1';
  assert.equal(v(c).valid, false);
});

test('a depends_on naming a unit that does not exist is rejected', () => {
  const c = CARVE();
  c.decomposition[1].depends_on = ['ghost'];
  assert.equal(v(c).valid, false);
});

// ── robustness ───────────────────────────────────────────────────────

test('an empty or malformed carve is rejected, never thrown on', () => {
  for (const bad of [null, undefined, {}, 'nope', { decomposition: [] }, { decomposition: 'x' }]) {
    const r = validateProbeCarve(bad);
    assert.equal(r.valid, false);
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  }
});
