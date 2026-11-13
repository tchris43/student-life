// lib/probe/session-review.js — the shared move-by-move Session Review (item 7, S2/S3).
// Interface + test names: PROPOSED S2 INTERFACE in docs/handoff/status.md (2026-11-13 20:40), PASSED by Claude
// 20:53 with changes (a) optional deps, (b) one `scoring` shape, (c) test 10. Taylor waived writing them (13:28).
// All offline: a fake model and a fake Jev. No network.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { reviewSession } = require('../../lib/probe/session-review.js');

// Every test runs with the review ON (dark) unless it sets SESSION_REVIEW itself; unset means OFF (Taylor 14:07).
process.env.SESSION_REVIEW = 'dark';

const PRINCIPLES = [{ id: 'u1', label: 'A tree is a label and a list of trees' }, { id: 'u2', label: 'Gather from every branch' }];
const REFERENCE = 'REFERENCE ANSWER: collect returns labels in preorder, root first, then each branch left to right.';
const SCORING = { instructions: 'Grade each learner turn against the reference.', roles: { asker: 'TUTOR', learner: 'STUDENT' } };
const TRANSCRIPT = [
  { role: 'assistant', content: 'What is a tree made of?' },
  { role: 'user', content: 'A label and a list of branches, and each branch is a whole tree.' },  // m1 → u1
  { role: 'assistant', content: 'What order does collect return?' },
  { role: 'user', content: 'Deepest labels first, I am sure.' },                                   // m2 → u2, wrong
  { role: 'assistant', content: 'Ready to move on?' },
  { role: 'user', content: 'ok' },                                                                // m3 → no principle
];

// A fake model: returns the given moves through the review tool, and records the call.
function fakeModel(moves, extra = {}) {
  const calls = [];
  const fn = async (system, messages, tool, opts) => {
    calls.push({ system, messages, tool, opts });
    if (extra.noTool) return { content: [{ type: 'text', text: 'sorry' }] };
    return { content: [{ type: 'tool_use', name: tool.name, input: { moves } }] };
  };
  return { calls, fn };
}
const fakeJev = (pById) => { const calls = []; const fn = async (questions, state) => { calls.push({ questions, state }); return Object.fromEntries(Object.keys(questions).map((k) => [k, { noul: pById[k] }])); }; return { calls, fn }; };

const MOVES = [
  { id: 'm1', principle_id: 'u1', kind: 'owned', verdict: 'Named both parts.', spans: [{ text: 'a list of branches', tag: 'carried' }] },
  { id: 'm2', principle_id: 'u2', kind: 'wrong_turn', matters: true, self_corrected: false, correction_title: 'Root first, then branches', true: 'collect(Tree(1,[Tree(2)])) gives [1, 2].', heard: [{ quote: 'Deepest labels first', good: false }] },
  { id: 'm3', principle_id: '', kind: 'process' },
];
const input = (over = {}) => ({ mode: 'probe', sessionId: 's1', transcript: TRANSCRIPT, reference: REFERENCE, scoring: SCORING, principles: PRINCIPLES, ...over });

test('1. given a move that quotes text not in that learner turn, when reviewed, then the move has no span for it', async () => {
  const m = fakeModel([{ ...MOVES[0], spans: [{ text: 'a list of branches', tag: 'carried' }, { text: 'recursion all the way down', tag: 'carried' }] }, MOVES[1]]);
  const r = await reviewSession(input(), { callModelWithTool: m.fn, jevAsk: fakeJev({ u1: 0.9, u2: 0.3 }).fn });
  const m1 = r.moves.find((x) => x.id === 'm1');
  assert.deepEqual(m1.spans.map((s) => s.text), ['a list of branches']);
});

test('2. given a learner turn that touches no principle, when reviewed, then it is not a move and is listed in `unscored` [ASSUMED-pending-Scott]', async () => {
  const r = await reviewSession(input(), { callModelWithTool: fakeModel(MOVES).fn, jevAsk: fakeJev({ u1: 0.9, u2: 0.3 }).fn });
  assert.ok(!r.moves.some((x) => x.id === 'm3'));
  assert.deepEqual(r.unscored, [{ id: 'm3', said: 'ok' }]);
});

test('3. given the model tags a move with a principle id not in `principles`, when reviewed, then that move goes to `unscored`', async () => {
  const r = await reviewSession(input(), { callModelWithTool: fakeModel([MOVES[0], { ...MOVES[1], principle_id: 'u99' }]).fn, jevAsk: fakeJev({ u1: 0.9, u2: 0.3 }).fn });
  assert.ok(!r.moves.some((x) => x.id === 'm2'));
  assert.ok(r.unscored.some((x) => x.id === 'm2'));
  assert.ok(r.moves.every((x) => PRINCIPLES.some((p) => p.id === x.principleId)));
});

test('4. given a reference sheet, when reviewed, then no student-facing field contains a reference line that is not in the transcript', async () => {
  const leaky = { ...MOVES[1], true: REFERENCE, verdict: `Wrong. ${REFERENCE}` };
  const r = await reviewSession(input(), { callModelWithTool: fakeModel([MOVES[0], leaky]).fn, jevAsk: fakeJev({ u1: 0.9, u2: 0.3 }).fn });
  const facing = JSON.stringify(r.moves.map((x) => [x.verdict, x.true, x.correction_title, x.spans, x.heard]));
  assert.ok(!facing.includes('REFERENCE ANSWER'), facing);
});

