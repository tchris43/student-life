// @covers M4 (seeded from risk_register.md — claim not yet confirmed by a human)
// CONTRACT TEST — the proportional-refund invariant on `credit_grants`
// =====================================================================
//
// WHY THIS FILE EXISTS
//   Migration 097 changed the meaning of a shared column. `refunded_at` used to
//   mean "some refund happened" and was the guard that made a repeat refund event
//   a no-op. It now means "FULLY refunded", and the cumulative bookkeeping moved
//   to `credits_revoked`. A future edit that reverts either half silently returns
//   the original defect: refunding $2 of $10 takes back all 5 credits.
//
//   The blast-radius pass (2026-09-01) found only ONE code consumer of
//   `refunded_at` — the function this migration rewrote — plus a prose consumer
//   in DEBUGGING.md, which was corrected in the same commit. That is a small
//   surface, which is exactly why it is worth pinning: nothing else will notice
//   if it drifts.
//
// TIER: LIVE-DB, opt-in, EXCLUDED FROM THE DEPLOY GATE.
//   Per CLAUDE.md's live-tier rule. The invariant under test is Postgres
//   arithmetic inside a SECURITY DEFINER function — there is no honest way to
//   assert it from JS without executing it, and mirroring the formula in JS would
//   create a second source of truth that can agree with itself while both are
//   wrong.
//
//   Run against a BRANCH or local Supabase, never production:
//     SUMMIT_LIVE_DB_TESTS=1 SUPABASE_URL=... SUPABASE_SERVICE_KEY=... \
//       node --test summit/v1/tests/unit/stripe-refund-contract.test.js
//
//   It creates and deletes its own auth user. It is skipped by default precisely
//   so a stray gate run can never write to a real payments table.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const LIVE = process.env.SUMMIT_LIVE_DB_TESTS === '1';

// The scenario table IS the contract. Each row is a plain-language statement of
// what a learner should end up holding after a sequence of refunds on a 5-credit,
// $10.00 purchase. Amounts are cents, and `amount_refunded` is CUMULATIVE — that
// is the property the whole design turns on.
const SCENARIOS = [
  {
    name: 'no refund at all leaves the grant untouched',
    events: [],
    expectRevokedTotal: 0,
    expectRefundedAtSet: false,
  },
  {
    name: '20% refunded takes back 1 of 5 credits, grant stays open',
    events: [{ amountRefunded: 200 }],
    expectRevokedTotal: 1,
    expectRefundedAtSet: false,
  },
  {
    name: 'a refund too small to cost a whole credit takes nothing (floor favors the learner)',
    events: [{ amountRefunded: 100 }], // 5 * 100/1000 = 0.5 → floor 0
    expectRevokedTotal: 0,
    expectRefundedAtSet: false,
  },
  {
    name: 'two partials are cumulative, not additive-from-zero',
    // 20% then 60% TOTAL. If the function wrongly treated amount_refunded as a
    // per-event delta it would revoke 1 then 3 = 4. Correct is 1 then 2 = 3.
    events: [{ amountRefunded: 200 }, { amountRefunded: 600 }],
    expectRevokedTotal: 3,
    expectRefundedAtSet: false,
  },
  {
    name: 'full refund revokes everything and stamps refunded_at',
    events: [{ amountRefunded: 1000 }],
    expectRevokedTotal: 5,
    expectRefundedAtSet: true,
  },
  {
    name: 'partial then full settles at exactly the grant, never more',
    events: [{ amountRefunded: 200 }, { amountRefunded: 1000 }],
    expectRevokedTotal: 5,
    expectRefundedAtSet: true,
  },
  {
    name: 'a replayed identical event is idempotent (same event_id → duplicate)',
    events: [{ amountRefunded: 400 }, { amountRefunded: 400, replayEventId: true }],
    expectRevokedTotal: 2,
    expectRefundedAtSet: false,
  },
];

