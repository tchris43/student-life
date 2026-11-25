// One probe session through the Jev scorer, end to end with a fake Jev (#378, #389).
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
// The learner answers u2's link while the turn is TAGGED u1 — Scott's u11 shape (#389).
const transcript = [
  { id: 1, role: 'assistant', content: 'seed for u1', principleId: 'u1' },
  { id: 2, role: 'user', content: 'I said canon a' },
  { id: 3, role: 'user', content: 'and canon c too' },
  { id: 4, role: 'assistant', content: 'seed for u2', principleId: 'u2' },
  { id: 5, role: 'user', content: 'nothing new' },
];

// A fake Jev: a link is "produced" exactly when its canonical is in the history it was
// SENT; a seed is "posed" when its problem text is in an assistant turn it was sent.
function fakeJev(sent, { posedUnits = null } = {}) {
  return async (questions, input, opts) => {
    sent.push({ questions, input, opts });
    const said = input.history.filter((h) => h.role === 'user').map((h) => h.content).join(' ');
    const asked = input.history.filter((h) => h.role === 'assistant').map((h) => h.content).join(' ');
    const answers = {};
    for (const [name, q] of Object.entries(questions)) {
      let p = 0.9;
      const link = /Canonical: (.*)$/.exec(q.instructions);
      if (link) p = said.includes(link[1]) ? 0.9 : 0.1;
      const seed = /^seed_posed__(.*)$/.exec(name);
      if (seed) p = posedUnits ? (posedUnits.includes(seed[1]) ? 0.9 : 0.1) : (asked.includes(`seed for ${seed[1]}`) ? 0.9 : 0.1);
      answers[name] = { type: 'noul', noul: p };
    }
    opts.record({ model: opts.model, modelReported: 'jev-1.14.0', requestId: 'r', latencyMs: 7, answers });
    return answers;
  };
}

const deps = (sent, env = {}, fake = {}) => ({ jevAsk: fakeJev(sent, fake), bank: loadScorerBank(), cfg: readJevScorerConfig(env) });

// #389 A. Counter-example: default to the per-principle slice → u2 gets 0 links
// although the learner said "canon c" (it was said under u1's tag).
test('whole-session default: a link said under another principle\'s tag is still credited', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent));
  assert.deepStrictEqual(r.lecture.principle_gaps, [{ principle_id: 'u1', score: 50 }, { principle_id: 'u2', score: 100 }]);
  const linkCall = sent.find((c) => c.questions.step__c);
  assert.deepStrictEqual(linkCall.input.history.map((h) => h.content), ['I said canon a', 'and canon c too', 'nothing new']);
  assert.ok(linkCall.input.history.every((h) => h.role === 'user'), 'links are judged on learner turns only');
  assert.strictEqual(linkCall.opts.model, 'jev-1.14.0', 'the scorer pins its model');
});

// Counter-example: ignore JEV_LINK_SCOPE.
test('JEV_LINK_SCOPE=slice sends each principle only its own tagged turns', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent, { JEV_LINK_SCOPE: 'slice' }));
  const u2Call = sent.find((c) => c.questions.step__c);
  assert.deepStrictEqual(u2Call.input.history.map((h) => h.content), ['nothing new']);
  assert.deepStrictEqual(r.lecture.principle_gaps.find((g) => g.principle_id === 'u2'), { principle_id: 'u2', score: 0 });
});

// The seed question needs the PROBER's turns (did the prober ask it?); the link question
// must never see them (the prober's wording could carry the canonical).
// Counter-example: ask seed_posed on learner-only history → every seed looks "never posed".
test('seed posed is judged once per session on the full conversation; links never see prober text', async () => {
  const sent = [];
  await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent));
  const seedCalls = sent.filter((c) => Object.keys(c.questions).some((k) => k.startsWith('seed_posed__')));
  assert.strictEqual(seedCalls.length, 1);
  assert.deepStrictEqual(Object.keys(seedCalls[0].questions).sort(), ['seed_posed__u1', 'seed_posed__u2']);
  assert.ok(seedCalls[0].input.history.some((h) => h.role === 'assistant'));
  for (const c of sent.filter((x) => x !== seedCalls[0])) assert.ok(c.input.history.every((h) => h.role === 'user'));
});

// #389 pick 5. Counter-example: score a never-posed principle (0 links → 0), or skip
// asking its links but still put it in the mean.
test('a never-posed principle is not asked about, gets "not_asked" rows and stays out of the score', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent, {}, { posedUnits: ['u1'] }));
  assert.strictEqual(r.lecture.lecture_score, 50);
  assert.deepStrictEqual(r.lecture.not_asked.map((x) => x.principle_id), ['u2']);
  assert.ok(!sent.some((c) => c.questions.step__c), 'no link question is spent on a never-posed principle');
  assert.deepStrictEqual(r.stepRows.filter((x) => x.unit_id === 'u2').map((x) => [x.verdict, x.p]), [['not_asked', null]]);
});

test('every Jev call is recorded with what it was for, model, theta, turns sent and time', async () => {
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps([]));
  assert.deepStrictEqual(r.jevCalls.map((c) => [c.unit_id, c.model, c.theta, c.turns_sent, c.latency_ms]),
    [['_seed_posed', 'jev-1.14.0', 0.70, 5, 7], ['u1', 'jev-1.14.0', 0.70, 3, 7], ['u2', 'jev-1.14.0', 0.70, 3, 7]]);
  assert.strictEqual(r.jevMs, 21);
  assert.strictEqual(r.stepRows.length, 3);
});

// Counter-example: score an old payload as 0 instead of handing it back.
test('an old payload with no scoring_path falls back, never a phantom score', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload: { principle_hierarchy: [{ id: 'p1' }] } }, deps(sent));
  assert.deepStrictEqual(r, { fallback: 'no_scoring_path' });
  assert.strictEqual(sent.length, 0, 'Jev is never called');
});

// #392 item 3 at the scorer's edge: the door (lib/jev.js) strips; the scorer must hand
// it the learner's names on EVERY call (tests/unit/jev-deidentify.test.js pins the strip).
// Counter-example: forget knownNames on the seed-posed call.
test('every Jev call carries the learner\'s names so the door can strip them', async () => {
  const sent = [];
  await scoreSessionWithJev({ sessionId: 's', transcript, payload, knownNames: ['Jordan Pike'] }, deps(sent));
  assert.ok(sent.length >= 2);
  for (const c of sent) assert.deepStrictEqual(c.opts.knownNames, ['Jordan Pike']);
});
