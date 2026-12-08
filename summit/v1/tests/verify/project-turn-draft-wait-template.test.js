// @covers L56
// Symptom: on a project turn the learner saw the tutor's draft, then "Wait, let me try that again.", then a canned
// template, all in one message (Scott #401, live session 2026-12-07; the Jev check rejected 9 of 9 drafts).
// Taylor ruled 2026-12-08: PROJECT_COACH_GATE=0 must send the tutor's reply as written.
// This drives the REAL /api/chat route with a scripted tutor and scripted Jev (tests/verify/helpers/project-chat-harness.js).
// HONEST LIMIT: the fake Jev rejects because the script says so. How often the real Jev rejects needs the staging smoke.
const test = require('node:test');
const assert = require('node:assert');
const { startHarness } = require('./helpers/project-chat-harness.js');

const DRAFT = '⟦1/1⟧ You said "net income goes to retained earnings". What about dividends?';
// The learner built link s1; the draft does not tie it to anything, so Jev's integration check says no.
const jevRejects = (name) => (name.startsWith('engaged') ? 0.9 : name === 'linked__s1' ? 0.95 : name === 'integration' ? 0.05 : 0.1);
const SAY = 'net income goes to retained earnings';

test('gate off: the tutor reply goes out exactly as written, Jev is never asked to check it', async () => {
  const h = await startHarness({ tutor: [{ text: DRAFT }], jev: jevRejects, env: { PROJECT_COACH_GATE: '0' } });
  try {
    const r = await h.send(SAY);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.text, DRAFT);
    assert.doesNotMatch(r.text, /Wait, let me try that again/);
    assert.strictEqual(h.jevCalls.filter((c) => c.questions.integration).length, 0, 'the check question was still sent to Jev');
    assert.strictEqual(h.modelCalls.length, 1, 'the tutor was asked to rewrite');
  } finally { await h.stop(); }
});

test('gate off: the coach still steers (its move reaches the tutor prompt)', async () => {
  const h = await startHarness({ tutor: [{ text: DRAFT }], jev: jevRejects, env: { PROJECT_COACH_GATE: '0' } });
  try {
    await h.send(SAY);
    assert.match(h.modelCalls[0].system, /COACH MOVE FOR THIS TURN/);
  } finally { await h.stop(); }
});

// Characterization of the behaviour the switch removes. If this stops being true the default changed.
test('gate on (default): a rejected draft is shown, then "Wait...", then the template', async () => {
  const h = await startHarness({ tutor: [DRAFT, DRAFT, DRAFT].map((text) => ({ text })), jev: jevRejects });
  try {
    const r = await h.send(SAY);
    assert.match(r.text, /Wait, let me try that again\./);
    assert.match(r.text, /Now look at dividends\./, 'the bank template was not used');
    assert.strictEqual(h.modelCalls.length, 3, 'one draft plus two rewrites');
  } finally { await h.stop(); }
});
