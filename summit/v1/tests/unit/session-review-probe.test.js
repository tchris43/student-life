// lib/probe/session-review-probe.js — the probe path's input to the shared Session Review (item 7, S3).
// Plan step S3 (notes/session_review_plan_2026-11-13.md): the carve becomes the reference sheet, each move gets
// a principle id (the carve's units), and the reference never reaches student-facing output. Offline.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { probeReviewInput } = require('../../lib/probe/session-review-probe.js');
const { reviewSession } = require('../../lib/probe/session-review.js');
process.env.SESSION_REVIEW = 'dark';   // unset = off (Taylor 14:07)

const PAYLOAD = {
  decomposed_source_material: 'THE WHOLE SOURCE TEXT, which is long and must not be sent to the reviewer twice.',
  decomposition: [
    { unit_id: 'u1', label: 'Tree Structure Access', canonical_branch: { canonical_text: 'A tree is a label and a list of trees.' },
      seed: { problem: 'What is t.branches[1].label?', code: 't = Tree(1, [Tree(2), Tree(3)])', answer: 'The answer is 3, the label of the second branch.', rubric: 'Names the second branch.',
        extensions: [{ condition: 'If t had one branch', answer: 'IndexError, because there is no second branch here.', rubric: 'Says it fails.' }] } },
    { unit_id: 'u2', label: 'Gathering', seed: { problem: 'What does collect(t) return?', answer: 'It returns [1, 2, 3] in preorder, root first.', rubric: 'Root first.' } },
  ],
};
const TRANSCRIPT = [
  { role: 'assistant', content: 'What is t.branches[1].label?' },
  { role: 'user', content: 'It is 2 I think.' },
];

test('given a carve payload, when building the review input, then the principles are its units in order, with their labels', () => {
  const inp = probeReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, payload: PAYLOAD });
  assert.deepEqual(inp.principles, [{ id: 'u1', label: 'Tree Structure Access' }, { id: 'u2', label: 'Gathering' }]);
  assert.equal(inp.mode, 'probe');
  assert.deepEqual(inp.scoring.roles, { asker: 'PROBER', learner: 'STUDENT' });
  assert.equal(inp.transcript, TRANSCRIPT);
});

test('given a carve payload, when building the reference sheet, then it carries every seed and extension answer + rubric, and not the source text', () => {
  const { reference } = probeReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, payload: PAYLOAD });
  for (const s of ['The answer is 3, the label of the second branch.', 'Names the second branch.', 'IndexError, because there is no second branch here.', 'Says it fails.', 'It returns [1, 2, 3] in preorder, root first.', 't = Tree(1, [Tree(2), Tree(3)])']) {
    assert.ok(reference.includes(s), s);
  }
  assert.ok(!reference.includes('THE WHOLE SOURCE TEXT'));
});

test('given a reviewer that copies a seed answer into its correction, when reviewed, then the reference never reaches student-facing output', async () => {
  const inp = probeReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, payload: PAYLOAD });
  const callModelWithTool = async (_s, _m, tool) => ({ content: [{ type: 'tool_use', name: tool.name, input: { moves: [
    { id: 'm1', principle_id: 'u1', kind: 'unsure', correction_title: 'It is 3', true: 'The answer is 3, the label of the second branch.', verdict: 'Close.' },
  ] } }] });
  const r = await reviewSession(inp, { callModelWithTool, jevAsk: async () => ({}) });
  const facing = JSON.stringify(r.moves.map((m) => [m.verdict, m.true, m.correction_title, m.spans, m.heard]));
  assert.ok(!facing.includes('The answer is 3, the label of the second branch.'), facing);
});

test('given an empty or malformed payload, when building the review input, then it returns null (the caller skips the review)', () => {
  assert.equal(probeReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, payload: null }), null);
  assert.equal(probeReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, payload: { decomposition: [] } }), null);
});
