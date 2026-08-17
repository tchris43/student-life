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