test('5. given Jev is down, when reviewed, then forecast is null and moves + keyMoments are still returned', async () => {
  const r = await reviewSession(input(), { callModelWithTool: fakeModel(MOVES).fn, jevAsk: async () => { throw new Error('jev down'); } });
  assert.equal(r.forecast, null);
  assert.equal(r.moves.length, 2);
  assert.deepEqual(r.keyMoments, ['m2']);
});

test('6. given Jev p values, when the forecast is built, then score = round(mean p × 100) and every p < 0.8 is a keptFrom90 line tied to a move on that principle', async () => {
  const r = await reviewSession(input(), { callModelWithTool: fakeModel(MOVES).fn, jevAsk: fakeJev({ u1: 0.95, u2: 0.3 }).fn });
  assert.equal(r.forecast.score, 63);   // (0.95 + 0.3) / 2 = 0.625
  assert.deepEqual(r.forecast.keptFrom90, [{ principleId: 'u2', p: 0.3, moveId: 'm2' }]);
});

test('11. given a principle the learner has no move on, when the forecast is built, then it gets no Jev question, is not in the mean, and has no keptFrom90 line (Taylor 14:05)', async () => {
  const jev = fakeJev({ u1: 0.5, u2: 0.9 });
  const r = await reviewSession(input(), { callModelWithTool: fakeModel([MOVES[1]]).fn, jevAsk: jev.fn });   // only u2 has a move
  assert.deepEqual(Object.keys(jev.calls[0].questions), ['u2']);
  assert.equal(r.forecast.score, 90);
  assert.deepEqual(r.forecast.keptFrom90, []);
  // No moves at all → no Jev call and no forecast.
  const jev2 = fakeJev({ u1: 0.5 });
  const r2 = await reviewSession(input(), { callModelWithTool: fakeModel([]).fn, jevAsk: jev2.fn });
  assert.equal(jev2.calls.length, 0);
  assert.equal(r2.forecast, null);
});

test('7. given SESSION_REVIEW is unset (or unknown), when called, then it returns null and makes no model or Jev call (Taylor 14:07: unset = off)', async () => {
  const saved = process.env.SESSION_REVIEW;
  try {
    for (const v of [undefined, 'on', 'true']) {
      if (v === undefined) delete process.env.SESSION_REVIEW; else process.env.SESSION_REVIEW = v;
      const m = fakeModel(MOVES); const j = fakeJev({ u1: 0.9, u2: 0.3 });
      assert.equal(await reviewSession(input(), { callModelWithTool: m.fn, jevAsk: j.fn }), null, String(v));
      assert.equal(m.calls.length + j.calls.length, 0, String(v));
    }
  } finally { process.env.SESSION_REVIEW = saved; }
});

test('8. given SESSION_REVIEW is dark, then review.visible is false; given visible, then true', async () => {
  const saved = process.env.SESSION_REVIEW;
  try {
    process.env.SESSION_REVIEW = 'dark';
    assert.equal((await reviewSession(input(), { callModelWithTool: fakeModel(MOVES).fn, jevAsk: fakeJev({}).fn })).visible, false);
    process.env.SESSION_REVIEW = 'visible';
    assert.equal((await reviewSession(input(), { callModelWithTool: fakeModel(MOVES).fn, jevAsk: fakeJev({}).fn })).visible, true);
  } finally { process.env.SESSION_REVIEW = saved; }
});

test('8b. given SESSION_REVIEW is off, when an operator asks for one session on demand, then it runs and is stored dark (never visible)', async () => {
  const saved = process.env.SESSION_REVIEW;
  try {
    delete process.env.SESSION_REVIEW;
    const m = fakeModel(MOVES);
    const r = await reviewSession(input(), { callModelWithTool: m.fn, jevAsk: fakeJev({ u1: 0.9, u2: 0.3 }).fn, onDemand: true });
    assert.equal(m.calls.length, 1);
    assert.equal(r.visible, false);
  } finally { process.env.SESSION_REVIEW = saved; }
});

test('9. given the model returns no tool_use, when reviewed, then it throws', async () => {
  await assert.rejects(reviewSession(input(), { callModelWithTool: fakeModel(MOVES, { noTool: true }).fn, jevAsk: fakeJev({}).fn }), /no review/);
});

test('10. given a misconception kept to the end, when reviewed, then it is a key moment AND its principle\'s Jev question carries that move\'s evidence', async () => {
  const jev = fakeJev({ u1: 0.95, u2: 0.3 });
  const r = await reviewSession(input(), { callModelWithTool: fakeModel(MOVES).fn, jevAsk: jev.fn });
  assert.ok(r.keyMoments.includes('m2'));
  const q = JSON.stringify(jev.calls[0].questions.u2);
  assert.ok(q.includes('Deepest labels first, I am sure.'), q);
  assert.ok(!JSON.stringify(jev.calls[0].questions.u1).includes('Deepest labels first'));
});

test('deps are optional: with none passed, the module uses the gateway (smoke: module loads and exports reviewSession)', () => {
  assert.equal(typeof reviewSession, 'function');
  assert.equal(reviewSession.length, 1);   // (input, deps = {}) — callers pass only the input
});
