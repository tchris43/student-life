// One probe session through the Jev scorer, end to end with a fake Jev (#378).
// Run: node --test tests/unit/jev-score-session.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { scoreSessionWithJev } = require('../../lib/probe/jev-score-session.js');
const { loadScorerBank, readJevScorerConfig } = require('../../lib/probe/jev-scorer.js');

const node = (unit_id, steps) => ({
  unit_id,
  seed: { problem: `seed for ${unit_id}`, answer: 'a', rubric: 'r', extensions: [] },
  scoring_n: steps.length,
  scoring_path: steps.map((k) => ({ step_key: k, kind: 'derivable', element: k, canonical: `canon ${k}`, builds_on: [] })),
});
const payload = { decomposition: [node('u1', ['a', 'b']), node('u2', ['c'])] };
const transcript = [
  { id: 1, role: 'assistant', content: 'q1', principleId: 'u1' },
  { id: 2, role: 'user', content: 'I said canon a' },
  { id: 3, role: 'assistant', content: 'q2', principleId: 'u2' },
  { id: 4, role: 'user', content: 'I said canon c' },
];

// A fake Jev that says "produced" exactly when the canonical's text is in the history
// it was SENT — so a test fails if the slice sends the wrong principle's turns.
function fakeJev(sent) {
  return async (questions, input, opts) => {
    sent.push({ input, opts });
    const said = input.history.map((h) => h.content).join(' ');
    const answers = {};
    for (const [name, q] of Object.entries(questions)) {
      const m = /Canonical: (.*)$/.exec(q.instructions);
      const p = m ? (said.includes(m[1]) ? 0.9 : 0.1) : (name === 'seed_posed' ? 0.9 : 0.1);
      answers[name] = { type: 'noul', noul: p };
    }
    opts.record({ model: opts.model, modelReported: 'jev-1.13.0', requestId: 'r', latencyMs: 1, answers });
    return answers;
  };
}

const deps = (sent) => ({ jevAsk: fakeJev(sent), bank: loadScorerBank(), cfg: readJevScorerConfig({}) });

// Counter-example: send the whole transcript to every principle → u2's turn would not
// change u1, but u1 would see "canon c"; and the history would carry ids.
test('each principle is judged on its own slice: u1 1/2 = 50, u2 1/1 = 100, lecture 75', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent));
  assert.deepStrictEqual(r.lecture.principle_gaps, [{ principle_id: 'u1', score: 50 }, { principle_id: 'u2', score: 100 }]);
  assert.strictEqual(r.lecture.lecture_score, 75);
  assert.deepStrictEqual(sent[0].input.history, [{ role: 'user', content: 'I said canon a' }], 'role + content only, no ids');
  assert.strictEqual(sent[0].input.problem, 'seed for u1');
  assert.strictEqual(sent[0].opts.model, 'jev-1.13.0', 'the scorer pins its model');
});

test('every Jev call is recorded with unit, model, theta and how many turns were sent', async () => {
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps([]));
  assert.deepStrictEqual(r.jevCalls.map((c) => [c.unit_id, c.model, c.theta, c.turns_sent]), [['u1', 'jev-1.13.0', 0.70, 1], ['u2', 'jev-1.13.0', 0.70, 1]]);
  assert.strictEqual(r.stepRows.length, 3);
  assert.deepStrictEqual(r.stepRows[0].turn_ids, [2]);
});

// Counter-example: score an old payload as 0 instead of handing it back.
test('an old payload with no scoring_path falls back, never a phantom score', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload: { principle_hierarchy: [{ id: 'p1' }] } }, deps(sent));
  assert.deepStrictEqual(r, { fallback: 'no_scoring_path' });
  assert.strictEqual(sent.length, 0, 'Jev is never called');
});

test('an untagged (pre-migration) session sends the whole learner transcript to every principle', async () => {
  const untagged = transcript.map((m) => ({ ...m, principleId: null }));
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript: untagged, payload }, deps(sent));
  assert.strictEqual(sent[0].input.history.length, 2);
  assert.strictEqual(r.slice.wholeTranscript, true);
});
