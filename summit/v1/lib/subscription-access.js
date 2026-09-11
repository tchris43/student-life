// Subscription access + soft spend cap ($7.99/mo full access, migration 099).
//
// ONE JOB: decide whether a user may START a session, and say why not.
//
// Taylor's rulings (2026-09-01):
//   - $7.99/month subscription replaces the 5-credit pack as the paid path.
//   - A soft spend cap (default $10 of model cost per billing period). On
//     reaching it the learner finishes the session they are in, then sees
//     "you've hit this month's limit, resets <date>".
//   - Credit packs stop being SOLD. Existing credits keep working as an
//     internal grant/promo currency and still open a session.
//
// WHY THE CAP IS CHECKED AT SESSION START ONLY:
// "Soft block" means never cutting someone off mid-session. The paywall gate
// already runs on the FIRST TURN only (server.js, `isFirstTurn && db.isEnabled()`),
// so checking here inherits that property for free — a session that has begun is
// never re-gated, and the cap takes effect at the next session start. Moving this
// check onto every turn would silently convert the soft block into a hard one.
//
// WHY THIS IS A MODULE, not inline in the gate: the same decision is needed by
// the gate, by the frontend's status endpoint (to render the banner and the
// reset date), and by tests. Three copies of a money rule is how they drift.

'use strict';

// Default cap on model spend per billing period, in USD. Overridable per user
// via subscriptions.spend_cap_usd (so a heavy Rollins pilot user can be raised
// without a deploy), and globally via the env var.
//
// AUDIT: $10 against $7.99 revenue is a DELIBERATE ~$2 subsidy at the ceiling —
// Taylor ruled it as generous-but-bounded. It is not break-even. At the measured
// ~$1.04 median cost of a project session that is roughly 9-10 sessions a month.
// If real usage clusters at the cap this number is the first thing to revisit.
const DEFAULT_SPEND_CAP_USD = 10;

function configuredCapUsd() {
  const raw = process.env.SUBSCRIPTION_SPEND_CAP_USD;
  if (raw == null || String(raw).trim() === '') return DEFAULT_SPEND_CAP_USD;
  const n = Number(raw);
  // A malformed or nonsensical env var falls back to the default rather than
  // becoming 0 — a 0 cap would lock out every paying subscriber at once.
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_SPEND_CAP_USD;
}

// The cap that applies to THIS user: their per-user override if set, else the
// configured default.
function capForSubscription(subscription) {
  if (subscription && typeof subscription.spendCapUsd === 'number'
      && Number.isFinite(subscription.spendCapUsd) && subscription.spendCapUsd > 0) {
    return subscription.spendCapUsd;
  }
  return configuredCapUsd();
}

/**
 * Decide whether `userId` may start a session.
 *
 * Order is deliberate and load-bearing:
 *   1. bypass      — internal accounts, never gated, never metered.
 *   2. subscription — the paid path; subject to the spend cap.
 *   3. credits      — legacy balances, still honoured, NOT subject to the cap
 *                     (they were bought under the old per-session model, so
 *                     metering them would retroactively change what was sold).
 *   4. nothing      — 402.
 *
 * Subscription is checked BEFORE credits so a subscriber who also holds legacy
 * credits does not silently burn them while paying monthly.
 *
 * @returns {Promise<{allowed: boolean, mode: string, reason: string|null,
 *                    subscription: object|null, spendUsd: number|null,
 *                    capUsd: number|null, resetAt: string|null}>}
 */
async function resolveAccess({ userId, profile, db }) {
  const base = {
    allowed: false, mode: 'none', reason: null,
    subscription: null, spendUsd: null, capUsd: null, resetAt: null,
  };

  // 1. Bypass — internal/comped accounts. Checked first so nothing below can
  //    lock out an operator account during an incident.
  if (profile && profile.isBypass) {
    return { ...base, allowed: true, mode: 'bypass' };
  }

  // 2. Subscription.
  let subscription = null;
  try {
    subscription = await db.getSubscription(userId);
  } catch (err) {
    // getSubscription is already no-throw, but a future change to it must not
    // be able to take down session start.
    console.error(`[access] getSubscription threw user=${userId}:`, err.message);
    subscription = null;
  }

  // Taylor ruled 2026-09-09: a `past_due` subscriber keeps access while Stripe
  // retries the charge. The cap still applies to them — grace is about the
  // BILLING state, not a free pass on spend — so they flow through the same
  // branch rather than a parallel one that would drift from it.
  if (subscription && (subscription.isActive || subscription.inGracePeriod)) {
    const capUsd = capForSubscription(subscription);
    const spendUsd = await db.getPeriodSpendUsd(userId, subscription.currentPeriodStart);

    // AUDIT: FAIL OPEN on an unreadable spend. getPeriodSpendUsd returns null
    // (not 0) when the read fails, and a paying subscriber blocked by a
    // transient DB blip is a worse outcome than one session of unmetered use.
    // The alternative — treating unknown as over-cap — turns a database hiccup
    // into "we took your money and locked you out", which is the failure that
    // ends up in grant feedback.
    if (spendUsd == null) {
      console.warn(`[access] spend unknown for user=${userId} — serving turn (fail-open)`);
      return {
        ...base, allowed: true, mode: 'subscription', subscription,
        capUsd, resetAt: subscription.currentPeriodEnd,
      };
    }

    if (spendUsd >= capUsd) {
      return {
        ...base,
        allowed: false, mode: 'subscription', reason: 'spend_cap_reached',
        subscription, spendUsd, capUsd, resetAt: subscription.currentPeriodEnd,
      };
    }
    return {
      ...base, allowed: true, mode: 'subscription', subscription,
      spendUsd, capUsd, resetAt: subscription.currentPeriodEnd,
    };
  }

  // 3. Legacy credits. Deliberately NOT metered — see the order note above.
  if (profile && profile.creditBalance > 0) {
    return { ...base, allowed: true, mode: 'credits' };
  }

  // 4. Nothing. `subscription` is passed back even when inactive so the caller
  //    can tell "never subscribed" from "past_due" and word the 402 accordingly.
  return {
    ...base,
    allowed: false, mode: 'none',
    reason: subscription ? 'subscription_inactive' : 'no_access',
    subscription,
  };
}

module.exports = {
  resolveAccess,
  capForSubscription,
  configuredCapUsd,
  DEFAULT_SPEND_CAP_USD,
};
