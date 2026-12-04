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
  assert.deepStrictEqual(linkCall.input.history.map((h) => [h.role, h.content]), [
    ['assistant', 'seed for u1'], ['user', 'I said canon a'], ['user', 'and canon c too'],
    ['assistant', 'seed for u2'], ['user', 'nothing new'],
  ], 'each learner turn goes with the Prober question before it, sent once (Taylor 2026-12-03)');
  assert.strictEqual(linkCall.opts.model, 'jev-1.14.0', 'the scorer pins its model');
});

// Counter-example: ignore JEV_LINK_SCOPE.
test('JEV_LINK_SCOPE=slice sends each principle only its own tagged turns', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent, { JEV_LINK_SCOPE: 'slice' }));
  const u2Call = sent.find((c) => c.questions.step__c);
  assert.deepStrictEqual(u2Call.input.history.map((h) => [h.role, h.content]), [['assistant', 'seed for u2'], ['user', 'nothing new']]);
  assert.deepStrictEqual(r.lecture.principle_gaps.find((g) => g.principle_id === 'u2'), { principle_id: 'u2', score: 0 });
});

// #394 change 3: the seed question reads ALL Prober messages and only those. Link questions
// now see the Prober's questions too (Taylor 2026-12-03), but always labeled 'assistant', so
// the bank's "what the LEARNER stated" can never credit the Prober's wording.
// Counter-example: send the whole conversation to the seed question, or label a Prober turn 'user'.
test('seed posed is judged once per session on Prober messages only; link prober text is labeled assistant', async () => {
  const sent = [];
  await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent));
  const seedCalls = sent.filter((c) => Object.keys(c.questions).some((k) => k.startsWith('seed_posed__')));
  assert.strictEqual(seedCalls.length, 1);
  assert.deepStrictEqual(Object.keys(seedCalls[0].questions).sort(), ['seed_posed__u1', 'seed_posed__u2']);
  assert.ok(seedCalls[0].input.history.length && seedCalls[0].input.history.every((h) => h.role === 'assistant'));
  const proberText = new Set(transcript.filter((m) => m.role === 'assistant').map((m) => m.content));
  for (const c of sent.filter((x) => x !== seedCalls[0])) {
    for (const h of c.input.history) assert.strictEqual(h.role, proberText.has(h.content) ? 'assistant' : 'user', h.content);
  }
});

// #394 change 3. Counter-example: ask Jev about a seed whose code is right there in a Prober
// message (slower, costs money, and can disagree with an exact match).
test('a seed whose code appears in a Prober message is asked without any Jev call about it', async () => {
  const sent = [];
  const withCode = { decomposition: [
    { ...node('u1', ['a', 'b']), seed: { problem: 'p1', code: 'print(sum([1, 2]) + 0.7)' } },
    node('u2', ['c']),
  ] };
  const t = [{ id: 1, role: 'assistant', content: 'Try:\nprint( sum([1,2]) + 0.7 )' }, ...transcript.slice(1)];
  await scoreSessionWithJev({ sessionId: 's', transcript: t, payload: withCode }, deps(sent));
  const seedCall = sent.find((c) => Object.keys(c.questions).some((k) => k.startsWith('seed_posed__')));
  assert.deepStrictEqual(Object.keys(seedCall.questions), ['seed_posed__u2']);
});

// #394 change 2. Counter-example: skip the link questions for a not-posed principle (its produced
// links are lost), score it 0, or write "absent" rows for it.
test('a not-posed principle is scored on produced links only, flagged partial, out of the mean', async () => {
  const sent = [];
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent, {}, { posedUnits: ['u1'] }));
  assert.strictEqual(r.lecture.lecture_score, 50);
  assert.deepStrictEqual(r.lecture.partial_evidence.map((x) => [x.principle_id, x.produced_links]), [['u2', 1]]);
  assert.ok(sent.some((c) => c.questions.step__c), 'the link question is still asked for the partial principle');
  assert.deepStrictEqual(r.stepRows.filter((x) => x.unit_id === 'u2').map((x) => [x.verdict, x.partial_evidence]), [['produced', true]]);
});

test('every Jev call is recorded with what it was for, model, theta, turns sent and time', async () => {
  const r = await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps([]));
  assert.deepStrictEqual(r.jevCalls.map((c) => [c.unit_id, c.model, c.theta, c.turns_sent, c.latency_ms]),
    [['_seed_posed', 'jev-1.14.0', 0.70, 2, 7], ['u1', 'jev-1.14.0', 0.70, 3, 7], ['u2', 'jev-1.14.0', 0.70, 3, 7]]);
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

// Taylor 2026-12-04. Counter-example: send the unasked seed problem as the problem for links,
// so Jev judges the learner's answers against a scenario the learner never saw.
test('a seed that was not posed sends no problem to its link question', async () => {
  const sent = [];
  await scoreSessionWithJev({ sessionId: 's', transcript, payload }, deps(sent, {}, { posedUnits: ['u1'] }));
  const u1Call = sent.find((c) => c.questions.step__a);
  const u2Call = sent.find((c) => c.questions.step__c);
  assert.strictEqual(u1Call.input.problem, 'seed for u1');
  assert.strictEqual(u2Call.input.problem, null);
});
