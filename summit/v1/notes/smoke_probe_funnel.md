# Probe funnel smoke — demo dry-run

**Purpose:** systematic full-chain dry-run of the student Probe funnel (the demo path). Run this against the Render deploy as a fresh 0-credit user. Proves the demo end-to-end, including the Stripe "Keep closing" climax (item 2 of the demo punch list).

**Created 2026-06-05.** Source: `demo_sprint_4day.md` punch list items 2 + 3.

---

## Preconditions

- [ ] Render env set: `STRIPE_SECRET_KEY` (test mode), `STRIPE_PRICE_5CREDITS`, `STRIPE_WEBHOOK_SECRET`
- [ ] Migration 021 applied (new signups → 0 credits → Probe routing). ✅ per Day-1 note 2026-06-04.
- [ ] A **fresh 0-credit, non-bypass** account, e.g. `tchris.byu+probeN@gmail.com`.
      (Main/bypass accounts skip Probe and route to the dashboard.)

---

## The chain

| # | Action | Expected | Phase | Event fires |
|---|--------|----------|-------|-------------|
| 0 | Sign in (0-credit account) | Routed to **chat/Probe**, not dashboard | — | — |
| 1 | Type a concept topic → answer A1 intake | A1 closes, then **auto-advances** to the scan with no dead beat | `probe_intake`→`probe_triage` | — |
| 2 | Scan runs | Scan messages; **"Show my map"** button appears | `probe_triage` | — |
| 3 | Click "Show my map" | Gap map renders, **NO score block**; "Close my first gap" CTA + "No, not now" | report | `viewed_report` |
| 4 | Click "Close my first gap" | Taste session starts (A3 drills ONE gap); **no credit charged** | `taste_loop` | `click_close_first_gap` |
| 5 | Work the gap till A3 closes it | Offer renders: gap list, first struck through, two buttons | `taste_complete` | `view_offer` |
| 6 | **Click "Keep closing gaps with Summit"** | Redirect to **Stripe Checkout** (test mode) — **the climax, must NOT 503** | — | `click_start` → `/api/stripe/create-checkout` |
| 7 | *(optional)* pay with `4242 4242 4242 4242` | Redirect to success.html; credits land via webhook | — | webhook → `atomicGrantCredits` |

---

## Where it breaks — and what it means

- **Step 0 routes to dashboard** → account isn't 0-credit/non-bypass (check its state).
- **Step 1 dead beat after closing line** → `probeTriageKickoff` flag not firing (`public/index.html:1287`).
- **Step 3 shows a score** → `renderProbeReport` not hiding the score block.
- **Step 6 → `503 payment_not_configured`** → item-2 failure. Grep Render logs for
  `stripeClient=<bool> priceId=<bool>` (`server.js:4889`) — the `false` boolean is the missing var.
- **Step 7 credits don't land** → `STRIPE_WEBHOOK_SECRET` missing, or the Stripe dashboard
  webhook isn't pointed at `/api/stripe/webhook`.

---

## Cheap extras while you're in there (not demo-blocking)

- **Decline paths:** second mini-run — "No, not now" at step 3 (`decline` / `stage:free_taste`)
  and the offer-decline at step 5 (`decline` / `stage:paid_offer`). Confirms today's funnel
  instrumentation logs both distinctly.
- **Resume render** (today's fix `3f1b3ed`): mid-funnel, reload the page → should re-render the
  map + correct CTA, **not** "no messages yet." Demo never resumes, but it's exactly what you
  fixed today — one check is cheap insurance.

---

## Known caveat (not a smoke failure)

A1's intake-closing line still promises a Full-Summit synthesis Probe doesn't do
(`scott_prompt_audit_queue.md` 2026-06-05). Scott owns the prompt rewrite. If the demo runs
before his rewrite lands, the over-promise is audible at step 1→2. Timing call, not a bug.
