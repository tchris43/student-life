// @covers L32
//
// THE BUG (persona run 2026-11-10, staging): a generated challenge problem showed the
// student Example 1 with output [16, 15, 14, 10] when the right answer is
// [17, 16, 15, 10], and its explanation carried the generator's own scratch work:
// "...wait let me recalculate: ...". The reference solution was correct and passed
// every check — the verifier runs the reference against the brute force on the TESTS,
// and never looked at the EXAMPLES, which are model-typed and shown verbatim.
//
// Given a generated problem,
// when its examples are shown to the student,
// then each example's output equals the reference solution's output on that input,
// and no generator text appears.
//
// The model is faked with the exact problem staging generated (fixture); the sandbox
// is the real one (local Skulpt, free).
//
// Counter-examples (seen red 2026-11-10):
//   - leave examples as the model wrote them → output [16, 15, 14, 10], red.
//   - fill outputs but keep the model's explanation → "wait let me recalculate", red.
//
// Run: node --test tests/verify/challenge-example-shows-wrong-output.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { generateProblem } = require('../../lib/probe/modes/challenge/generate.js');
const { verifyProblem, runPython, PY_SHIM, stripImports } = require('../../lib/python-sandbox.js');
const STAGING = require('../fixtures/challenge/k-highest-segments-staging-2026-11-10.json');

const fakeModel = (reply) => async (sys, msgs, tool) => ({ content: [{ type: 'tool_use', name: tool.name, input: JSON.parse(JSON.stringify(reply)) }] });

async function referenceOn(p, input) {
  const r = await runPython({ code: PY_SHIM + '\n' + stripImports(p.reference_solution), calls: [{ fn: p.function_name, args: input }] });
  assert.ok(r.results[0].ok, 'the reference runs on the example input');
  return r.results[0].value;
}

test("every example shown to the student carries the reference solution's own output", async () => {
  const p = await generateProblem({ difficulty: 'Medium' }, { callModelWithTool: fakeModel(STAGING), verifyProblem });
  assert.equal(p.examples.length, 2, 'both examples are kept');
  for (const ex of p.examples) assert.deepEqual(ex.output, await referenceOn(STAGING, ex.input));
  assert.deepEqual(p.examples[0].output, [17, 16, 15, 10]);
});

test('no generator scratch work reaches the student', async () => {
  const p = await generateProblem({ difficulty: 'Medium' }, { callModelWithTool: fakeModel(STAGING), verifyProblem });
  for (const ex of p.examples) assert.doesNotMatch(String(ex.explanation || ''), /wait|recalculate/i);
});

test("an example the model got right keeps the model's explanation", async () => {
  const p = await generateProblem({ difficulty: 'Medium' }, { callModelWithTool: fakeModel(STAGING), verifyProblem });
  assert.equal(p.examples[1].explanation, STAGING.examples[1].explanation);
});
