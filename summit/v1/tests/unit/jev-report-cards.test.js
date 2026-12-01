// The click-through report cards, built from the scored record (no writer needed).
// Student cards carry NO numbers and NO link names; professor cards carry both.
// Run: node --test tests/unit/jev-report-cards.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { buildReportCards } = require('../../lib/probe/jev-report-cards.js');

const nodes = [
  { unit_id: 'u1', name: 'Big-O simplification', scoring_path: [
    { step_key: 's1', kind: 'derivable', element: 'constants drop' },
    { step_key: 's2', kind: 'derivable', element: 'lower-order terms drop' }] },
  { unit_id: 'u2', name: 'Common drivers', scoring_path: [
    { step_key: 's3', kind: 'derivable', element: 'a hidden third factor' }] },
  { unit_id: 'u3', name: 'Supply shifts', scoring_path: [
    { step_key: 's4', kind: 'derivable', element: 'curve moves' },
    { step_key: 's5', kind: 'derivable', element: 'price follows' }] },
  { unit_id: 'u4', name: 'Elasticity', scoring_path: [
    { step_key: 's6', kind: 'derivable', element: 'slope matters' }] },
];
const sv = (key, verdict, p) => ({ step_key: key, verdict, p });
const results = [
  { unit_id: 'u1', k: 2, n: 2, score: 100, gapClass: 'none', partial: false, omitted: false, stepVerdicts: [sv('s1', 'produced', 0.9), sv('s2', 'produced', 0.8)] },
  { unit_id: 'u2', k: 0, n: 1, score: 0, gapClass: 'concept', partial: false, omitted: false, stepVerdicts: [sv('s3', 'absent', 0.1)] },
  { unit_id: 'u3', k: 1, n: 2, score: 50, gapClass: 'concept', partial: false, omitted: false, stepVerdicts: [sv('s4', 'produced', 0.9), sv('s5', 'uncertain', 0.5)] },
  { unit_id: 'u4', k: 1, n: 1, score: null, gapClass: null, partial: true, omitted: true, stepVerdicts: [sv('s6', 'produced', 0.9)] },
];

// Counter-example: put score, k/n, p or an element name into a student card (leaks the answer).
test('student cards carry no numbers and no link names', () => {
  const { student } = buildReportCards(results, nodes);
  const text = JSON.stringify(student);
  assert.ok(!/\d/.test(text.replace(/u\d/g, '')), 'no digits besides unit ids');
  for (const e of ['constants drop', 'lower-order', 'hidden third factor', 'curve moves', 'price follows']) assert.ok(!text.includes(e), e);
});

// Counter-example: call a concept with some links produced "not yet", or a gap "clear".
test('student status: none → clear, some links → building, no links → not_yet, partial → different_question', () => {
  const { student } = buildReportCards(results, nodes);
  assert.deepStrictEqual(student.map((c) => [c.principle_id, c.status]),
    [['u1', 'clear'], ['u2', 'not_yet'], ['u3', 'building'], ['u4', 'different_question']]);
  assert.strictEqual(student[0].name, 'Big-O simplification');
});

// Counter-example: hide the partial label from the professor, or give the partial card a score.
test('professor cards carry k/n, link verdicts, and the partial label with no score', () => {
  const { professor } = buildReportCards(results, nodes);
  assert.deepStrictEqual([professor[2].k, professor[2].n, professor[2].score], [1, 2, 50]);
  assert.deepStrictEqual(professor[2].links, [
    { step_key: 's4', element: 'curve moves', verdict: 'produced', p: 0.9 },
    { step_key: 's5', element: 'price follows', verdict: 'uncertain', p: 0.5 }]);
  assert.strictEqual(professor[3].score, null);
  assert.strictEqual(professor[3].label, 'different question asked — partial evidence');
});

// Counter-example: crash or drop the card when a node has no name.
test('a node with no name falls back to its unit id; an unknown unit is skipped, never invented', () => {
  const r = buildReportCards([results[0]], [{ unit_id: 'u1', scoring_path: nodes[0].scoring_path }]);
  assert.strictEqual(r.student[0].name, 'u1');
  assert.deepStrictEqual(buildReportCards([results[0]], []).student, []);
});
