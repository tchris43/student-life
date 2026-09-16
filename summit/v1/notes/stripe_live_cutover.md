# Stripe test → live cutover checklist

**Why this file exists:** Stripe test mode and live mode are entirely separate
object spaces. Nothing crosses over automatically — not keys, not prices, not
webhook endpoints, not the customer portal configuration. A half-swap is the
dangerous state: checkout succeeds, the customer's card is really charged, and
the webhook never fires, so they pay and get nothing. Work top to bottom and do
not skip step 6.

Three env vars on Render carry Stripe config. All three are mode-specific:

| Env var | Read at | Live value source |
|---|---|---|
| `STRIPE_SECRET_KEY` | `server.js:7573` | Developers → API keys → `sk_live_*` |
| `STRIPE_PRICE_SUBSCRIPTION` | `server.js:11854` | The live price object (step 2) |
| `STRIPE_WEBHOOK_SECRET` | `server.js:12068` | The live webhook endpoint (step 3) |

---

## 1. Confirm the account is actually activated

Stripe Dashboard, top-left toggle no longer says "Test mode" and there is no
orange "Activate your account" banner. If activation is still under review,
stop here — live keys exist but charges will fail.

## 2. Create the product and price BY HAND in live mode

Do **not** use the "Copy to live mode" button on the test product.

The copy inherits the test price's **tax behavior**, and Stripe locks that field
permanently at price creation. Inheriting the wrong value can only be fixed by
creating a second price and migrating every existing subscriber, which changes
what they are charged.

- Product name: `Summit`
- Price: `$7.99 USD`, recurring, **monthly**
- Tax behavior: **Exclusive** — $7.99 is revenue, any future tax adds on top.
  Set this even though Stripe Tax is off. See step 8.
- Copy the resulting id. It starts `price_`. **`prod_` is the product, not the
  price, and setting it here yields a 503 `payment_not_configured`.**

## 3. Create the live webhook endpoint

The test endpoint does not exist in live mode. Create it again:

- Developers → Webhooks → Add endpoint
- URL: `https://<production-host>/api/stripe/webhook`
- Subscribe to EXACTLY the five events the handler implements. Anything else
  falls through to `default` and is dead weight; anything missing is a silent
  hole:
  - `checkout.session.completed` (`server.js:12093`)
  - `customer.subscription.created` / `.updated` / `.deleted` (`server.js:12215`)
  - `charge.refunded` (`server.js:12261`)

  **`invoice.payment_failed` is deliberately NOT in this list** — the handler
  has no case for it. Failed payments reach Summit as a
  `customer.subscription.updated` carrying `status: past_due`.
- Reveal the signing secret (`whsec_*`) and keep it for step 5.

**This is the step that gets missed.** Without it the payment still succeeds and
the account never unlocks.

## 4. Activate the customer portal in live mode

Settings → Billing → Customer portal → Activate.

`server.js:11967` creates a portal session with no explicit `configuration`, so
it falls back to the live-mode default configuration — which does not exist
until the portal is activated. Skip this and every "manage subscription" click
returns a 500 for a paying customer.

While there, confirm cancellation is enabled and set to **at period end**, which
is what the billing code assumes (see commit `cd6a660` — a cancellation is
stored as a timestamp, not a boolean).

## 5. Swap all three Render env vars in ONE edit, then redeploy

Render Dashboard → Service → Environment. Change all three together:

- `STRIPE_SECRET_KEY` → `sk_live_*`
- `STRIPE_PRICE_SUBSCRIPTION` → the `price_*` from step 2
- `STRIPE_WEBHOOK_SECRET` → the `whsec_*` from step 3

**Never swap a subset.** A live key with a test price id fails checkout; a live
key with a test webhook secret means every webhook returns 400
`invalid_signature` and no account ever unlocks. Redeploy after saving.

## 6. Prove it end to end with a real card — NOT optional

Test cards (`4242…`) are declined in live mode. This costs $7.99 and is the only
evidence the chain works.

1. Subscribe as a real user through the paywall.
2. Confirm the account actually unlocks — that is the webhook firing, nothing
   else proves it.
3. Developers → Webhooks → the live endpoint → confirm the delivery shows 200,
   not 400.
4. Open the customer portal link and confirm it loads rather than 500ing.
5. Cancel from the portal, confirm access persists to period end.
6. Refund yourself from the Dashboard.

If any step fails, grep `DEBUGGING.md` § Stripe — the common failures
(`invalid_signature`, `payment_not_configured`, test-card-in-live-mode) are
already mapped there.

## 7. Watch the first real customer

The first non-Taylor subscription is the real test. Confirm the webhook
delivered and the row landed before assuming the funnel is healthy.

## 4b. Set the failed-payment retry rule — this one is a real decision

Settings -> Billing -> Subscriptions and emails -> "Manage failed payments".

Summit's access gate reads `past_due` as GRACE: the learner keeps access while
Stripe retries their card (`db.js:1565`, Taylor's ruling 2026-09-09). What
happens when the retries are EXHAUSTED is a Stripe dashboard setting, not code,
and the three options land very differently:

- **Cancel the subscription** -> status `canceled`, access ends. Correct.
- **Mark as unpaid** -> status `unpaid`, access ends. Also fine; `unpaid` is
  excluded from the grace set on purpose (`db.js:1570`).
- **Leave as past due** -> status stays `past_due` FOREVER, and because
  `past_due` means grace, the learner keeps full access permanently without
  paying. **Never select this.**

Recommended: **Cancel the subscription** after the retry window.

Also enable the customer emails on that page (failed payment, card expiring) —
the grace window only helps if the learner is told to fix their card.

## 5b. Turn on payment receipts

Settings -> Emails -> enable "Successful payments". Stripe sends the receipt;
Summit sends nothing. Without it a student sees an unexplained $7.99 line on
their statement, which is the classic chargeback trigger.

## 8. Stripe Tax — deliberately OFF

Not enabled, on purpose. Stripe Tax only collects where you are registered;
with no registrations it adds a 0.5% per-transaction fee and collects nothing.
Collecting tax in a state you hold no permit in is worse than not collecting.

Nexus is far off: most states are $100k or 200 transactions/year, which is
~1,000 subscribers in one state at $7.99/mo. Utah's position is that
remotely-accessed software is not a taxable sale — **confirm with the Utah
State Tax Commission before relying on it.**

When it is time, `automatic_tax: { enabled: true }` is already written and
commented at `server.js:11910`. That is the only code change required.

## 9. Open, and not a Stripe question

Payments route to Scott's bank and the LLC is unsigned. Whoever's EIN is on the
Stripe account receives the 1099-K and owes income tax on the revenue. Settle
before meaningful volume, not after.