test('contract: proportional refund invariants on credit_grants', { skip: !LIVE && 'set SUMMIT_LIVE_DB_TESTS=1 (live-DB tier, excluded from the deploy gate)' }, async (t) => {
  const db = require('../../db.js');
  assert.ok(db.isEnabled(), 'live contract test requires Supabase configured');

  for (const scenario of SCENARIOS) {
    await t.test(scenario.name, async () => {
      const fixture = await createGrantFixture(db, { credits: 5, amountTotal: 1000 });
      try {
        let i = 0;
        for (const evt of scenario.events) {
          i += 1;
          await db.atomicStripeRefund({
            paymentIntentId: fixture.paymentIntentId,
            eventId: evt.replayEventId
              ? `${fixture.prefix}_refund_${i - 1}`
              : `${fixture.prefix}_refund_${i}`,
            amountTotal: 1000,
            amountRefunded: evt.amountRefunded,
          });
        }

        const grant = await readGrant(db, fixture.paymentIntentId);

        // COUNTER-EXAMPLE: every one of these fails if a future edit restores
        // all-or-nothing revocation, drops the cumulative subtraction, or stamps
        // refunded_at on a partial (which would freeze the grant and make every
        // later refund event a silent no-op).
        assert.equal(
          grant.credits_revoked,
          scenario.expectRevokedTotal,
          'credits_revoked must equal floor(granted * cumulative_refunded / total), capped at granted',
        );
        assert.equal(
          grant.refunded_at !== null,
          scenario.expectRefundedAtSet,
          'refunded_at means FULLY refunded — never stamp it on a partial',
        );

        // The balance must mirror the revocation exactly. This is the assertion a
        // learner would actually feel.
        const profile = await db.getProfile(fixture.userId);
        assert.equal(
          profile.creditBalance,
          5 - scenario.expectRevokedTotal,
          'balance must track credits_revoked one-for-one',
        );
      } finally {
        await destroyGrantFixture(db, fixture);
      }
    });
  }
});

// --- fixture helpers -------------------------------------------------------
// Deliberately thin and local: this file must never reach for a shared factory
// that some other test could point at a real account.

async function createGrantFixture(db, { credits, amountTotal }) {
  const client = db.__testClient ? db.__testClient() : null;
  assert.ok(client, 'contract test needs a service-role client (db.__testClient)');
  const prefix = `ct_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const email = `${prefix}@contract-test.invalid`;

  const { data: created, error: authErr } = await client.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  assert.ok(!authErr, `fixture user creation failed: ${authErr && authErr.message}`);
  const userId = created.user.id;

  // handle_new_auth_user should have made the profile; assert rather than assume,
  // since a missing profile is itself one of the defects 097 addresses.
  const profile = await db.getProfile(userId);
  assert.ok(profile, 'fixture: profiles row missing — auth trigger did not fire');

  const paymentIntentId = `${prefix}_pi`;
  const grant = await db.atomicGrantCredits({
    userId,
    paymentIntentId,
    credits,
    eventId: `${prefix}_grant`,
  });
  assert.ok(grant.success, `fixture grant failed: ${grant.reason}`);

  return { userId, paymentIntentId, prefix, amountTotal, client };
}

async function readGrant(db, paymentIntentId) {
  const client = db.__testClient();
  const { data, error } = await client
    .from('credit_grants')
    .select('credits_granted, credits_revoked, refunded_at')
    .eq('payment_intent_id', paymentIntentId)
    .single();
  assert.ok(!error, `readGrant failed: ${error && error.message}`);
  return data;
}

async function destroyGrantFixture(db, fixture) {
  const { client, userId } = fixture;
  // credit_grants.user_id is ON DELETE CASCADE to auth.users, so removing the
  // fixture user takes the grant and profile with it. processed_stripe_events has
  // no user FK, so its rows are cleared explicitly.
  await client.from('processed_stripe_events').delete().like('event_id', `${fixture.prefix}%`);
  await client.from('credit_refunds_owed').delete().eq('user_id', userId);
  await client.auth.admin.deleteUser(userId);
}
