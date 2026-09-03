// Contract test: the /api/chat session-start gate under the $7.99/mo
// subscription (migration 099).
//
// THE INVARIANT WORTH PINNING: `sessions.access_mode` is what the three credit
// decrement sites branch on. If a subscriber's session is stamped 'credits',
// the decrement fires, finds a zero balance, and 402s a PAYING customer in the
// middle of their own session. That failure is silent until a real subscriber
// hits it, which is exactly the class of money bug this repo keeps finding.
//
// So these tests assert the stamp, not the decrement: the stamp is the cause,
// it is checkable without driving a whole session to end_intake, and it is what
// a future refactor would break.
//
// Strategy mirrors tests/unit/paywall-gate.test.js: spawn the real app
// in-process, mock db.* directly (CommonJS exports are mutable), authenticate
// with SUMMIT_TEST_AUTH + X-Test-User-Id.
//
// Run: node --test tests/unit/subscription-gate.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
// Same reason paywall-gate.test.js pins this: a first turn on a null-master
// project routes to the Curriculum Designer BEFORE this gate. These tests send
// no projectId, but pinning it keeps that path from ever silently swallowing
// them if the dispatch conditions change.
process.env.CURRICULUM_DESIGNER_ENABLED = '0';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getProfile: db.getProfile,
  getSubscription: db.getSubscription,
  getPeriodSpendUsd: db.getPeriodSpendUsd,
  insertSessionStub: db.insertSessionStub,
  atomicDecrementCredit: db.atomicDecrementCredit,
  recordChatExchange: db.recordChatExchange,
};

function restoreDb() {
  Object.assign(db, ORIGINAL);
}

const PERIOD_END = '2026-10-01T00:00:00.000Z';

function installMocks(record, { creditBalance = 0, isBypass = false, subscription = null, spend = 0 }) {
  db.isEnabled = () => true;
  db.getSessionMeta = async () => null;                    // first turn
  db.getProfile = async (userId) => ({
    userId, creditBalance, totalPaidSessions: 0, isBypass,
  });
  db.getSubscription = async () => subscription;
  db.getPeriodSpendUsd = async () => spend;
  db.insertSessionStub = async (args) => { record.stubs.push(args); };
  db.atomicDecrementCredit = async () => {
    record.decrements += 1;
    return { success: true, newBalance: 0 };
  };
  db.recordChatExchange = () => true;
}

const activeSub = (over = {}) => ({
  status: 'active',
  isActive: true,
  currentPeriodStart: '2026-09-01T00:00:00.000Z',
  currentPeriodEnd: PERIOD_END,
  cancelAtPeriodEnd: false,
  spendCapUsd: null,
  ...over,
});

function newRecord() { return { stubs: [], decrements: 0 }; }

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

async function postFirstTurn(userId) {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({
      sessionId: 'test-session-' + Math.random().toString(36).slice(2, 10),
      testerName: 'test',
      consent: false,
      messages: [{ role: 'user', content: 'hi' }],
    }),
  });
}

// ---------------------------------------------------------------
// THE CORE INVARIANT. A subscriber's session is stamped 'subscription',
// which is what makes every decrement site skip them.
//
// Counter-example: fails if the gate stops passing accessMode to
// insertSessionStub, or stamps a subscriber 'credits' — either of which
// would 402 a paying customer mid-session.
// ---------------------------------------------------------------
test('an active subscriber is stamped access_mode=subscription, never charged', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 0, subscription: activeSub(), spend: 2 });
  t.after(restoreDb);

  await postFirstTurn('u-subscriber');

  assert.equal(record.stubs.length, 1, 'the session should have been created');
  assert.equal(record.stubs[0].accessMode, 'subscription');
  assert.equal(record.stubs[0].isBypassSession, false,
    'a subscriber is NOT a bypass account — that column means "internal"');
  assert.equal(record.decrements, 0, 'a subscriber must never have a credit taken');
});

// A subscriber who ALSO holds legacy credits must still be stamped
// 'subscription', or they silently burn credits they paid for separately.
test('a subscriber holding legacy credits is still stamped subscription', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 5, subscription: activeSub(), spend: 0 });
  t.after(restoreDb);

  await postFirstTurn('u-both');

  assert.equal(record.stubs[0].accessMode, 'subscription',
    'subscription must win over credits, or the learner is double-charged');
});

// ---------------------------------------------------------------
// Legacy credit holders keep working — credits stopped being SOLD,
// they did not stop being VALID.
// ---------------------------------------------------------------
test('a legacy credit holder is stamped access_mode=credits', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 3, subscription: null });
  t.after(restoreDb);

  await postFirstTurn('u-credits');

  assert.equal(record.stubs.length, 1);
  assert.equal(record.stubs[0].accessMode, 'credits');
});

// ---------------------------------------------------------------
// The soft block. 429 (not 402) because they HAVE paid — a 402 would
// send a paying subscriber to the buy page.
// ---------------------------------------------------------------
test('a subscriber at the spend cap gets 429 with a reset date, and no session', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 0, subscription: activeSub(), spend: 999 });
  t.after(restoreDb);

  const res = await postFirstTurn('u-capped');
  const body = await res.json();

  assert.equal(res.status, 429, 'a paying subscriber must not be told to pay again');
  assert.equal(body.error, 'spend_cap_reached');
  assert.equal(body.resetAt, PERIOD_END, 'the learner must be told when it resets');
  assert.equal(record.stubs.length, 0, 'no session should be created past the cap');
});

// ---------------------------------------------------------------
// No access at all.
//
// NOTE — this is NOT a 402. A standalone first turn from a non-bypass user with
// zero credits and no subscription is routed to the FREEMIUM PROBE by the
// branch above the gate (server.js, "free-tier explorer"), which is deliberate
// product behaviour and predates subscriptions: the free probe is the top of
// the funnel. The 402 fires for a user who reaches the gate proper — e.g. a
// project start, which skips the freemium branch.
//
// What matters for money is asserted here instead: such a user must not be
// handed a PAID session. No access_mode stamp, no credit taken.
//
// Counter-example: fails if the freemium branch ever starts creating a normal
// session stub, which would give unpaid users the paid path.
test('a user with neither subscription nor credits is never given a paid session', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 0, subscription: null });
  t.after(restoreDb);

  await postFirstTurn('u-broke');

  // The freemium probe creates a session stub of its OWN (it is a real session,
  // just a free one), so "no stub at all" is the wrong assertion. What must hold
  // is that no stub carries a PAID access_mode stamp — only the gate sets that,
  // and reaching the gate is what this user must not do.
  const paidStamps = record.stubs.filter(
    (x) => x.accessMode === 'subscription' || x.accessMode === 'credits',
  );
  assert.equal(paidStamps.length, 0, 'a user with no access must never be stamped as paid');
  assert.equal(record.decrements, 0);
});

// Bypass is unchanged by all of this.
test('a bypass account is still stamped bypass and never metered', async (t) => {
  const record = newRecord();
  installMocks(record, { creditBalance: 0, isBypass: true });
  t.after(restoreDb);

  await postFirstTurn('u-bypass');

  assert.equal(record.stubs[0].accessMode, 'bypass');
  assert.equal(record.stubs[0].isBypassSession, true);
  assert.equal(record.decrements, 0);
});
