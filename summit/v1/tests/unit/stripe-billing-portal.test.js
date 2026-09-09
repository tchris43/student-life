// CONTRACT TEST — POST /api/stripe/billing-portal
// =====================================================================
//
// WHY THIS FILE EXISTS
//   This endpoint is the ONLY way a paying learner can cancel. paywall.html
//   promises "Cancel anytime" and, until 2026-09-09, nothing implemented it.
//   The endpoint is about to carry real money: a customer who cannot find a
//   cancel button files a chargeback instead, which costs the disputed amount
//   plus a fee and counts against the Stripe account's dispute rate.
//
//   The blast-radius pass (2026-09-09) found the endpoint had NO test, and named
//   its load-bearing invariant: the Stripe customer id is resolved SERVER-SIDE
//   from the caller's own subscription row and NEVER from the request body. If
//   that regresses, any signed-in user gets a portal session for someone else's
//   billing account — their saved card, their invoices, their cancel button —
//   and nothing throws, nothing 500s, no existing test goes red.
//
//   Pinned as ONE contract test on the surface rather than one test per caller,
//   per CLAUDE.md's blast-radius→contract-test rule.
//
// COUNTER-EXAMPLE (this suite goes red if someone writes any of these):
//   - `customer: req.body.customer` (or `|| req.body.customer`) in place of the
//     subscription lookup                       -> "ignores a body-supplied customer id"
//   - dropping the `req.user_id` guard          -> "unauthenticated caller"
//   - returning a portal for a user with no subscription row (e.g. `?.` chaining
//     that lets `undefined` through to Stripe)  -> "no subscription"
//
// TIER: in-process unit. Spawns the real Express app, mocks db.* and the Stripe
//   client. No network, no live Stripe, safe in the deploy gate.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const server = require('../../server.js');
const { app } = server;

const ORIGINAL = { getSubscription: db.getSubscription };

// The victim and the attacker. The attacker holds a real session and a real
// subscription of their own; the question is whose billing they can reach.
const ATTACKER_USER = 'user-attacker';
const ATTACKER_CUSTOMER = 'cus_ATTACKER';
const VICTIM_CUSTOMER = 'cus_VICTIM';

let listener;
let baseUrl;

test.before(async () => {
  listener = app.listen(0);
  await new Promise((r) => listener.once('listening', r));
  baseUrl = `http://127.0.0.1:${listener.address().port}`;
});

test.after(() => {
  Object.assign(db, ORIGINAL);
  server.__setMockStripeClient(null);
  if (listener) listener.close();
});

// Records every customer id handed to Stripe, so a test can assert on the
// ARGUMENT rather than on the returned URL — the argument is the invariant.
function installMocks({ subscription }) {
  const seen = [];
  db.getSubscription = async (userId) =>
    (typeof subscription === 'function' ? subscription(userId) : subscription);
  server.__setMockStripeClient({
    billingPortal: {
      sessions: {
        create: async ({ customer }) => {
          seen.push(customer);
          return { url: `https://billing.stripe.test/session/${customer}` };
        },
      },
    },
  });
  return seen;
}

function post(body, userId) {
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers['X-Test-User-Id'] = userId;
  return fetch(`${baseUrl}/api/stripe/billing-portal`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body || {}),
  });
}

test('ignores a body-supplied customer id and uses the caller\'s own', async () => {
  const seen = installMocks({
    subscription: { stripeCustomerId: ATTACKER_CUSTOMER, isActive: true },
  });

  // The attack: name someone else's Stripe customer in the request body.
  const res = await post({ customer: VICTIM_CUSTOMER }, ATTACKER_USER);
  const data = await res.json();

  assert.equal(res.status, 200);
  assert.equal(seen.length, 1);
  assert.equal(
    seen[0],
    ATTACKER_CUSTOMER,
    'portal must be minted for the CALLER\'s customer id, never the body\'s',
  );
  assert.ok(
    !data.url.includes(VICTIM_CUSTOMER),
    'the victim\'s customer id must not appear anywhere in the response',
  );
});

test('unauthenticated caller is refused before Stripe is touched', async () => {
  const seen = installMocks({
    subscription: { stripeCustomerId: ATTACKER_CUSTOMER, isActive: true },
  });

  const res = await post({}, null);

  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'sign_in_required');
  assert.equal(seen.length, 0, 'no portal session may be created for an anonymous caller');
});

test('a caller with no subscription row gets 404, not a portal', async () => {
  const seen = installMocks({ subscription: null });

  const res = await post({}, ATTACKER_USER);

  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'no_subscription');
  assert.equal(seen.length, 0);
});

// A row can exist with a null customer id (a webhook that upserted status before
// Stripe returned a customer). Passing null through would ask Stripe for a portal
// on "no customer", whose error is opaque at 2am.
test('a subscription row with no customer id gets 404, not a null customer', async () => {
  const seen = installMocks({
    subscription: { stripeCustomerId: null, isActive: true },
  });

  const res = await post({}, ATTACKER_USER);

  assert.equal(res.status, 404);
  assert.equal(seen.length, 0);
});

// A cancelled-but-still-in-period subscriber must keep portal access: they may
// want to RESUME. Gating the portal on isActive would strand them.
test('a cancelled subscription still reaches the portal', async () => {
  const seen = installMocks({
    subscription: {
      stripeCustomerId: ATTACKER_CUSTOMER,
      isActive: false,
      status: 'canceled',
      cancelAtPeriodEnd: true,
    },
  });

  const res = await post({}, ATTACKER_USER);

  assert.equal(res.status, 200);
  assert.equal(seen[0], ATTACKER_CUSTOMER);
});
