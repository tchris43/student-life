// CM-10 — the interview verdict (lib/probe/modes/challenge/verdict.js). The eight cases are
// the prototype's (prototype/interview/test/verdict.test.js, Taylor 2026-10-21 option 2),
// ported unchanged, plus the score boundaries.
// Run: node --test tests/unit/challenge-verdict.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AREAS, verdictOf, weightedVerdict } = require('../../lib/probe/modes/challenge/verdict.js');

const A = (ps, cs, cd, ts) => AREAS.map((a, i) => ({ ...a, p: [ps, cs, cd, ts][i] }));
const cases = [
  ["last run's stuck candidate (20/85/86/83) is capped", A(0.2, 0.85, 0.86, 0.83), { overall: 59, verdict: 'Lean no hire' }],
  ["last run's silent candidate (88/56/93/84) is still a strong hire at 80 (no area under 40)", A(0.88, 0.56, 0.93, 0.84), { overall: 80, verdict: 'Strong hire' }],
  ["last run's commits-fast candidate (25/59/94/71) is capped", A(0.25, 0.59, 0.94, 0.71), { verdict: 'Lean no hire' }],
  ['silent with communication under 40 is capped', A(0.95, 0.3, 0.95, 0.9), { verdict: 'Lean no hire' }],
  ['strong everywhere is a strong hire', A(0.95, 0.95, 0.9, 0.9), { verdict: 'Strong hire' }],
  ['problem solving weighs most: 40% of the score', A(1, 0, 0, 0), { overall: 40 }],
  ['a cap never raises a verdict', A(0.1, 0.1, 0.1, 0.1), { verdict: 'No hire' }],
  ['unscored areas are left out of the average', A(0.9, null, null, null), { overall: 90 }],
];
for (const [name, areas, want] of cases) {
  test(name, () => {
    const got = weightedVerdict(areas);
    for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, `${k}: ${JSON.stringify(got)}`);
  });
}

test('the verdict boundaries: 80, 65 and 50 are inclusive', () => {
  assert.deepEqual([80, 79, 65, 64, 50, 49].map(verdictOf), ['Strong hire', 'Hire', 'Hire', 'Lean no hire', 'Lean no hire', 'No hire']);
});

test('nothing scored → no verdict, never a made-up one', () => {
  assert.deepEqual(weightedVerdict(A(null, null, null, null)), { overall: null, verdict: null, cap: null });
});

test('the cap names the weak area', () => {
  assert.equal(weightedVerdict(A(0.95, 0.3, 0.95, 0.9)).cap, 'Communication under 40');
});
