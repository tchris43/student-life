// CM-11b — the server-side Python sandbox (lib/python-sandbox.js): Skulpt in a worker
// thread, killed at a wall-clock limit (ruling #164), and verifyProblem, the prototype's
// reference-vs-brute-force check run on the server.
//
// Run: node --test tests/unit/python-sandbox.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runPython, verifyProblem } = require('../../lib/python-sandbox.js');

// The eval's problem (experiments/challenge/eval.js PROBLEM), plus the three fields a
// generated problem carries that the eval's hand-written one does not.
const QUIET = {
  function_name: 'longest_quiet',
  params: [{ name: 'nums', type: 'list[int]' }, { name: 'k', type: 'int' }],
  reference_solution: 'def longest_quiet(nums, k):\n    best = 0\n    s = 0\n    l = 0\n    for r in range(len(nums)):\n        s += nums[r]\n        while s > k:\n            s -= nums[l]\n            l += 1\n        best = max(best, r - l + 1)\n    return best',
  brute_force: 'def brute(nums, k):\n    best = 0\n    for i in range(len(nums)):\n        for j in range(i, len(nums)):\n            if sum(nums[i:j + 1]) <= k:\n                best = max(best, j - i + 1)\n    return best',
  gen_small: 'def gen(rnd):\n    n = rnd.randint(0, 8)\n    return {"nums": [rnd.randint(0, 5) for _ in range(n)], "k": rnd.randint(0, 10)}',
  tests: [
    { input: { nums: [1, 2, 1, 0, 3], k: 3 } }, { input: { nums: [5], k: 1 } }, { input: { nums: [], k: 0 } },
    { input: { nums: [0, 0, 0], k: 0 } }, { input: { nums: [9, 9, 9], k: 2 } }, { input: { nums: [1, 1, 1, 1], k: 4 } },
    { input: { nums: [3, 1, 2], k: 3 } }, { input: { nums: [4, 0, 0, 4], k: 0 } },
  ],
};

// ── verifyProblem ───────────────────────────────────────────────────────────

test('given a correct reference, then the problem passes on every edge case and 30 random inputs', async (t) => {
  const t0 = Date.now();
  const v = await verifyProblem(QUIET);
  const ms = Date.now() - t0;
  assert.equal(v.ok, true, v.why);
  assert.equal(v.checked, QUIET.tests.length + 30);
  assert.deepEqual(v.outs, ['3', '0', '0', '3', '0', '4', '2', '2']);
  t.diagnostic(`verifyProblem on the eval problem: ${ms}ms`);
  // COUNTER-EXAMPLE: drop the 30-input random loop from the program and checked is 8.
});

test('given a reference that disagrees with the brute force on one edge case, then the problem is rejected with the case named', async () => {
  // Wrong only when nothing fits: returns 1 instead of 0.
  const wrong = { ...QUIET, reference_solution: QUIET.reference_solution.replace('    return best', '    return best if best > 0 or not nums else 1') };
  const v = await verifyProblem({ ...wrong, tests: [{ input: { nums: [1, 2], k: 3 } }, { input: { nums: [5], k: 1 } }] });
  assert.equal(v.ok, false);
  assert.match(v.why, /MISMATCH \('test 2'/);
  // COUNTER-EXAMPLE: ignore the MISMATCH lines and this problem passes.
});

test('given a problem missing its brute force, then it is rejected before anything runs', async () => {
  const v = await verifyProblem({ ...QUIET, brute_force: '' });
  assert.deepEqual(v, { ok: false, checked: 0, outs: [], why: 'missing fields' });
});

test('given a reference that never returns, then verifyProblem is killed at the limit and says so', async () => {
  const t0 = Date.now();
  const v = await verifyProblem({ ...QUIET, reference_solution: 'def longest_quiet(nums, k):\n    while True:\n        pass' }, { timeoutMs: 1500 });
  assert.equal(v.ok, false);
  assert.match(v.why, /timed out after 1500ms/);
  assert.ok(Date.now() - t0 < 4000, `took ${Date.now() - t0}ms`);
});

// ── runPython ───────────────────────────────────────────────────────────────

test('given code and calls, then each call returns its value, and a call that raises reports its error in its own slot', async () => {
  const r = await runPython({
    code: 'def add(a, b):\n    return a + b\ndef boom():\n    return 1 // 0',
    calls: [{ fn: 'add', args: [2, 3] }, { fn: 'boom', args: [] }, { fn: 'add', args: { a: [1], b: [2] } }],
  });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.results[0], { ok: true, value: 5, repr: '5' });
  assert.equal(r.results[1].ok, false);
  assert.match(r.results[1].error, /ZeroDivisionError/);
  assert.deepEqual(r.results[2], { ok: true, value: [1, 2], repr: '[1, 2]' });
});

test('given code that loops forever, then it is killed at the limit and the call returns', async () => {
  const t0 = Date.now();
  const r = await runPython({ code: 'def spin():\n    while True:\n        pass', calls: [{ fn: 'spin', args: [] }] }, { timeoutMs: 1000 });
  const ms = Date.now() - t0;
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, true);
  assert.equal(r.results[0].ok, false);
  assert.match(r.results[0].error, /timed out after 1000ms/);
  assert.ok(ms < 3000, `took ${ms}ms`);
  // COUNTER-EXAMPLE: remove the setTimeout in runOnce and this test never finishes.
});

test('given code that opens a file or imports os, socket or subprocess, then it fails', async () => {
  const opens = await runPython({ code: 'def peek():\n    return open("package.json").read()', calls: [{ fn: 'peek', args: [] }] });
  assert.equal(opens.results[0].ok, false);
  assert.match(opens.results[0].error, /NameError.*open/);
  for (const mod of ['os', 'socket', 'subprocess']) {
    const r = await runPython({ code: `import ${mod}`, calls: [] });
    assert.equal(r.ok, false, `import ${mod} should fail`);
    assert.match(r.error, new RegExp(`ImportError: No module named ${mod}`));
  }
  // jseval would run raw JavaScript; it is removed, and the context has no process anyway.
  const js = await runPython({ code: 'def esc():\n    return jseval("typeof process")', calls: [{ fn: 'esc', args: [] }] });
  assert.equal(js.results[0].ok, false);
  assert.match(js.results[0].error, /NameError.*jseval/);
  // COUNTER-EXAMPLE: drop 'open' from REMOVED_BUILTINS and Skulpt's open() reaches the read hook instead of NameError.
});

test('given an allowed import (bisect, collections, math), then it works', async () => {
  const r = await runPython({
    code: 'import bisect, math\nfrom collections import deque, Counter\ndef f():\n    return [bisect.bisect_left([1, 2, 3], 2), Counter("aab")["a"], len(deque([1, 2])), math.floor(2.5)]',
    calls: [{ fn: 'f', args: [] }],
  });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.results[0].value, [1, 2, 2, 2]);
});

test('given a syntax error, then it is reported in the result, not thrown', async () => {
  const r = await runPython({ code: 'def broken(:\n    return 1', calls: [{ fn: 'broken', args: [] }] });
  assert.equal(r.ok, false);
  assert.equal(r.timedOut, false);
  assert.match(r.error, /SyntaxError/);
  assert.match(r.results[0].error, /SyntaxError/);
  const v = await verifyProblem({ ...QUIET, reference_solution: 'def longest_quiet(nums, k)\n    return 0' });
  assert.equal(v.ok, false);
  assert.match(v.why, /SyntaxError/);
});
