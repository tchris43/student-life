// Table tests for the challenge-mode interviewer policy (lib/probe/modes/challenge/policy.js).
// Each case is a moment from play-test 1 (docs/playtest-interview-1.md) or a rule Taylor set.
// Pure function → no model calls, no DB, no server. What these do NOT prove: that Jev
// scores a real message the way the case assumes (that needs an eval on recorded messages).
//
// Ported from prototype/interview/test/policy.test.js on 2026-10-21 (ruling #134).
// Case names are Taylor's; add a case here before changing a branch in the policy.
//
// Run: node --test tests/unit/challenge-policy.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { STAGES, nextStage, chooseAction } = require('../../lib/probe/modes/challenge/policy.js');

const S = (id) => STAGES.findIndex((s) => s.id === id);
const iv = (stage, extra = {}) => ({ stage: S(stage), stageTurns: 0, stuckRun: 0, hints: 0, aloud: {}, bestRung: null, skipped: [], done: [], listens: 0, probes: 0, checked: {}, ...extra });
const d = (x) => ({ intent: 'other', question: 0.1, committed: 0.1, mid: 0.2, stuck: 0.1, aloud: 0.3, rung: null, ...x });

// [name, state, decision, expected fields, pending?]
const cases = [
  ['"that is my approach" moves on (P2)', iv('approach'), d({ intent: 'move_on', mid: 0.9 }), { type: 'advance', by: 'candidate' }],
  ['"can we move on" moves on even when the approach is wrong', iv('approach', { checked: { approach: true } }), d({ intent: 'move_on', rung: 0.05 }), { type: 'advance' }],
  ['"I don\'t want to" in test cases moves on (P5)', iv('tests'), d({ intent: 'declines', stuck: 0.9 }), { type: 'advance' }],
  ['a question inside a long message gets answered (P3)', iv('why'), d({ intent: 'thinking_aloud', question: 0.85, mid: 0.9 }), { type: 'clarify', alsoContinue: true }],
  ['committed to a wrong approach: one example check first', iv('approach'), d({ committed: 0.9, rung: 0.1 }), { type: 'probe', check: true }],
  ['committed to a wrong approach again: moves on (P1)', iv('approach', { checked: { approach: true }, stageTurns: 1 }), d({ committed: 0.9, rung: 0.1 }), { type: 'advance' }],
  ['committed to a right approach: moves on', iv('approach', { stageTurns: 1 }), d({ committed: 0.8, rung: 1.9 }), { type: 'advance' }],
  ['committed but stuck: does not move on yet', iv('why'), d({ committed: 0.8, stuck: 0.9 }), { type: 'probe' }],
  ['stuck twice: a nudge, even without thinking aloud (P4)', iv('optimize', { stuckRun: 1 }), d({ stuck: 0.9, aloud: 0.1 }), { type: 'hint', offered: true }],
  ['stuck four times: moves on', iv('optimize', { stuckRun: 3 }), d({ stuck: 0.95 }), { type: 'advance', forced: true }],
  ['mid-thought: listens', iv('approach'), d({ mid: 0.9 }), { type: 'listen' }],
  ['mid-thought after 2 listens: stops listening (P2)', iv('approach', { listens: 2 }), d({ mid: 0.9 }), { type: 'probe' }],
  ['3 follow-ups in a stage: moves on (P5)', iv('tests', { probes: 3 }), d({}), { type: 'advance', forced: true }],
  ['asks for the answer: declines', iv('approach'), d({ intent: 'asks_solution' }), { type: 'decline' }],
  ['asks for a hint before any thinking: think first', iv('approach'), d({ intent: 'asks_hint' }), { type: 'think_first' }],
  ['asks for a hint after thinking aloud: hint', iv('approach', { aloud: { approach: true } }), d({ intent: 'asks_hint' }), { type: 'hint' }],
  // Taylor's rules, 2026-10-21.
  ['a short clarifying question on its own: answered, no "carry on"', iv('clarify'), d({ intent: 'clarifying_question', mid: 0.1 }), { type: 'clarify', alsoContinue: false }],
  ['thinking aloud with no approach yet: listens', iv('approach'), d({ intent: 'thinking_aloud', aloud: 0.9, mid: 0.9, committed: 0.1 }), { type: 'listen' }],
  ['thinking aloud, then stuck before an approach: gentle nudge', iv('approach', { stuckRun: 1, aloud: { approach: true } }), d({ intent: 'thinking_aloud', aloud: 0.9, stuck: 0.9, committed: 0.1 }), { type: 'hint', offered: true }],
  // Slice 1 review, 2026-10-21 (rulings #138, #139).
  ['a question that also asks for the answer: the question is answered, not declined', iv('approach'), d({ intent: 'asks_solution', question: 0.85 }), { type: 'clarify' }],
  ['a question plus "can we move on": answered, then moves on', iv('why'), d({ intent: 'move_on', question: 0.85 }), { type: 'advance', by: 'candidate', answerQuestion: true }],
  ['a wrong idea outside approach/optimize (wrong cost in "why"): moves on with their idea', iv('why', { stageTurns: 1 }), d({ committed: 0.9, rung: 0.1 }), { type: 'advance' }],
  // Rulings #137 + #140: small slips are corrected directly, inside whatever the move already is.
  // The writer wording for the correction is approved when takeTurn is built.
  ['a small slip in a committed answer: corrected, and moves on in the same reply', iv('why', { stageTurns: 1 }), d({ slip: 0.9, committed: 0.9, rung: 0.1 }), { type: 'advance', correctSlip: true }],
  ['a small slip mid-thought: corrected, then invited to carry on', iv('approach'), d({ slip: 0.9, mid: 0.9 }), { type: 'correct', alsoContinue: true }],
  ['a small slip with a question: the question is answered and the slip corrected', iv('why'), d({ slip: 0.9, question: 0.85 }), { type: 'clarify', correctSlip: true }],
  ['no slip: no correction', iv('why', { stageTurns: 1 }), d({ slip: 0.1, committed: 0.9 }), { type: 'advance', correctSlip: undefined }],
  // CM-21 mutation survivors, 2026-10-26. Names marked (T) are Taylor's; the rest Claude's, at his say-so.
  ['asking for a hint gets a small nudge (T)', iv('approach'), d({ intent: 'asks_hint', stuck: 0.9 }), { type: 'hint' }],
  ['check for wrong approach in optimize (T)', iv('optimize'), d({ committed: 0.9, rung: 0.1 }), { type: 'probe', check: true }],
  ['committed with no rung scored: moves on, no check', iv('approach', { stageTurns: 1 }), d({ committed: 0.9, rung: null }), { type: 'advance' }],
  ['committed at rung exactly 0.6: not wrong, moves on', iv('approach', { stageTurns: 1 }), d({ committed: 0.9, rung: 0.6 }), { type: 'advance' }],
  ['committed exactly at the 0.6 bar counts as committed', iv('why', { stageTurns: 1 }), d({ committed: 0.6 }), { type: 'advance' }],
  // Pacing, ruling #164 (2026-10-27): the first live eval ended every interview in 4–6 turns.
  // These cases' iv() starts at stageTurns 0, so the message under test is the stage's FIRST.
  ['pacing: a committed FIRST message in a stage gets one more question, not a move on', iv('why'), d({ committed: 0.9 }), { type: 'probe', deepen: true }],
  ['pacing: a committed second message in a stage moves on', iv('why', { stageTurns: 1 }), d({ committed: 0.9 }), { type: 'advance' }],
  ['pacing: "can we move on" on the first message still moves on', iv('why'), d({ intent: 'move_on' }), { type: 'advance', by: 'candidate' }],
  ['pacing: a wrong approach on the first message still gets its example check', iv('approach'), d({ committed: 0.9, rung: 0.1 }), { type: 'probe', check: true }],
  ['pacing: implement with an empty editor never closes; asks for the code', iv('implement', { stageTurns: 1 }), d({ committed: 0.9 }), { type: 'probe', needsCode: true }],
  ['pacing: implement with code in the editor moves on (closes)', iv('implement', { stageTurns: 1, hasCode: true }), d({ committed: 0.9 }), { type: 'advance' }],
  ['pacing: implement, empty editor, "I want to end": ends', iv('implement'), d({ intent: 'move_on' }), { type: 'advance', by: 'candidate' }],
  ['clarify stage: answering moves on to approach', iv('clarify'), d({ intent: 'stage_answer' }), { type: 'advance', started: true }],
  ['clarify stage: thinking aloud moves on to approach', iv('clarify'), d({ intent: 'thinking_aloud' }), { type: 'advance', started: true }],
  ['clarify stage: an unrelated message does not move on', iv('clarify'), d({ intent: 'other' }), { type: 'probe' }],
  ['asks for the answer while stuck twice: declines and nudges', iv('approach', { stuckRun: 1 }), d({ intent: 'asks_solution', stuck: 0.9 }), { type: 'hint', offered: true, declined: true }],
  ['asks for the answer while stuck once: just declines', iv('approach'), d({ intent: 'asks_solution', stuck: 0.9 }), { type: 'decline' }],
  ['eighth turn in a stage: moves on', iv('tests', { stageTurns: 7 }), d({}), { type: 'advance', forced: true }],
  ['seventh turn in a stage: keeps going', iv('tests', { stageTurns: 6 }), d({}), { type: 'probe' }],
];

