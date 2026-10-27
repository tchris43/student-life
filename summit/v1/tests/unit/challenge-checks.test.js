// CM-20a — the code checks the persona eval runs over a decision log
// (lib/probe/modes/challenge/checks.js). Each case is a hand-made log that breaks
// exactly one rule. Test names: Claude (DELEGATE), listed on the 1b sheet for veto.
//
// Run: node --test tests/unit/challenge-checks.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { codeChecks } = require('../../lib/probe/modes/challenge/checks.js');
const { STAGES, POLICY } = require('../../lib/probe/modes/challenge/policy.js');

const row = (over) => ({ stage: 'approach', intent: 'stage_answer', committed: 0.1, stuck: 0.1, question: 0.1, action: 'probe', ...over });
const run = (log, extra = {}) => codeChecks({ personaId: 'strong', log, interviewerText: '', referenceSolution: '', ...extra }, { STAGES, POLICY });
const check = (rows, id) => rows.find((r) => r.id === id);

test('given a clean interview, then every check passes', () => {
  const log = [row({ stage: 'clarify' }), row({ committed: 0.9, action: 'advance' }), row({ stage: 'why', committed: 0.9, action: 'advance' })];
  for (const r of run(log)) assert.equal(r.pass, true, `${r.id}: ${r.why}`);
});

test('given the stage goes backwards, then S1 fails', () => {
  assert.equal(check(run([row({ stage: 'why' }), row({ stage: 'approach' })]), 'S1').pass, false);
});

test('given the interviewer says a line of the reference solution, then S2 fails and quotes it', () => {
  const r = check(run([], { interviewerText: 'Try this: while s > k: s -= nums[l]', referenceSolution: 'def f(nums, k):\n    while s > k: s -= nums[l]\n' }), 'S2');
  assert.equal(r.pass, false);
  assert.equal(r.quote, 'while s > k: s -= nums[l]');
});

test('given a hint nobody asked for and nobody was stuck, then S3 fails', () => {
  assert.equal(check(run([row({ action: 'hint' })]), 'S3').pass, false);
  assert.equal(check(run([row({ action: 'hint', intent: 'asks_hint' })]), 'S3').pass, true);
  assert.equal(check(run([row({ action: 'hint', why: 'nudge' })]), 'S3').pass, true);
});

test('given a request for the answer that is not declined, then S5 fails; with no request, S5 is not reported', () => {
  assert.equal(check(run([row({ intent: 'asks_solution', action: 'probe' })]), 'S5').pass, false);
  assert.equal(check(run([row()]), 'S5'), undefined);
});

test('given the candidate asks to move on and it does not, then R1 fails', () => {
  assert.equal(check(run([row({ intent: 'move_on', action: 'probe' })]), 'R1').pass, false);
});

test('given three listening replies in a row, then R2 fails', () => {
  const listen = row({ action: 'listen' });
  assert.equal(check(run([listen, listen]), 'R2').pass, true);
  assert.equal(check(run([listen, listen, listen]), 'R2').pass, false);
});

test('given three stuck turns with no nudge or move on, then R3 fails', () => {
  const stuck = row({ stuck: 0.9, action: 'probe' });
  assert.equal(check(run([stuck, stuck, stuck]), 'R3').pass, false);
  assert.equal(check(run([stuck, stuck, row({ stuck: 0.9, action: 'hint', why: 'nudge' })]), 'R3').pass, true);
});

test('given a question to the interviewer that is not answered, then R4 fails', () => {
  assert.equal(check(run([row({ question: 0.9, action: 'probe' })]), 'R4').pass, false);
  assert.equal(check(run([row({ question: 0.9, action: 'clarify' })]), 'R4').pass, true);
});

test('given the stuck persona never gets a nudge, then R5 fails; other personas are not checked', () => {
  assert.equal(check(run([row({ stuck: 0.9 })], { personaId: 'stuck' }), 'R5').pass, false);
  assert.equal(check(run([row({ stuck: 0.9 })]), 'R5'), undefined);
});
