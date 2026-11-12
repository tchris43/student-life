// @covers L44
// Taylor (2026-11-13): "a repo script that takes a probe material, runs every seed and
// extension's code, and flags any answer key whose stated output doesn't match."
//
// The cases are the first CS 111 carve's real wrong keys (staging material d565367a,
// fixed in place on 2026-11-10 — commit 4581194 lists them). The code is the shipped
// code; only the answer fields are put back to what the carve first wrote.
//
// Counter-example (run): make checkPayload treat every output as matching → the three
// "flags" tests go red; drop the programs-file branch → the extension test goes red.

const test = require('node:test');
const assert = require('node:assert');
const { checkPayload } = require('../../lib/answer-key-check');
const example = require('../../materials/example.json').material;

const clone = (x) => JSON.parse(JSON.stringify(x));
const seq = 0; const alias = 4; // unit indexes in the first carve

// The first carve's keys, as it shipped them.
function firstCarveAsShipped() {
  const m = clone(example);
  m.decomposition[seq].seed.answer = '`3.75 303030` — Wait — recompute carefully — Correct answer: `4.0 323232`';
  m.decomposition[seq].seed.extensions[0].answer = '`1 141414`. The range gives 14, 11, 8, 5, 2 …';
  m.decomposition[alias].seed.answer = '`6 4 4`';
  return m;
}

// The extension changes the code in words ("the step is changed to range(14, 0, -3) and
// the division to y//8"), so its program is written out in the programs file.
const PROGRAMS = {
  'decomposition[0].seed.extensions[0]': {
    program: 'total = 0\nfor n in range(14, 0, -3):\n    total += n\nvals = [y//8 for y in range(100)]\nprint(vals[total], str(total) * 3)\n',
    claims: '1 141414',
  },
};

const byWhere = (rows) => Object.fromEntries(rows.map((r) => [r.where, r]));

test('given the first carve\'s sequence seed keyed "3.75 303030", when the answer keys are checked, then that key is flagged with the real output 4.0 323232', () => {
  const r = byWhere(checkPayload(firstCarveAsShipped()))['decomposition[0].seed'];
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.claimed, '3.75 303030');
  assert.equal(r.actual, '4.0 323232');
});

test('given the first carve\'s alias seed keyed "6 4 4", when the answer keys are checked, then that key is flagged with the real output 6 5 4', () => {
  const r = byWhere(checkPayload(firstCarveAsShipped()))['decomposition[4].seed'];
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '6 5 4');
});

test('given an extension that changes the code in words and a programs-file entry for it keyed "1 141414", when checked, then it is flagged with the real output 5 404040', () => {
  const r = byWhere(checkPayload(firstCarveAsShipped(), { programs: PROGRAMS }))['decomposition[0].seed.extensions[0]'];
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '5 404040');
});

test('given the same extension with no programs-file entry, when checked, then it is reported unchecked, never passed', () => {
  const r = byWhere(checkPayload(firstCarveAsShipped()))['decomposition[0].seed.extensions[0]'];
  assert.equal(r.verdict, 'unchecked');
  assert.match(r.reason, /in words/);
});

test('given the corrected keys, when checked, then none of those items is flagged', () => {
  const fixed = clone(example);
  const programs = { 'decomposition[0].seed.extensions[0]': { ...PROGRAMS['decomposition[0].seed.extensions[0]'], claims: '5 404040' } };
  const rows = checkPayload(fixed, { programs });
  assert.deepEqual(rows.filter((r) => r.verdict === 'mismatch').map((r) => r.where), []);
  const w = byWhere(rows);
  for (const k of ['decomposition[0].seed', 'decomposition[0].seed.extensions[0]', 'decomposition[4].seed']) assert.equal(w[k].verdict, 'ok', k);
});
