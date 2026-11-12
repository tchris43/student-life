// @covers L44
// The 12 answer-key errors found on 2026-11-11, as listed with their originals in
// docs/handoff/answer-key-errors-2026-11-11.md (Taylor 2026-11-13: "use them as test
// cases, and flag keys that state more than one candidate output or self-correct").
//
// Second carve (958f3109, cases 6–11): the fixture is the live material AFTER its
// patch; each test puts one original key back. The programs file supplies the code.
// First carve (14c0c83e): that material no longer exists on either database, so cases
// 1, 3, 4, 5 have no code to run — NOT covered here. Case 2 needs only its text.
// Case 12 (a garbled sentence whose conclusion is right) is not mechanically detectable.
//
// Counter-examples (run): drop the SELF_CORRECTS test → cases 2, 6, 8, 10 go red;
// drop unknownCalls → case 11 goes red; drop linkReprToStr from norm → the print-form test goes red.

const test = require('node:test');
const assert = require('node:assert');
const { checkPayload, selfCorrects } = require('../../lib/answer-key-check');
const patched = require('../fixtures/answer-keys/cs111-958f3109-patched.json');
const PROGRAMS = require('../../materials/checks/958f3109.programs.json');

const clone = (x) => JSON.parse(JSON.stringify(x));
const at = (rows, where) => rows.find((r) => r.where === where);

// Put one original key back, and copy its FIRST stated output into the programs file's
// `claims`, the way a person copying the key would.
function withOriginal(where, answer, claims) {
  const m = clone(patched);
  const [, u, ext] = where.match(/decomposition\[(\d+)\]\.seed(?:\.extensions\[(\d+)\])?/);
  const seed = m.decomposition[Number(u)].seed;
  if (ext == null) seed.answer = answer; else seed.extensions[Number(ext)].answer = answer;
  const programs = clone(PROGRAMS);
  if (claims != null) programs[where] = { ...programs[where], claims };
  return at(checkPayload(m, { programs }), where);
}
const flagged = (row, re) => (row.flags || []).some((f) => re.test(f));

test('case 6 — given tree_gather\'s seed keyed "40 3 4 … four? No: … Final answer: 40 4 3", when checked, then it is WRONG (code gives 40 4 3) and flagged as self-correcting', () => {
  const r = withOriginal('decomposition[1].seed', '40 3 4. total(oak) adds every label… so four? No: the deepest path has 4 levels. Final answer: 40 4 3', '40 3 4');
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '40 4 3');
  assert.ok(flagged(r, /corrects itself/), JSON.stringify(r.flags));
});

test('case 7 — given tree_gather\'s deepest extension keyed "3." that later concludes 4, when checked, then it is WRONG (code gives 4) and flagged as stating more than one output', () => {
  const r = withOriginal('decomposition[1].seed.extensions[0]', '3. The merge is max instead of sum… counting levels from the root, the deepest path gives 4.', '3');
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '4');
  assert.ok(flagged(r, /more than one candidate output/), JSON.stringify(r.flags));
});

test('case 8 — given tree_descent\'s max-with-size extension keyed "[2, 6, 7] — strictly, … [2, 6, 0]", when checked, then it is WRONG and flagged as self-correcting', () => {
  const r = withOriginal('decomposition[3].seed.extensions[0]', '[2, 6, 7] — strictly, with max and the size key the walk ends at [2, 6, 0].', '[2, 6, 7]');
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '[2, 6, 0]');
  assert.ok(flagged(r, /corrects itself/));
});

test('case 9 — given link_recursive_build\'s base-case extension keyed Link(5, Link(1, Link(6))), when checked, then it is WRONG: the code gives Link(5, Link(1, Link(6, Link(2))))', () => {
  const r = withOriginal('decomposition[5].seed.extensions[1]', 'Link(5, Link(1, Link(6))). The alternation stops early.', 'Link(5, Link(1, Link(6)))');
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '<5 1 6 2>');
});

test('case 10 — given dict_comprehension\'s seed keyed "3 20 False 20 … wait … Final display: 3 20 False 18", when checked, then it is WRONG and flagged as self-correcting', () => {
  const r = withOriginal('decomposition[7].seed', '3 20 False 20. The key x % 3… wait, the last value is overwritten. Final display: 3 20 False 18', '3 20 False 20');
  assert.equal(r.verdict, 'mismatch');
  assert.equal(r.actual, '3 20 False 18');
  assert.ok(flagged(r, /corrects itself/));
});

test('case 11 — given the vocabulary seed asking about ways(s, n) in a material that only defines count_to, when checked, then it is flagged for calling a function no seed defines', () => {
  const m = clone(patched);
  m.decomposition[8].seed.problem = m.decomposition[8].seed.problem + ' (e) ways(s, n) tries every take-or-leave choice.';
  const r = at(checkPayload(m, { programs: PROGRAMS }), 'decomposition[8].seed');
  assert.ok(flagged(r, /calls ways\b/), JSON.stringify(r.flags));
});

test('case 2 — given a key that reads "returns Link(5, Link(3)) — no: the correct return is Link(8, Link(3))", then it is flagged as self-correcting (text only; its material is gone)', () => {
  assert.equal(selfCorrects('(i), and the call returns Link(5, Link(3)) — no: the correct return is Link(8, Link(3))'), true);
});

test('given the live material as patched, when checked with its programs file, then nothing is WRONG or flagged, and the two Link keys pass in either print form', () => {
  const rows = checkPayload(patched, { programs: PROGRAMS });
  assert.deepEqual(rows.filter((r) => r.verdict === 'mismatch' || r.flags).map((r) => r.where), []);
  // link_walker and link_recursive_build: key in Link(…) form, print shows <…>. Same list.
  assert.equal(at(rows, 'decomposition[4].seed').verdict, 'ok');
  assert.equal(at(rows, 'decomposition[5].seed').verdict, 'ok');
});

test('given an ordinary key with no correction words, then it is not flagged as self-correcting', () => {
  assert.equal(selfCorrects('3 2 True True'), false);
  assert.equal(selfCorrects('No — when every candidate scores equally, the first one wins.'), false);
});
