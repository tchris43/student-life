// @covers A2 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the /api/chat subsequent-turn ownership re-check.
//
// SECURITY BOUNDARY (IDOR): the first-turn paywall gate authenticates NEW
// sessions, but continuing an EXISTING session was previously un-gated — anyone
// with a sessionId could POST turns to another user's session (burn API spend +
// pollute the transcript). The guard enforces that the caller owns the session
// whenever it has an owner. 404 (not 403) to avoid leaking session existence —
// mirrors /api/session/score L2 + requireProjectOwnership.
//
// Counter-example (what makes the negative control fail): removing the
//   `if (existingSessionMeta && existingSessionMeta.userId &&
//        existingSessionMeta.userId !== req.user_id) return 404`
// guard — a non-owner's subsequent turn would then proceed to callModel (200)
// instead of 404. Origin: Taylor 2026-06-12 (Ring 1 audit — /api/chat).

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
};
function restoreDb() {
  Object.assign(db, ORIGINAL);
}

// A subsequent-turn session row owned by `ownerUserId`, phase=loop so the
// request (if it passes the ownership guard) flows into the normal A3 path.
function installSessionOwnedBy(ownerUserId) {
  db.isEnabled = () => true;
  db.getSessionMeta = async () => ({
    sessionId: 'sess-existing',
    userId: ownerUserId, // null = legacy/ownerless session
    isBypassSession: true,
    projectId: null,
    bypassProjectCurriculum: false,
    phase: 'loop',
    gameplan: { curriculum: [], today: 'continue' },
    consent: false,
  });
  db.recordChatExchange = () => true;
  db.recordTokenUsage = async () => {};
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

// A valid alternating sequence ending in user — a subsequent (turn 3) request.
const SUBSEQUENT_MESSAGES = [
  { role: 'user', content: 'q1' },
  { role: 'assistant', content: 'a1' },
  { role: 'user', content: 'q2' },
];

function postChat({ userId, sessionId = 'sess-existing' }) {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ sessionId, messages: SUBSEQUENT_MESSAGES, consent: false }),
  });
}

// NEGATIVE CONTROL — the security assertion.
// A non-owner continuing someone else's session must 404 (no existence leak).
test('subsequent turn by a non-owner is rejected 404', async () => {
  installSessionOwnedBy('victim-user');
  const res = await postChat({ userId: 'attacker-user' });
  assert.equal(res.status, 404, 'non-owner reached the session (no ownership guard)');
  const body = await res.json();
  assert.equal(body.error, 'session_not_found');
  restoreDb();
});

// POSITIVE CONTROL — the owner must still be able to continue their session.
test('subsequent turn by the owner is allowed (not 404)', async () => {
  installSessionOwnedBy('owner-user');
  const res = await postChat({ userId: 'owner-user' });
  assert.notEqual(res.status, 404, 'owner was blocked from their own session');
  res.body?.cancel?.();
  restoreDb();
});

// LEGACY — pre-paywall ownerless sessions (userId=null) have no owner to check,
// so they are NOT 404'd (continuity for old friends-testing sessions).
test('subsequent turn on a legacy ownerless session is allowed', async () => {
  installSessionOwnedBy(null);
  const res = await postChat({ userId: 'some-user' });
  assert.notEqual(res.status, 404, 'legacy ownerless session was wrongly blocked');
  res.body?.cancel?.();
  restoreDb();
});