for (const [name, state, dec, want, pending] of cases) {
  test(name, pending ? { todo: pending } : {}, () => {
    const got = chooseAction(structuredClone(state), dec);
    for (const [k, v] of Object.entries(want)) assert.deepStrictEqual(got[k], v, k);
  });
}

// nextStage — Optimize is skipped only when the approach is already tight (best rung ≥ 1.6).
test('skip optimizer if optimized (T)', () => {
  for (const bestRung of [1.9, 1.6]) {
    const state = iv('why', { bestRung });
    assert.strictEqual(nextStage(state, S('why')), S('tests'), `bestRung ${bestRung}`);
    assert.deepStrictEqual(state.skipped, ['optimize']);
  }
});
test("don't skip optimizer in un-optimized (T)", () => {
  for (const bestRung of [1.5, null]) {
    const state = iv('why', { bestRung });
    assert.strictEqual(nextStage(state, S('why')), S('optimize'), `bestRung ${bestRung}`);
    assert.deepStrictEqual(state.skipped, []);
  }
  const fromApproach = iv('approach', { bestRung: 1.9 });  // a tight approach only skips Optimize, not Why
  assert.strictEqual(nextStage(fromApproach, S('approach')), S('why'));
  assert.deepStrictEqual(fromApproach.skipped, []);
});

