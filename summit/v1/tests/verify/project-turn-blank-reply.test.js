// @covers L10
// Symptom: "we hit a snag" on a project turn. On a coach-driven turn the tutor sent zero words and only an
// "end session" signal while the coach said bring in the next idea (live session 42407d3f, 2026-12-07).
// Ruling (Taylor 2026-12-07): the tutor only words the question; the COACH ends the session, in code.
// Drives the REAL /api/chat route with a scripted tutor and Jev (tests/verify/helpers/project-chat-harness.js).
// HONEST LIMIT: a scripted tutor sends a blank only when told to. Why the real tutor did it is still unknown.
const test = require('node:test');
const assert = require('node:assert');
const { startHarness } = require('./helpers/project-chat-harness.js');

const jev = (name) => (name.startsWith('engaged') ? 0.9 : 0.1);
const SAY = 'net income matters I think';
const GATE_OFF = { PROJECT_COACH_GATE: '0' };

test('a coach-driven turn is not offered the end-session tool', async () => {
  const h = await startHarness({ tutor: [{ text: '⟦1/1⟧ Tell me more about net income.' }], jev, env: GATE_OFF });
  try {
    await h.send(SAY);
    assert.strictEqual(h.modelCalls[0].tools, null, 'the tutor was handed tools on a coach-driven turn');
  } finally { await h.stop(); }
});

test('a blank tutor reply asks the learner to resend and changes nothing about the session', async () => {
  const h = await startHarness({ tutor: [{ text: '' }], jev, env: GATE_OFF });
  try {
    const r = await h.send(SAY);
    assert.strictEqual(r.text, '');
    assert.ok(r.error && r.error.retryable === true, 'no retryable error reached the learner');
    assert.match(r.error.message, /resend/i);
    assert.deepStrictEqual(h.state.closeStates, [], 'a blank turn moved the session toward closing');
  } finally { await h.stop(); }
});

test('an end-session signal with no words is a blank turn, not a close', async () => {
  const h = await startHarness({ tutor: [{ tool: { name: 'end_loop', input: { reason: 'transfer_problem' } } }], jev, env: GATE_OFF });
  try {
    const r = await h.send(SAY);
    assert.ok(r.error && r.error.retryable === true);
    assert.deepStrictEqual(h.state.closeStates, [], 'the tutor ended the session');
  } finally { await h.stop(); }
});

test('Jev down: the tutor reply still reaches the learner', async () => {
  const h = await startHarness({ tutor: [{ text: '⟦1/1⟧ Tell me more about net income.' }], jev: () => { throw new Error('x'); }, env: GATE_OFF });
  try {
    const r = await h.send(SAY);
    assert.strictEqual(r.status, 200);
    assert.match(r.text, /Tell me more about net income/);
  } finally { await h.stop(); }
});
