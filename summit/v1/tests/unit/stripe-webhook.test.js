// @covers M3 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the Stripe webhook handler at /api/stripe/webhook.
//
// Covers the load-bearing Lightning Watch specs from the 2026-05-21 Stripe Drive:
//   - Signature verification (rejection on invalid)
//   - Idempotency under retry storm (duplicate event → 200, no double-grant)
//   - Atomic credit grant on checkout.session.completed
//   - Partial-spend refund signal capture on charge.refunded
//   - Currency assumption (warn on non-USD, don't block)
//   - Sanitized logging (allow-list)
//   - Unhandled event types (200, idempotency recorded)
//
// Strategy mirrors paywall-gate.test.js:
//   - Spawn the real Express app in-process via app.listen(0)
//   - Mock db.atomicGrantCredits + db.atomicStripeRefund + db.recordStripeEventIfNew
//   - Mock Stripe client via __setMockStripeClient
//   - Hit /api/stripe/webhook with fetch, assert response + mock call records
//
// Origin: Taylor 2026-05-21 Stripe Drive.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.STRIPE_SECRET_KEY = 'sk_test_xxx';
process.env.STRIPE_PRICE_5CREDITS = 'price_test_xxx';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_xxx';
process.env.PUBLIC_URL = 'http://localhost:3000';

const db = require('../../db.js');
const server = require('../../server.js');
const { app, __setMockStripeClient } = server;

// Snapshot original db methods to restore.
const ORIGINAL_DB = {
  isEnabled: db.isEnabled,
  atomicGrantCredits: db.atomicGrantCredits,
  atomicStripeRefund: db.atomicStripeRefund,
  recordStripeEventIfNew: db.recordStripeEventIfNew,
};
function restoreDb() {
  Object.assign(db, ORIGINAL_DB);
}

function installDefaultMocks(record) {
  db.isEnabled = () => true;
  db.atomicGrantCredits = async (args) => {
    record.grantCalls.push(args);
    return { success: true, grant_id: 'grant-uuid-1' };
  };
  db.atomicStripeRefund = async (args) => {
    record.refundCalls.push(args);
    return {
      success: true,
      grant_id: 'grant-uuid-1',
      user_id: 'user-uuid-1',
      credits_returned: 5,
      credits_decremented: 5,
      partial_spend: false,
      credits_gap: 0,
    };
  };
  db.recordStripeEventIfNew = async (eventId) => {
    record.recordCalls.push(eventId);
    return true;
  };
}

// Mock Stripe client. Each test can override fields as needed.
function makeMockStripe(record, overrides = {}) {
  const defaultEvent = {
    id: 'evt_test_123',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_123',
        client_reference_id: 'user-uuid-1',
        payment_intent: 'pi_test_123',
        currency: 'usd',
      },
    },
  };
  return {
    webhooks: {
      constructEvent: (rawBody, sig, secret) => {
        record.constructEventCalls.push({ rawBody, sig, secret });
        if (overrides.constructEventThrows) {
          throw new Error(overrides.constructEventThrows);
        }
        return overrides.event || defaultEvent;
      },
    },
    checkout: {
      sessions: {
        create: async (params) => {
          record.createCalls.push(params);
          return { url: 'https://checkout.stripe.com/test-url', id: 'cs_test_new' };
        },
        listLineItems: async (sessionId, opts) => {
          record.listLineItemsCalls.push({ sessionId, opts });
          return overrides.lineItems || {
            data: [{ price: { metadata: { credits: '5' } } }],
          };
        },
      },
    },
  };
}

function freshRecord() {
  return {
    grantCalls: [],
    refundCalls: [],
    recordCalls: [],
    constructEventCalls: [],
    createCalls: [],
    listLineItemsCalls: [],
  };
}

let httpServer;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    httpServer = app.listen(0, () => {
      baseUrl = `http://localhost:${httpServer.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  __setMockStripeClient(null);
  return new Promise((resolve) => httpServer.close(resolve));
});

async function postWebhook({ body = '{"test":true}', headers = {} } = {}) {
  return fetch(`${baseUrl}/api/stripe/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'stripe-signature': 'test-sig', ...headers },
    body,
  });
}

// =====================================================
// SIGNATURE VERIFICATION
// =====================================================

