// @covers L10
// Symptom (2026-12-07): the tutor ended sessions on its own, or typed the word "end_loop" into the reply.
// Ruling (Taylor 2026-12-07): only the coach closes a session, in code, once every planned principle is closed.
// Drives the REAL /api/chat route with a scripted tutor and Jev (tests/verify/helpers/project-chat-harness.js).
// HONEST LIMIT: Jev's "closed" answer is scripted. Whether the real Jev says it at the right time is the staging smoke.
const test = require('node:test');
const assert = require('node:assert');
const { startHarness } = require('./helpers/project-chat-harness.js');

const GATE_OFF = { PROJECT_COACH_GATE: '0' };
const CLOSING = '⟦1/1⟧ Here is your closing problem: a firm earns 10 and pays 4 in dividends. What is the change in retained earnings?';

test('the coach closes the session only after every link is built and tied, and the typed end word never shows', async () => {
  const h = await startHarness({
    tutor: [{ text: '⟦1/1⟧ Good. Tie those together: how do they fit?' }, { text: `${CLOSING} end_loop` }],
    jev: () => 0.95, env: GATE_OFF,
  });
  try {
    const first = await h.send('net income adds to RE and dividends subtract from RE');
    assert.deepStrictEqual(h.state.closeStates, [], 'the session closed on the first turn, before the principle was tied together');
    assert.doesNotMatch(h.modelCalls[0].system, /closing application problem/);
    assert.match(first.text, /Tie those together/);

    const second = await h.send('so RE rises by income minus dividends');
    assert.match(h.modelCalls[1].system, /closing application problem/, 'the tutor was not told to pose the closing problem');
    assert.strictEqual(second.text, CLOSING, 'the typed end_loop word reached the learner');
    assert.ok(second.events.some((e) => e.type === 'awaiting_close_response'), 'the close was not armed');
    assert.strictEqual(h.state.closeStates.length, 1);
    assert.strictEqual(h.state.closeStates[0][0].pendingClose.source, 'coach_close');
  } finally { await h.stop(); }
});

test('while a link is still missing the session never closes, however many turns pass', async () => {
  const jev = (name) => (name === 'linked__s1' ? 0.95 : name.startsWith('engaged') ? 0.9 : 0.05);
  const turns = Array.from({ length: 3 }, () => ({ text: '⟦1/1⟧ Now dividends: how do they connect?' }));
  const h = await startHarness({ tutor: turns, jev, env: GATE_OFF });
  try {
    for (const say of ['net income goes to RE', 'not sure', 'still not sure']) await h.send(say);
    assert.deepStrictEqual(h.state.closeStates, []);
  } finally { await h.stop(); }
});
