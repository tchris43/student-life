// Unit tests for the /api/chat "non-intake turn requires Agent 2's handoff" guard.
//
// BUG (todo #142, real repro 2026-07-17 session c1227c98): a session parked in a
// terminal/non-teaching phase — 'design_closed' (the curriculum-design setup
// session) — fell through the probe/design dispatch to the Agent 3 (teaching
// loop) branch. A3 only receives the session gameplan (Agent 2's handoff artifact)
// when phase is 'loop' or 'closed', so on 'design_closed' it woke with NO brief
// and emitted an internal "Waiting on the brief from Agent 2…" message straight
// to the learner. The guard: a non-'intake' turn with no gameplan is refused 409
// instead of routing to A3.
//
// Counter-example (this test fails if the guard is wrong or removed): a
// 'design_closed' session carries a DESIGN gameplan (verified in prod: all
// design_closed rows have gameplan IS NOT NULL), so the original
// `!sessionGameplan` guard could NOT fire on it — it fell through to the A3
// branch → 200 SSE stream carrying the leaked internal message. The guard now
// keys on PHASE: only {loop, closed} may resume to A3; anything else non-intake
// (incl. design_closed WITH a gameplan) is refused. So the design_closed case
// below fails against the old gameplan-null guard and passes against the new one.
//
// Origin: Taylor 2026-07-21 (todo #142); hardened 2026-07-22 after finding the
// gameplan-null guard was a no-op for design_closed (which always has a gameplan).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  recordChatExchange: db.recordChatExchange,
  recordTokenUsage: db.recordTokenUsage,
  getProjectSourceText: db.getProjectSourceText,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

// Resumed turn: getSessionMeta returns a non-null row → isFirstTurn=false, so the
// first-turn paywall gate is skipped and routing lands on the phase branch.
function installResumedSession(meta) {
  db.isEnabled = () => true;
  db.getSessionMeta = async () => meta;
  db.recordChatExchange = () => true;
  db.recordTokenUsage = async () => {};
  db.getProjectSourceText = async () => '';
}

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

function postResumedTurn({ userId }) {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({
      sessionId: 'dcg-' + Math.random().toString(36).slice(2, 10),
      messages: [{ role: 'user', content: 'hello' }],
    }),
  });
}

// NEGATIVE CONTROL — the bug assertion. A 'design_closed' session must be
// refused, NOT routed to A3 — EVEN THOUGH it carries a (design) gameplan. This
// is the todo #142 root cause the original `!sessionGameplan` guard missed: it
// only refused null-gameplan sessions, but design_closed always has one.
test('resumed design_closed session (WITH a gameplan) is refused 409 instead of leaking an A3 message', async () => {
  installResumedSession({
    sessionId: 's', userId: 'learner-1', phase: 'design_closed',
    gameplan: { master_gameplan: 'design arc' }, isBypassSession: true, projectId: 'p1',
    bypassProjectCurriculum: false, consent: false,
  });
  const res = await postResumedTurn({ userId: 'learner-1' });
  assert.equal(res.status, 409, 'design_closed turn was not refused → A3 would leak its internal message');
  const json = await res.json();
  assert.equal(json.code, 'session_not_resumable', 'wrong/absent machine code on the refusal');
  assert.match(json.error, /new session/i, 'learner-facing message should tell them to start a new session');
  restoreDb();
});

// POSITIVE CONTROL — the guard must NOT over-fire. A valid 'loop' session carries
// a gameplan (A2 handoff exists), so it routes to A3 normally.
test('resumed loop session WITH a gameplan is NOT refused (guard does not over-fire)', async () => {
  installResumedSession({
    sessionId: 't', userId: 'learner-2', phase: 'loop',
    gameplan: { ceiling: 'x' }, isBypassSession: true, projectId: null,
    bypassProjectCurriculum: false, consent: false,
  });
  const res = await postResumedTurn({ userId: 'learner-2' });
  assert.notEqual(res.status, 409, 'a valid loop session was wrongly refused by the guard');
  res.body?.cancel?.();
  restoreDb();
});

// POSITIVE CONTROL — the allowlist must admit 'closed'. A scored session stays in
// phase 'closed' and falls through to A3 for the post-score review path (2026-07-17,
// Taylor). The phase allowlist is {loop, closed}, so a closed session with a
// gameplan must NOT be refused — else post-score follow-up questions break.
test('resumed closed session WITH a gameplan is NOT refused (post-score review survives the allowlist)', async () => {
  installResumedSession({
    sessionId: 'c', userId: 'learner-3', phase: 'closed',
    gameplan: { ceiling: 'x' }, isBypassSession: true, projectId: null,
    bypassProjectCurriculum: false, consent: false,
  });
  const res = await postResumedTurn({ userId: 'learner-3' });
  assert.notEqual(res.status, 409, 'a closed session (post-score review) was wrongly refused by the guard');
  res.body?.cancel?.();
  restoreDb();
});