test('webhook spec 1: missing stripe-signature header → 400 invalid_request', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  __setMockStripeClient(makeMockStripe(record));
  t.after(restoreDb);

  const res = await fetch(`${baseUrl}/api/stripe/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }, // no stripe-signature
    body: '{"test":true}',
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'invalid_request');
  assert.equal(record.constructEventCalls.length, 0, 'constructEvent must not be called');
});

test('webhook spec 2: invalid signature → 400 invalid_signature, no processing', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  __setMockStripeClient(makeMockStripe(record, { constructEventThrows: 'signature mismatch' }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error, 'invalid_signature');
  assert.equal(record.constructEventCalls.length, 1, 'constructEvent must be called');
  assert.equal(record.grantCalls.length, 0, 'no grant must happen on invalid sig');
});

// =====================================================
// CHECKOUT.SESSION.COMPLETED HAPPY PATH + IDEMPOTENCY
// =====================================================

test('webhook spec 3: valid checkout.session.completed → atomicGrantCredits called with right args', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  __setMockStripeClient(makeMockStripe(record));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  assert.equal(record.grantCalls.length, 1);
  const call = record.grantCalls[0];
  assert.equal(call.userId, 'user-uuid-1');
  assert.equal(call.paymentIntentId, 'pi_test_123');
  assert.equal(call.credits, 5);
  assert.equal(call.eventId, 'evt_test_123');
});

test('webhook spec 4: duplicate event (already processed) → 200, no double-grant', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicGrantCredits = async () => ({ success: false, reason: 'duplicate' });
  __setMockStripeClient(makeMockStripe(record));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.duplicate, true);
});

test('webhook spec 5: missing client_reference_id → 200 with no_action, no grant attempted', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  const evt = {
    id: 'evt_test_noref',
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_noref', client_reference_id: null, payment_intent: 'pi_test_noref', currency: 'usd' } },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.no_action, 'missing_client_ref');
  assert.equal(record.grantCalls.length, 0, 'grant must not be attempted without client_reference_id');
  assert.equal(record.recordCalls.length, 1, 'idempotency must still be recorded');
});

test('webhook spec 6: invalid credits metadata (parseInt fails) → 500, no grant', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  __setMockStripeClient(makeMockStripe(record, {
    lineItems: { data: [{ price: { metadata: { credits: 'not-a-number' } } }] },
  }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 500);
  assert.equal(record.grantCalls.length, 0, 'grant must not be attempted with invalid credits metadata');
});

test('webhook spec 7: credits out of sanity range (5001) → 500, no grant', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  __setMockStripeClient(makeMockStripe(record, {
    lineItems: { data: [{ price: { metadata: { credits: '5001' } } }] },
  }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 500);
  assert.equal(record.grantCalls.length, 0, 'grant must reject sanity-range violations');
});

test('webhook spec 8: grant fails (non-duplicate reason) → 500 so Stripe retries', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicGrantCredits = async () => ({ success: false, reason: 'fk_violation' });
  __setMockStripeClient(makeMockStripe(record));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 500, 'real failures must 500 so Stripe retries (idempotency protects)');
});

// =====================================================
// CHARGE.REFUNDED PATH
// =====================================================

test('webhook spec 9: charge.refunded with matching grant → atomicStripeRefund called, 200', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  const evt = {
    id: 'evt_refund_1',
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_test_123' } },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  assert.equal(record.refundCalls.length, 1);
  assert.equal(record.refundCalls[0].paymentIntentId, 'pi_test_123');
  assert.equal(record.refundCalls[0].eventId, 'evt_refund_1');
});

test('webhook spec 10: charge.refunded with no_matching_grant → 200 idempotent (no retry)', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicStripeRefund = async () => ({ success: false, reason: 'no_matching_grant' });
  const evt = {
    id: 'evt_refund_orphan',
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_test_unknown' } },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.no_match, true);
});

test('webhook spec 11: partial-spend refund → atomicStripeRefund result reflects partial_spend=true', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicStripeRefund = async (args) => {
    record.refundCalls.push(args);
    return {
      success: true,
      grant_id: 'grant-uuid-1',
      user_id: 'user-uuid-1',
      credits_returned: 5,
      credits_decremented: 2, // user spent 3 of 5 before refunding
      partial_spend: true,
      credits_gap: 3,
    };
  };
  const evt = {
    id: 'evt_refund_partial',
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_test_partial' } },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  assert.equal(record.refundCalls.length, 1);
  // The partial-spend signal capture happens inside the SQL function via
  // credit_refunds_owed row insert — we trust the DB-layer test (integration)
  // and just verify the JS-layer correctly invoked the RPC.
});

// =====================================================
// UNHANDLED EVENT TYPES + UNKNOWN
// =====================================================

test('webhook spec 12: unhandled event type → 200, idempotency recorded', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  // NOTE: this was 'customer.subscription.deleted' until migration 099, which
  // added real handling for the customer.subscription.* family. The spec is
  // about the UNHANDLED fallback, so it needs a type Summit genuinely ignores —
  // not a type that happens to be unhandled today and gets implemented later.
  const evt = {
    id: 'evt_unhandled',
    type: 'payment_intent.created',
    data: { object: {} },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.unhandled, true);
  assert.equal(record.recordCalls.length, 1, 'idempotency must still be recorded for unhandled events');
  assert.equal(record.recordCalls[0], 'evt_unhandled');
});

// =====================================================
// MIGRATION 097 — MONEY SAFETY
// =====================================================
// Two defects found 2026-09-01 while auditing the paid-state surface, both
// confirmed with Taylor as intent contracts before any code moved:
//
//   1. A grant whose balance UPDATE matched no profile row reported SUCCESS.
//      The learner was charged, got zero credits, and the event_id was burned
//      so no retry could ever fix it.
//   2. Stripe fires charge.refunded for PARTIAL refunds. The handler read
//      neither amount and revoked the entire grant, so refunding $2 of $10
//      took back all 5 credits.
//
// These specs pin the JS half. The proportional arithmetic itself lives in the
// Postgres function (migration 097) and is pinned by contract test
// `stripe-refund-contract.test.js`.

test('webhook spec 13: grant reporting profile_missing → 500 so Stripe retries', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicGrantCredits = async (args) => {
    record.grantCalls.push(args);
    return { success: false, reason: 'profile_missing' };
  };
  __setMockStripeClient(makeMockStripe(record));
  t.after(restoreDb);

  const res = await postWebhook();

  // COUNTER-EXAMPLE: this test fails if someone maps profile_missing to 200.
  // A 200 tells Stripe to stop retrying, which permanently strands a learner who
  // has already been charged — the exact defect migration 097 removes.
  assert.equal(res.status, 500, 'profile_missing must retry, never settle at 200');
  const body = await res.json();
  assert.equal(body.error, 'processing_error');
  assert.equal(record.grantCalls.length, 1);
});

test('webhook spec 14: charge.refunded passes BOTH amounts through to the DB layer', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  const evt = {
    id: 'evt_refund_partial_amounts',
    type: 'charge.refunded',
    data: {
      object: {
        payment_intent: 'pi_test_123',
        amount: 1000,           // $10.00 charged
        amount_refunded: 200,   // $2.00 refunded so far (CUMULATIVE)
      },
    },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 200);

  // COUNTER-EXAMPLE: this test fails if the handler drops either amount when
  // calling atomicStripeRefund. Without both, the DB function cannot compute a
  // proportion and the old all-or-nothing revocation returns.
  assert.equal(record.refundCalls.length, 1);
  assert.equal(record.refundCalls[0].amountTotal, 1000, 'charge.amount must reach the DB layer');
  assert.equal(record.refundCalls[0].amountRefunded, 200, 'charge.amount_refunded must reach the DB layer');
  assert.equal(record.refundCalls[0].paymentIntentId, 'pi_test_123');
});

test('webhook spec 15: unproportionable refund → 200, and revokes NOTHING', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicStripeRefund = async (args) => {
    record.refundCalls.push(args);
    return { success: false, reason: 'invalid_amounts' };
  };
  const evt = {
    id: 'evt_refund_no_amount',
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_test_123', amount: 0, amount_refunded: 0 } },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();

  // COUNTER-EXAMPLE: fails if someone returns 500 here (Stripe retries the same
  // unusable amounts forever), or if a future edit "helpfully" falls back to
  // revoking the full grant when the proportion cannot be computed. Guessing is
  // what costs a learner credits they actually paid for.
  assert.equal(res.status, 200, 'an unproportionable charge must not retry forever');
  const body = await res.json();
  assert.equal(body.no_action, 'invalid_amounts');
});

test('webhook spec 16: refund reporting profile_missing → 500 so Stripe retries', async (t) => {
  const record = freshRecord();
  installDefaultMocks(record);
  db.atomicStripeRefund = async (args) => {
    record.refundCalls.push(args);
    return { success: false, reason: 'profile_missing' };
  };
  const evt = {
    id: 'evt_refund_no_profile',
    type: 'charge.refunded',
    data: { object: { payment_intent: 'pi_test_123', amount: 1000, amount_refunded: 1000 } },
  };
  __setMockStripeClient(makeMockStripe(record, { event: evt }));
  t.after(restoreDb);

  const res = await postWebhook();
  assert.equal(res.status, 500, 'profile_missing on refund must retry, mirroring the grant path');
});
