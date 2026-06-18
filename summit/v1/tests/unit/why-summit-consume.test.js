// In-process test for Why Summit batch 5 — the free-taste consume hook.
//
// Drives /api/chat's awaiting_close_response branch (A4 scoring via scoreSession,
// which is NON-streaming → mockable through __setMockAnthropicClient). Asserts the
// free taste is consumed ONLY on a genuine close (phase→closed, A4 success) for a
// why_summit session — never on a standard session, never on A4 failure (which
// rolls back to loop/retry per the F8 ruling).
//
// Run: node --test tests/unit/why-summit-consume.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getSession: db.getSession,
  createScore: db.createScore,
  recordMemory: db.recordMemory,
  listProjectMemories: db.listProjectMemories,
  recordTokenUsage: db.recordTokenUsage,
  setSessionCloseState: db.setSessionCloseState,
  updateSessionPhase: db.updateSessionPhase,
  consumeFreeSession: db.consumeFreeSession,
  recordExperimentEvent: db.recordExperimentEvent,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

const SID = 'ws-consume-test-0001';

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restoreDb(); __setMockAnthropicClient(null); return new Promise((r) => server.close(r)); });

function validScore(extra = {}) {
  return {
    score: 72,
    starting_point: 60,
    reasoning: 'Learner reasoned through the causal chain with two nudges.',
    gaps: 'Edge cases around the boundary condition still shaky.',
    ...extra,
  };
}

// Anthropic mock: success → a valid record_score tool_use; failure → plain text
// (no tool_use) so scoreSession returns { success:false }.
function mockScorer({ ok = true } = {}) {
  __setMockAnthropicClient({
    messages: {
      create: async () => (ok
        ? { content: [{ type: 'tool_use', name: 'record_score', input: validScore() }], usage: { input_tokens: 100, output_tokens: 50 }, model: 'claude-opus-4-7' }
        : { content: [{ type: 'text', text: 'no tool call' }], usage: { input_tokens: 100, output_tokens: 50 }, model: 'claude-opus-4-7' }),
    },
  });
}

// Install the awaiting_close mock surface. `record` collects the assertion targets.
function installCloseMocks(record, { tasteVariant }) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  const meta = {
    sessionId: SID, userId: 'u1', phase: 'awaiting_close_response',
    pendingClose: { application_problem: 'Apply the concept to a new case.' },
    tasteVariant, consent: true,
  };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({
    meta,
    messages: [
      { role: 'user', content: 'teach me' },
      { role: 'assistant', content: 'here is the close problem' },
    ],
  });
  db.createScore = async () => ({ id: 'score-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
  db.setSessionCloseState = async (args) => { record.closeStates.push(args); };
  db.consumeFreeSession = async (userId) => { record.consumeCalls.push(userId); return true; };
  db.recordExperimentEvent = async (e) => { record.events.push(e); };
}

function postClose() {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: 'my unaided answer' }] }),
  });
}

test('consume: why_summit session, A4 success → consumeFreeSession called + session_completed event', async (t) => {
  t.after(restoreDb);
  const record = { closeStates: [], consumeCalls: [], events: [] };
  installCloseMocks(record, { tasteVariant: 'why_summit' });
  mockScorer({ ok: true });

  const res = await postClose();
  await res.text(); // drain the SSE so the handler finishes (consume runs before res.end)

  assert.equal(res.status, 200);
  // Closed transition happened.
  assert.ok(record.closeStates.some((c) => c.phase === 'closed'), 'phase transitioned to closed');
  // The free taste was consumed for this user.
  assert.deepEqual(record.consumeCalls, ['u1']);
  // session_completed funnel event fired.
  assert.ok(record.events.some((e) => e.eventType === 'session_completed' && e.sessionId === SID));
});

