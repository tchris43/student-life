// lib/probe/session-review-project.js — the project path's input to the shared Session Review (item 7, S7).
// Plan step S7: this session's units are the reference; turns that are not about a principle (intake, the
// interest question, "ok" replies inside teaching) never become moves. Offline.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { projectReviewInput } = require('../../lib/probe/session-review-project.js');
const { reviewSession } = require('../../lib/probe/session-review.js');
process.env.SESSION_REVIEW = 'dark';   // unset = off (Taylor 14:07)

const MASTER = {
  scope: 'CS 111 linked lists',
  decomposed_source_material: 'THE WHOLE SOURCE, not for the reviewer.',
  decomposition: [
    { unit_id: 'u1', label: 'First and rest', canonical_branch: { canonical_text: 'A linked list is a first element and the rest, which is itself a list.' },
      leaves: [{ label: 'The two attributes a Link stores', canonical_text: 'first and rest' }] },
    { unit_id: 'u2', label: 'Walking a list', canonical_branch: { canonical_text: 'A walker moves along while the original stays put.' }, leaves: [] },
    { unit_id: 'u3', label: 'Take or leave', canonical_branch: { canonical_text: 'Every selection either leaves an item out or includes it.' }, leaves: [] },
  ],
  curriculum: [
    { session_index: 1, units: ['u1', 'u2'] },
    { session_index: 2, units: ['u3'], transfer_problem: { items: [18, 6, 7, 9], capacity: 25, ask: 'Fit as many as possible.', verified: 'greedy → 18, 6; best → 6, 7, 9.' } },
  ],
};
const TRANSCRIPT = [
  { role: 'assistant', content: 'What are you studying, or what are you into?' },
  { role: 'user', content: 'nursing major' },
  { role: 'assistant', content: 'What does a Link store?' },
  { role: 'user', content: 'first and rest' },
];

test("given a project session, when building the review input, then the principles are THIS session's units only", () => {
  const inp = projectReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, master: MASTER, sessionIndex: 1 });
  assert.deepEqual(inp.principles, [{ id: 'u1', label: 'First and rest' }, { id: 'u2', label: 'Walking a list' }]);
  assert.equal(inp.mode, 'project');
  assert.deepEqual(inp.scoring.roles, { asker: 'TUTOR', learner: 'STUDENT' });
});

test("given a project session, when building the reference sheet, then it holds today's units' canonical text + leaves and the plan's transfer problem, not other units or the source", () => {
  const s1 = projectReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, master: MASTER, sessionIndex: 1 }).reference;
  assert.ok(s1.includes('A linked list is a first element and the rest'));
  assert.ok(s1.includes('The two attributes a Link stores: first and rest'));
  assert.ok(!s1.includes('Every selection either leaves'));
  assert.ok(!s1.includes('THE WHOLE SOURCE'));
  const s2 = projectReviewInput({ sessionId: 's2', transcript: TRANSCRIPT, master: MASTER, sessionIndex: 2 }).reference;
  assert.ok(s2.includes('18, 6, 7, 9') && s2.includes('greedy → 18, 6; best → 6, 7, 9.'));
});

test('given the interest answer and other turns about no principle, when reviewed, then they are unscored, never wall or process moves [ASSUMED-pending-Scott]', async () => {
  const inp = projectReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, master: MASTER, sessionIndex: 1 });
  const callModelWithTool = async (_s, _m, tool) => ({ content: [{ type: 'tool_use', name: tool.name, input: { moves: [
    { id: 'm1', principle_id: '', kind: 'wall' },
    { id: 'm2', principle_id: 'u1', kind: 'owned' },
  ] } }] });
  const r = await reviewSession(inp, { callModelWithTool, jevAsk: async () => ({}) });
  assert.deepEqual(r.moves.map((m) => m.id), ['m2']);
  assert.deepEqual(r.unscored, [{ id: 'm1', said: 'nursing major' }]);
});

test('given a plan with no units for this session, when building the review input, then it returns null', () => {
  assert.equal(projectReviewInput({ sessionId: 's9', transcript: TRANSCRIPT, master: MASTER, sessionIndex: 9 }), null);
  assert.equal(projectReviewInput({ sessionId: 's1', transcript: TRANSCRIPT, master: null, sessionIndex: 1 }), null);
});
