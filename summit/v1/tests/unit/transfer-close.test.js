const test = require('node:test');
const assert = require('node:assert');
const { pickClosingProblem } = require('../../lib/transfer-close');

const twoSeeds = {
  seeds: [
    { problem: 'Triple Step: n stairs, hops of 1, 2, or 3.', rubric: 'R1', answer: 'A1',
      extensions: [{ condition: 'No two consecutive 3-hops.', rubric: 'RX', answer: 'AX' }] },
    { problem: 'Given this naive Fibonacci, derive its runtime.', code: 'int fib(int i){...}',
      rubric: 'R2', answer: 'A2', extensions: [] },
  ],
};

test('two seeds: closes on the seed the scan did NOT open with', () => {
  const pick = pickClosingProblem(twoSeeds, 0);
  assert.strictEqual(pick.source, 'seed');
  assert.strictEqual(pick.seedIndex, 1);
  assert.match(pick.problem, /naive Fibonacci/);
  assert.strictEqual(pick.rubric, 'R2');
});

// Counter-example: this fails if the picker ever hard-codes seed 1 as the closer
// instead of reading which seed the scan actually opened with.
test('the choice follows the opening seed, not a fixed index', () => {
  const pick = pickClosingProblem(twoSeeds, 1);
  assert.strictEqual(pick.seedIndex, 0);
  assert.match(pick.problem, /Triple Step/);
});

test('the code block rides along with the problem that references it', () => {
  const pick = pickClosingProblem(twoSeeds, 0);
  assert.match(pick.problem, /int fib/);
});

test('one seed: falls back to its first extension', () => {
  const oneSeed = { seeds: [twoSeeds.seeds[0]] };
  const pick = pickClosingProblem(oneSeed, 0);
  assert.strictEqual(pick.source, 'extension');
  assert.strictEqual(pick.problem, 'No two consecutive 3-hops.');
  assert.strictEqual(pick.rubric, 'RX');
});

test('one seed with no extensions → null (caller closes as it does today)', () => {
  assert.strictEqual(pickClosingProblem({ seeds: [{ problem: 'only one', extensions: [] }] }, 0), null);
});

test('no payload, no seeds, junk → null, never a throw', () => {
  assert.strictEqual(pickClosingProblem(null, 0), null);
  assert.strictEqual(pickClosingProblem({}, 0), null);
  assert.strictEqual(pickClosingProblem({ seeds: [] }, 0), null);
  assert.strictEqual(pickClosingProblem({ seeds: 'nope' }, 0), null);
});

test('a seed with no problem text is skipped, not returned empty', () => {
  const payload = { seeds: [{ problem: 'opener' }, { rubric: 'orphan' }] };
  // seed 1 has no problem → not eligible; no extensions on seed 0 → null.
  assert.strictEqual(pickClosingProblem(payload, 0), null);
});

test('deterministic: same payload and opener always give the same problem', () => {
  const a = pickClosingProblem(twoSeeds, 0);
  const b = pickClosingProblem(twoSeeds, 0);
  assert.deepStrictEqual(a, b);
});

// ── Authored coding close (2026-08-17) ───────────────────────────────────────
// Taylor: the seed close read as an essay ("derive the runtime"), not an
// interview ("write the function under these constraints"). A material with an
// authored closing problem uses it; every other material is untouched, which is
// what keeps this from reshaping the close for non-coding topics.
const { DFS_WITH_MEMOIZATION, lookupClosingProblem } = require('../../lib/misconception-catalog');

test('authored closing problem WINS over the seeds', () => {
  const pick = pickClosingProblem(twoSeeds, 0, DFS_WITH_MEMOIZATION);
  assert.strictEqual(pick.source, 'authored_coding');
  assert.match(pick.problem, /uniquePaths/);
  assert.match(pick.problem, /Constraints:/);
  assert.ok(pick.rubric && pick.rubric.length > 50, 'an authored close must carry its rubric');
  assert.strictEqual(pick.seedIndex, null);
});

// Counter-example: this fails if the authored table is ever consulted for a
// material nobody authored — which would silently change the close for economics,
// finance, or any other non-coding material.
test('a material with nothing authored still uses the seed rule', () => {
  const pick = pickClosingProblem(twoSeeds, 0, 'some-other-material');
  assert.strictEqual(pick.source, 'seed');
  assert.match(pick.problem, /naive Fibonacci/);
});

test('no materialId at all → seed rule, unchanged', () => {
  assert.strictEqual(pickClosingProblem(twoSeeds, 0).source, 'seed');
});

test('the authored DFS close asks for a function under constraints', () => {
  const c = lookupClosingProblem(DFS_WITH_MEMOIZATION);
  assert.strictEqual(c.style, 'coding');
  assert.match(c.problem, /Write the function/);
  // Size bound is what forces the DP: an exponential answer must not pass.
  assert.match(c.problem, /exponential solution will not pass/);
  // The rubric has to name the principles, or the Scorer cannot fold the closing
  // evidence into the same per-principle reads.
  for (const p of ['P2', 'P8', 'P9']) assert.ok(c.rubric.includes(p), `rubric must map ${p}`);
});

test('an authored close carries no answer key (rubric only)', () => {
  assert.strictEqual(pickClosingProblem(twoSeeds, 0, DFS_WITH_MEMOIZATION).answer, null);
});
