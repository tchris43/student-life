// @covers M3 (seeded from risk_register.md — claim not yet confirmed by a human)
// Regression test for the Stripe billing-period extraction (migration 099).
//
// THE BUG THIS PINS (found by intent-check 2026-09-01, before it ever shipped):
// stripe@22.1.1 pins API version 2026-04-22.dahlia, which moved
// current_period_start / current_period_end OFF the Subscription object and onto
// each SUBSCRIPTION ITEM. Verified in the installed SDK:
//   node_modules/stripe/cjs/resources/SubscriptionItems.d.ts:50,54  <- they live here
//   node_modules/stripe/cjs/resources/Subscriptions.d.ts            <- only as
//     list-query FILTERS ("subscriptions whose minimum ITEM current_period_end…")
//
// Reading them off the subscription gives undefined; `new Date(undefined * 1000)`
// is an Invalid Date and `.toISOString()` THROWS. Inside the webhook that becomes
// a 500 — Stripe retries, throws again, gives up — so no subscriptions row is
// ever written WHILE THE CUSTOMER KEEPS BEING BILLED $7.99/mo and receives 402
// no_access forever. Charged, never granted: the exact failure class migration
// 097 was written for, arriving from the opposite direction.
//
// Why a unit test and not an integration test: nothing else reaches this code.
// The webhook needs a signed Stripe payload, so the browser tier cannot see it
// and the failure would only have appeared on the first real subscriber.
//
// Run: node --test tests/unit/subscription-period.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { extractSubscriptionPeriod } = require('../../server.js');

// Unix seconds → the ISO strings the subscriptions mirror stores.
// Derived rather than hardcoded: a hand-typed epoch is off by a year about as
// often as not, and a wrong constant here would fail the test for a reason that
// has nothing to do with the bug it guards.
const START = Date.UTC(2026, 8, 1) / 1000;   // 2026-09-01T00:00:00Z
const END = Date.UTC(2026, 9, 1) / 1000;     // 2026-10-01T00:00:00Z

// ---------------------------------------------------------------
// THE REAL SHAPE. This is what Stripe actually sends on the pinned
// API version, and it is the case the original code got wrong.
//
// Counter-example: fails the moment anyone "simplifies" this back to
// sub.current_period_start.
// ---------------------------------------------------------------
test('reads the period from the subscription ITEM (the real Stripe shape)', () => {
  const sub = {
    id: 'sub_live',
    items: { data: [{ id: 'si_1', current_period_start: START, current_period_end: END }] },
  };
  const out = extractSubscriptionPeriod(sub);
  assert.equal(out.currentPeriodStart, '2026-09-01T00:00:00.000Z');
  assert.equal(out.currentPeriodEnd, '2026-10-01T00:00:00.000Z');
});

// Forward-compat: if a future API version moves the fields back onto the
// subscription, we must not break.
test('falls back to the subscription object when items lack the period', () => {
  const sub = {
    id: 'sub_legacy',
    items: { data: [{ id: 'si_1' }] },
    current_period_start: START,
    current_period_end: END,
  };
  const out = extractSubscriptionPeriod(sub);
  assert.equal(out.currentPeriodStart, '2026-09-01T00:00:00.000Z');
  assert.equal(out.currentPeriodEnd, '2026-10-01T00:00:00.000Z');
});

// ---------------------------------------------------------------
// THE FAILURE DIRECTION MATTERS. An unresolvable period must THROW,
// so the webhook 500s and Stripe retries.
//
// It must NOT return nulls: a null currentPeriodStart makes
// getPeriodSpendUsd return null, which resolveAccess deliberately
// treats as fail-open — turning a data bug into permanently
// unmetered access for that subscriber.
// ---------------------------------------------------------------
test('throws (never returns nulls) when no period can be resolved', () => {
  for (const sub of [
    { id: 'sub_a', items: { data: [{ id: 'si_1' }] } },   // the pre-fix bug shape
    { id: 'sub_b', items: { data: [] } },
    { id: 'sub_c' },
    {},
  ]) {
    assert.throws(
      () => extractSubscriptionPeriod(sub),
      /no resolvable billing period/,
      `must throw for ${JSON.stringify(sub)} rather than persist a null period`,
    );
  }
});

// A malformed (non-numeric) period is as dangerous as a missing one —
// it is what produced Invalid Date in the first place.
test('throws on a non-numeric period rather than producing Invalid Date', () => {
  const sub = {
    id: 'sub_bad',
    items: { data: [{ current_period_start: 'nope', current_period_end: END }] },
  };
  assert.throws(() => extractSubscriptionPeriod(sub), /no resolvable billing period/);
});

// =====================================================================
// CONTRACT — is this subscription scheduled to end?
//
// REPRODUCED LIVE 2026-09-11. Taylor cancelled through the customer portal;
// Stripe said "Cancels Oct 11", Summit kept saying "renews October 11", and the
// banner never changed. The webhook ARRIVED and we returned 200 — we simply read
// the wrong field. Event evt_1UEbtpCWpxKsT23EGHHkVe0y carried:
//
//     "cancel_at": 1791750187, "cancel_at_period_end": false
//
// API version 2026-04-22.dahlia expresses a scheduled cancellation as the
// TIMESTAMP and leaves the legacy boolean off — the same shape of change as the
// period fields moving onto the subscription item, which this file already
// covers. The SDK still types the boolean, so nothing failed to compile.
//
// COUNTER-EXAMPLE (proven by running it): reverting extractCancelAtPeriodEnd to
// `sub.cancel_at_period_end === true` turns the first case below red.
// =====================================================================

const { extractCancelAtPeriodEnd } = require('../../server.js');

// The exact payload shape from the live event. This is the case that shipped
// broken, so it is the case stated first.
test('cancel_at set with the legacy boolean false still means ENDING', () => {
  assert.equal(
    extractCancelAtPeriodEnd({ cancel_at: 1791750187, cancel_at_period_end: false }),
    true,
    'a scheduled cancellation must be recorded even when the boolean is off',
  );
});

// Kept so a future API version that moves the answer BACK to the boolean does
// not silently stop working.
test('the legacy boolean alone still means ENDING', () => {
  assert.equal(
    extractCancelAtPeriodEnd({ cancel_at: null, cancel_at_period_end: true }),
    true,
  );
});

// The negative case. Without this the helper could return true unconditionally
// and every other test here would still pass.
test('an ongoing subscription is NOT ending', () => {
  assert.equal(
    extractCancelAtPeriodEnd({ cancel_at: null, cancel_at_period_end: false }),
    false,
    'a healthy subscriber must never be told their subscription is ending',
  );
});

// Stripe sends 0 and null for "not scheduled"; neither may read as a timestamp.
test('cancel_at of 0, null or undefined is not a cancellation', () => {
  for (const at of [0, null, undefined, '']) {
    assert.equal(
      extractCancelAtPeriodEnd({ cancel_at: at, cancel_at_period_end: false }),
      false,
      `cancel_at=${JSON.stringify(at)} must not read as scheduled`,
    );
  }
});

test('a missing subscription object does not throw', () => {
  assert.equal(extractCancelAtPeriodEnd(null), false);
  assert.equal(extractCancelAtPeriodEnd(undefined), false);
});