test('consume: standard session (no variant), A4 success → consumeFreeSession NOT called', async (t) => {
  t.after(restoreDb);
  const record = { closeStates: [], consumeCalls: [], events: [] };
  installCloseMocks(record, { tasteVariant: null });
  mockScorer({ ok: true });

  const res = await postClose();
  await res.text();

  assert.equal(res.status, 200);
  assert.ok(record.closeStates.some((c) => c.phase === 'closed'), 'standard session still closes');
  // Counter-example: fails if the consume guard drops the taste_variant check
  // and burns a (non-existent) free taste on every standard close.
  assert.equal(record.consumeCalls.length, 0);
});

test('consume: why_summit session, A4 FAILURE → rolls back to loop, consumeFreeSession NOT called', async (t) => {
  t.after(restoreDb);
  const record = { closeStates: [], consumeCalls: [], events: [] };
  installCloseMocks(record, { tasteVariant: 'why_summit' });
  mockScorer({ ok: false }); // scoreSession → { success:false }

  const res = await postClose();
  await res.text();

  assert.equal(res.status, 200);
  // F8 ruling: A4 failure rolls back to loop (retryable) — NOT closed.
  assert.ok(record.closeStates.some((c) => c.phase === 'loop'), 'rolled back to loop on A4 failure');
  assert.ok(!record.closeStates.some((c) => c.phase === 'closed'), 'never transitioned to closed');
  // Counter-example: fails if consume fires off the failure path — burning the
  // free taste on a transient scoring error while the session stays open.
  assert.equal(record.consumeCalls.length, 0);
});

// ── POST /api/session/score — the Finished button (the THIRD close path) ──

function installScoreMocks(record, { tasteVariant }) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  const meta = { sessionId: SID, userId: 'u1', phase: 'loop', tasteVariant, consent: true };
  db.getSession = async () => ({
    meta,
    messages: [
      { role: 'user', content: 'teach me' },
      { role: 'assistant', content: 'here we go' },
    ],
  });
  db.createScore = async () => ({ id: 'score-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
  db.updateSessionPhase = async (args) => { record.phases.push(args); };
  db.consumeFreeSession = async (userId) => { record.consumeCalls.push(userId); return true; };
  db.recordExperimentEvent = async (e) => { record.events.push(e); };
}

function postScore() {
  return fetch(`${baseUrl}/api/session/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ sessionId: SID }),
  });
}

test('score (Finished): why_summit success → consume + close + session_completed', async (t) => {
  t.after(restoreDb);
  const record = { phases: [], consumeCalls: [], events: [] };
  installScoreMocks(record, { tasteVariant: 'why_summit' });
  mockScorer({ ok: true });
  const res = await postScore();
  await res.json().catch(() => ({}));
  assert.equal(res.status, 200);
  // The genuine-completion hooks fire on the Finished path too (the bug fix).
  assert.deepEqual(record.consumeCalls, ['u1']);
  assert.ok(record.phases.some((p) => p.phase === 'closed'), 'session marked closed');
  assert.ok(record.events.some((e) => e.eventType === 'session_completed' && e.sessionId === SID));
});

test('score (Finished): standard session success → no consume/close', async (t) => {
  t.after(restoreDb);
  const record = { phases: [], consumeCalls: [], events: [] };
  installScoreMocks(record, { tasteVariant: null });
  mockScorer({ ok: true });
  const res = await postScore();
  assert.equal(res.status, 200);
  // Counter-example: fails if the why_summit hook fires on a standard session
  // (would burn a non-existent free taste + wrongly close standard sessions).
  assert.equal(record.consumeCalls.length, 0);
  assert.equal(record.phases.length, 0);
});

test('score (Finished): why_summit A4 failure → no consume (F8)', async (t) => {
  t.after(restoreDb);
  const record = { phases: [], consumeCalls: [], events: [] };
  installScoreMocks(record, { tasteVariant: 'why_summit' });
  mockScorer({ ok: false }); // scoreSession → { success:false } → endpoint returns error before the hook
  const res = await postScore();
  assert.notEqual(res.status, 200);
  // Counter-example: fails if consume fires on a failed score.
  assert.equal(record.consumeCalls.length, 0);
});
