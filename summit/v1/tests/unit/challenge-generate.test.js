// CM-11a — the problem generator (lib/probe/modes/challenge/generate.js). The model is
// faked; the verification is the REAL sandbox (free, local Skulpt).
// Run: node --test tests/unit/challenge-generate.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { generateProblem } = require('../../lib/probe/modes/challenge/generate.js');
const { verifyProblem } = require('../../lib/python-sandbox.js');

const GOOD = {
  title: 'Quiet Stretch', statement: 'Longest stretch with sum at most k.', function_name: 'longest_quiet', returns: 'int',
  params: [{ name: 'nums', type: 'list[int]' }, { name: 'k', type: 'int' }], constraints: ['1 <= n <= 100000'],
  approaches: [{ name: 'greedy', rung: 'wrong' }, { name: 'all subarrays', rung: 'heavy' }, { name: 'window', rung: 'tight' }],
  hints: ['h1', 'h2', 'h3'], key_insight: 'monotonic sums',
  reference_solution: 'def longest_quiet(nums, k):\n    best = 0\n    s = 0\n    l = 0\n    for r in range(len(nums)):\n        s += nums[r]\n        while s > k:\n            s -= nums[l]\n            l += 1\n        best = max(best, r - l + 1)\n    return best',
  brute_force: 'def brute(nums, k):\n    best = 0\n    for i in range(len(nums)):\n        for j in range(i, len(nums)):\n            if sum(nums[i:j + 1]) <= k:\n                best = max(best, j - i + 1)\n    return best',
  gen_small: 'def gen(rnd):\n    n = rnd.randint(0, 8)\n    return {"nums": [rnd.randint(0, 5) for _ in range(n)], "k": rnd.randint(0, 10)}',
  tests: [{ input: { nums: [1, 2, 1, 0, 3], k: 3 } }, { input: { nums: [5], k: 1 } }, { input: { nums: [0, 0, 0], k: 0 } }, { input: { nums: [9, 9], k: 2 } },
    { input: { nums: [1, 1, 1, 1], k: 4 } }, { input: { nums: [3, 1, 2], k: 3 } }, { input: { nums: [4, 0, 0, 4], k: 0 } }, { input: { nums: [2], k: 2 } }],
};
// Off by one: never counts a window that ends exactly at the budget.
const WRONG = { ...GOOD, reference_solution: GOOD.reference_solution.replace('while s > k', 'while s >= k') };

function fakeModel(replies) {
  const prompts = [];
  return {
    prompts,
    callModelWithTool: async (sys, msgs, tool) => {
      prompts.push(msgs[0].content);
      const r = replies[Math.min(prompts.length - 1, replies.length - 1)];
      if (r instanceof Error) throw r;
      return { content: [{ type: 'tool_use', name: tool.name, input: JSON.parse(JSON.stringify(r)) }] };
    },
  };
}

test('given a generation that checks out, then it is returned verified, with each test\'s expected output filled in', async () => {
  const m = fakeModel([GOOD]);
  const p = await generateProblem({ difficulty: 'Medium', focus: 'sliding window' }, { callModelWithTool: m.callModelWithTool, verifyProblem });
  assert.ok(p.verified && p.verified.checked > 0);
  assert.equal(p.tests[0].output, '3', 'the sandbox reports outputs as Python repr text, like the prototype');
  assert.equal(p.difficulty, 'Medium');
  assert.equal(p.focus, 'sliding window');
  assert.match(m.prompts[0], /It should test: sliding window\./);
});

test('given a malformed generation, then it retries, up to 3', async () => {
  const m = fakeModel([{ title: 'no code' }, new Error('overloaded'), GOOD]);
  const p = await generateProblem({}, { callModelWithTool: m.callModelWithTool, verifyProblem });
  assert.equal(m.prompts.length, 3);
  assert.equal(p.title, 'Quiet Stretch');
});

test('given a reference that disagrees with the brute force every time, then nothing is returned and the next try is told why', async () => {
  const m = fakeModel([WRONG]);
  await assert.rejects(() => generateProblem({}, { callModelWithTool: m.callModelWithTool, verifyProblem }), (e) => e.code === 'unverified');
  assert.equal(m.prompts.length, 3);
  assert.match(m.prompts[1], /Don't reuse this idea, it failed verification: Quiet Stretch:/);
  // COUNTER-EXAMPLE: return the problem when verification fails (the prototype's no-runtime
  // path) and a wrong reference reaches students.
});

test('given the sandbox itself fails, then that is a failed try, never a pass', async () => {
  const m = fakeModel([GOOD]);
  await assert.rejects(() => generateProblem({}, { callModelWithTool: m.callModelWithTool, verifyProblem: async () => { throw new Error('worker died'); } }), (e) => e.code === 'unverified');
});
