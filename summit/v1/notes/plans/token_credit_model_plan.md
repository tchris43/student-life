# PLAN — Token / Pay-Per-Usage Credit Model

**Layer:** PLAN (the HOW). Records the load-bearing decisions Taylor ruled on; the mechanism follows from them.
**Spec:** `summit/v1/notes/specs/token_credit_model_spec.md` (LOCKED 2026-06-08, AMENDED 2026-08-04).
**Status:** Decisions settled 2026-08-04. Not yet built.
**Prerequisite for:** taking real money. Stripe integration is already built and TEST-key verified; this lands before the live Price objects are created.

---

## 1. Why this exists now

Taylor set pricing on 2026-08-04: learners pay **$3 per $1 of measured model spend**, in packs of **$5 / $10 / $15 / $20**. The current shipped model is per-session credits (1 credit = 1 session), which the spec has called a speed shortcut since June.

Sequencing decision: build this **before** Stripe goes live. There are no paying users today, so retiring legacy credits (spec clause 15) is free right now and becomes refunds-and-support-mail later.

---

## 2. Decisions ruled (Taylor, 2026-08-04)

| # | Decision | Ruling | Why |
|---|---|---|---|
| 1 | Credits meter tokens or dollars? | **Measured dollars** | Opus/Sonnet/Haiku differ ~5× in cost. A fixed token-per-credit ratio silently breaks the 3× margin the moment per-agent model selection changes. |
| 2 | Cached tokens billed at full or discounted rate? | **Discounted — actual cost** | Keeps the markup honest at exactly 3× regardless of cache hit rate. Charging full input price on a cache read would be ~10× margin on that slice. |
| 3 | Where do model rates live? | **Database table** | A JSON file changes only by deploy, and a missing file makes `calcCost` return zero — every session bills as free, silently. |
| 4 | Charge before or after the turn? | **Hold up front, refund the remainder** | Check-then-charge lets two browser tabs both pass the balance check and both spend. The hold makes that impossible. Needs a timer to clear holds orphaned by a crash. |
| 5 | Scoped-completion guarantee (old clause 10a)? | **Removed** | Replaced by a plain credit purchase. Offer copy is *"buy credits to keep going."* Removed unbounded free-overflow cost and the per-gap tracking it needed. |
| 6 | How are four pack sizes wired? | **Same config table as the rates** | Adding or repricing a pack becomes a row, not a code change plus a Render env edit plus a redeploy. |

---

## 3. Three findings from the existing code that shape the build

**(a) `calcCost()` already exists and is reusable.** `token-usage.js:263` is a pure function turning a usage row into USD. The billing path should call the same function, not reimplement the arithmetic — one formula, one place to be wrong.

**(b) Cost is currently computed at READ time, and that must not carry over to billing.** `token-usage.js:10-13` deliberately prices historical rows at today's rates so aggregates can be re-run after a price correction. Correct for reporting; wrong for money — a price change would retroactively alter what past sessions cost. **Billing snapshots the rate onto each charge at charge time.** Reporting keeps its current read-time behavior unchanged.

**(c) `token_usage` cannot be the billing ledger.** It is fire-and-forget telemetry — a failed insert reaches only a log line (`db.js:649-656`) — and it has no `user_id` column. Money needs a ledger whose write is transactional and fails loudly. `token_usage` keeps its telemetry job untouched.

---

## 4. New schema

Next free migration number is **069** (068 is `token_usage_effort`). Re-check before writing — this number moves whenever another migration lands first.

**069 — billing config.** Two tables, both editable without a deploy:

- `model_prices` — one row per model: input, output, cache-creation, and cache-read rate per million tokens, plus `effective_from`. Seeded from the current `model-prices.json`. Superseding a price inserts a new row rather than updating, so a charge can always name the exact row it was priced against.
- `credit_packs` — one row per pack: Stripe price ID, dollar amount, credits granted, display order, active flag.

**070 — the money tables.**

- `credit_holds` — the pre-send reservation: user, session, amount held, created-at, and a state (`held` / `settled` / `expired`). The timer sweeps rows still `held` past their TTL.
- `credit_charges` — the settled ledger: user, session, actual amount charged, the `model_prices` row it was priced against, and the originating hold. This is the audit trail; a charge is never edited after the fact.

`profiles.credit_balance` changes meaning from whole per-session credits to a dollars-denominated balance. **Store it as an integer number of micro-dollars, not a float** — floating-point money accumulates rounding error across thousands of small charges, and this balance is decremented on every turn.

---

## 5. The metering path

Per turn:

1. **Estimate the ceiling.** Count input tokens, add worst-case output (`max_tokens`), price both against the current `model_prices` row.
2. **Place the hold.** Atomic: check the balance covers the ceiling and deduct it in one operation, or fail. If it fails, the session pauses and prompts a top-up (spec clause 6) — no send, no partial charge.
3. **Run the call.**
4. **Settle.** Compute actual cost from the real usage numbers via `calcCost()`, write a `credit_charges` row naming the price row used, and return the difference to the balance.
5. **On failure mid-stream**, settle at what was actually consumed (spec clause 9), not the ceiling.

The sweeper releases holds whose TTL has passed and that never settled. It must be idempotent — a hold released twice cannot refund twice.

Free Probe places no hold and writes no charge (spec clause 3). Bypass users are unmetered (clause 14) and skip the whole path.

---

## 6. Balance display

The learner sees credits, never dollars and never the ratio (spec clauses 2 and 4). The conversion happens at the display boundary only. A held-but-not-settled amount should read as spent — showing money that a running turn has already reserved would let the balance appear to go up when a turn finishes, which reads as a bug.

---

## 7. Cutover

Spec clause 15: legacy per-session credits are **retired**, not converted. At cutover, existing balances go to zero and affected users are comped with bypass where warranted. There is no credit-to-dollar conversion to design, and deliberately so — inventing an exchange rate creates a fairness argument with no right answer.

This is cheap today because nobody has paid. It stops being cheap the moment someone has.

---

## 8. Out of scope

- **Stripe dashboard work** — account verification, live Price objects, webhook endpoint, Render env vars. Tracked in the gameplan, not here.
- **Refund semantics** — unspent credits vs full-dollar refund inside a window. Spec §5 defers this; the existing refund policy page needs to agree with whatever is chosen.
- **`seeded_session_spec.md` clauses 16–18.** That spec says this model satisfies its credit clauses. Removing the scoped-completion guarantee may have invalidated part of that. **Check before building** — flagged, not resolved.

---

## 9. Test seams — decided now, not retrofitted

Per the testability rule, this is code where a silent regression over-charges a real person, so the seams get designed before the code:

- `calcCost()` is already pure and directly testable. Keep it that way.
- The hold/settle pair needs to be callable in-process without a live Anthropic call — the price ceiling and the settle path should take usage numbers as arguments rather than reaching for them.
- The sweeper needs an injectable clock. Testing TTL expiry by waiting is not a test.
- Concurrency is the whole reason for the hold, so the double-spend case needs a real test that fires two holds against one balance — a test that only exercises the happy path proves nothing about the thing this design exists to prevent.

**Contract test required:** `profiles.credit_balance` changes meaning, and 14 files touch credit state. Its invariant — never negative, never silently reinterpreted between units — needs a test pinned at the point of change, per the shared-surface rule.

---

## 10. The honest floor

This plan does not cover: whether 3× is actually the right multiple (needs real usage data, and the free Probe's cost per visitor is still unmeasured), or what the offer screen should say beyond *"buy credits to keep going."*

The margin number is a business call that should be revisited once real sessions have been metered — the first weeks of live data are the only thing that will say whether the packs are sized right.