// Multi-turn: the state chooseAction carries from one turn to the next (same iv, no clone).
test('the wrong-approach check fires once per stage', () => {
  const state = iv('approach');
  assert.deepStrictEqual(chooseAction(state, d({ committed: 0.9, rung: 0.1 })), { type: 'probe', check: true });
  assert.strictEqual(chooseAction(state, d({ committed: 0.9, rung: 0.1 })).type, 'advance');
});
test('listens stop after two in a row, and a probe resets the count', () => {
  const state = iv('approach');
  assert.strictEqual(chooseAction(state, d({ mid: 0.9 })).type, 'listen');
  assert.strictEqual(chooseAction(state, d({ mid: 0.9 })).type, 'listen');
  assert.strictEqual(chooseAction(state, d({ mid: 0.9 })).type, 'probe');
  assert.strictEqual(state.listens, 0);
  assert.strictEqual(chooseAction(state, d({ mid: 0.9 })).type, 'listen');
});
test('three probes in a stage force a move on, and advancing resets the counts', () => {
  const state = iv('tests');
  for (let i = 0; i < 3; i++) assert.strictEqual(chooseAction(state, d({})).type, 'probe', `turn ${i + 1}`);
  assert.deepStrictEqual(chooseAction(state, d({})), { type: 'advance', forced: true });
  assert.strictEqual(state.probes, 0);
  assert.strictEqual(state.listens, 0);
  assert.strictEqual(state.stageTurns, 4);
});
test('thinking aloud earlier in the stage earns a hint later', () => {
  const state = iv('approach');
  chooseAction(state, d({ aloud: 0.9, mid: 0.9 }));
  assert.strictEqual(state.aloud.approach, true);
  assert.strictEqual(chooseAction(state, d({ intent: 'asks_hint' })).type, 'hint');
});
test('best rung keeps the highest seen, and an unscored turn leaves it alone', () => {
  const state = iv('approach');
  chooseAction(state, d({ rung: null }));
  assert.strictEqual(state.bestRung, null);
  chooseAction(state, d({ rung: 0.5 }));
  assert.strictEqual(state.bestRung, 0.5);
  chooseAction(state, d({ rung: 1.8 }));
  chooseAction(state, d({ rung: 0.3 }));
  assert.strictEqual(state.bestRung, 1.8);
});
