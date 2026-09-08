// Unit tests for lib/subscription-access.js — the $7.99/mo access decision.
//
// This module is the ONLY place that answers "may this user start a session".
// The gate, the /api/me/credits status endpoint and these tests all read it, so
// a money rule cannot drift between them.
//
// Taylor's rulings under test (2026-09-01):
//   - $7.99/mo subscription replaces the 5-credit pack as the paid path.
//   - Soft spend cap, default $10 of model cost per billing period.
//   - Credits stop being SOLD but existing balances still open a session.
//   - Subscription is preferred over credits when a user has both.
//
// Run: node --test tests/unit/subscription-access.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveAccess, capForSubscription, configuredCapUsd, DEFAULT_SPEND_CAP_USD,
} = require('../../lib/subscription-access.js');

// Minimal db double. Each test says only what it cares about.
function fakeDb({ subscription = null, spend = 0 } = {}) {
  return {
    getSubscription: async () => subscription,
    getPeriodSpendUsd: async () => spend,
  };
}

const activeSub = (over = {}) => ({
  status: 'active',
  isActive: true,
  currentPeriodStart: '2026-09-01T00:00:00.000Z',
  currentPeriodEnd: '2026-10-01T00:00:00.000Z',
  cancelAtPeriodEnd: false,
  spendCapUsd: null,
  ...over,
});

// ---------------------------------------------------------------
// Bypass — internal accounts, first in the order so nothing below
// can lock an operator out during an incident.
// Counter-example: fails if the bypass check moves after the
// subscription lookup and a spend cap is applied to staff.
// ---------------------------------------------------------------
test('bypass profile is allowed without any subscription or credit read', async () => {
  let touched = false;
  const db = {
    getSubscription: async () => { touched = true; return null; },
    getPeriodSpendUsd: async () => { touched = true; return 0; },
  };
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: true, creditBalance: 0 }, db });
  assert.equal(r.allowed, true);
  assert.equal(r.mode, 'bypass');
  assert.equal(touched, false, 'bypass must short-circuit before any billing read');
});

// ---------------------------------------------------------------
// The paid path.
// ---------------------------------------------------------------
test('active subscriber under the cap is allowed', async () => {
  const db = fakeDb({ subscription: activeSub(), spend: 3.5 });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, true);
  assert.equal(r.mode, 'subscription');
  assert.equal(r.spendUsd, 3.5);
  assert.equal(r.capUsd, DEFAULT_SPEND_CAP_USD);
});

// The soft block. Enforced at session start only — see the module header for
// why that is what makes it soft.
test('active subscriber AT the cap is blocked with a reset date', async () => {
  const db = fakeDb({ subscription: activeSub(), spend: 10 });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'spend_cap_reached');
  assert.equal(r.resetAt, '2026-10-01T00:00:00.000Z', 'learner must be told when it resets');
});

// Boundary: the cap is >=, so exactly-at-cap blocks and a cent under does not.
test('cap boundary: one cent under the cap still runs', async () => {
  const db = fakeDb({ subscription: activeSub(), spend: 9.99 });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, true);
});

// ---------------------------------------------------------------
// FAIL OPEN on an unknown spend. A paying subscriber locked out by a
// transient DB blip is worse than one unmetered session.
// Counter-example: fails if getPeriodSpendUsd's null is ever coerced
// to 0 or treated as over-cap.
// ---------------------------------------------------------------
test('unreadable spend fails OPEN for an active subscriber', async () => {
  const db = fakeDb({ subscription: activeSub(), spend: null });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, true, 'a DB blip must not lock out someone who paid');
  assert.equal(r.spendUsd, null, 'unknown spend stays unknown, never 0');
});

// ---------------------------------------------------------------
// Legacy credits — sold under the old per-session model, still honoured.
// ---------------------------------------------------------------
test('no subscription but legacy credits → allowed, unmetered', async () => {
  const db = fakeDb({ subscription: null });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 3 }, db });
  assert.equal(r.allowed, true);
  assert.equal(r.mode, 'credits');
  assert.equal(r.capUsd, null, 'credits predate the cap and must not be metered by it');
});

// Subscription wins over credits, so a subscriber does not silently burn
// legacy credits they already paid for separately.
test('subscription is preferred over legacy credits when the user has both', async () => {
  const db = fakeDb({ subscription: activeSub(), spend: 1 });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 5 }, db });
  assert.equal(r.mode, 'subscription', 'a subscriber must not burn their old credits');
});

// ---------------------------------------------------------------
// No access.
// ---------------------------------------------------------------
test('no subscription and no credits → 402-shaped no_access', async () => {
  const db = fakeDb({ subscription: null });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'no_access');
});

// past_due must NOT grant access, and must be distinguishable from
// never-subscribed so the 402 can be worded correctly.
test('past_due subscription is denied, and says so distinctly', async () => {
  const db = fakeDb({ subscription: activeSub({ status: 'past_due', isActive: false }) });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'subscription_inactive');
});

// A cancelled-but-not-yet-ended subscriber keeps what they paid for
// (Taylor 2026-09-01). cancelAtPeriodEnd is display state, not a gate.
// Counter-example: fails if cancel_at_period_end is ever added to the
// access condition.
test('cancel_at_period_end does NOT revoke access before the period ends', async () => {
  const db = fakeDb({ subscription: activeSub({ cancelAtPeriodEnd: true }), spend: 0 });
  const r = await resolveAccess({ userId: 'u1', profile: { isBypass: false, creditBalance: 0 }, db });
  assert.equal(r.allowed, true, 'they paid for the rest of the period');
});

// ---------------------------------------------------------------
// Cap resolution.
// ---------------------------------------------------------------
test('per-user spend_cap_usd overrides the default', () => {
  assert.equal(capForSubscription({ spendCapUsd: 25 }), 25);
  assert.equal(capForSubscription({ spendCapUsd: null }), DEFAULT_SPEND_CAP_USD);
});

// A malformed env var must not become a 0 cap — that would lock out
// every paying subscriber at once.
test('malformed SUBSCRIPTION_SPEND_CAP_USD falls back to the default', (t) => {
  const original = process.env.SUBSCRIPTION_SPEND_CAP_USD;
  t.after(() => {
    if (original === undefined) delete process.env.SUBSCRIPTION_SPEND_CAP_USD;
    else process.env.SUBSCRIPTION_SPEND_CAP_USD = original;
  });
  for (const bad of ['', 'abc', '0', '-5']) {
    process.env.SUBSCRIPTION_SPEND_CAP_USD = bad;
    assert.equal(configuredCapUsd(), DEFAULT_SPEND_CAP_USD, `"${bad}" must not become the cap`);
  }
  process.env.SUBSCRIPTION_SPEND_CAP_USD = '20';
  assert.equal(configuredCapUsd(), 20, 'a valid override still applies');
});
