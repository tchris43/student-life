# Billing charge path — findings

**Date:** 2026-09-01
**Worktree:** `billing-charge-leak`
**Scope:** diagnose why a paid session ran and charged nothing. Fix the leak in the
credit model that exists today. NOT a pricing redesign.

---

## Bottom line

The hypothesis in the worktree brief was **wrong**, and the real behavior is a
deliberate free path that nobody gated.

The brief guessed that the project-track decrement missed because it is guarded on
`projectTrack && phase === 'intake'` (`server.js:3237`). That guard is fine. The
evidence session never reached it.

A `phase='design'` session is dispatched to the Curriculum Designer at
`server.js:2978` and **returns there**. The Phase 2B paywall gate — the only place a
credit-less user is turned away with a 402 — does not begin until `server.js:3021`.
So the designer runs *before* anyone checks whether the learner can pay.

Design being free is a deliberate ruling
(`lib/curriculum-designer.js:949` — "No credit gate — design precedes teaching and
consumes no credit"). Design being **ungated** is a separate fact, and it is the
defect.

**Taylor ruled 2026-09-01: leave it, accept the spend as acquisition cost.** Pinned,
not fixed, by `tests/unit/design-credit-leak.test.js`.

---

## What it costs

Measured from prod `token_usage`, 41 completed designs, non-test rows, at
Sonnet list pricing (in $3 / out $15 / cache-write $3.75 / cache-read $0.30 per M):

| | |
|---|---|
| Avg cost per completed design | **$0.2005** |
| Max observed | **$0.6410** |
| Total spent on completed designs | $8.22 |
| Value of one credit | $0.32 |

A single completed design can cost **2× a credit**, and a learner can repeat it
without limit — a new project mints a new design session.

**Exposure is currently small and that is why the ruling is reasonable:** of 67
chargeable design sessions, **66 were bypass accounts** (Taylor/Scott) and exactly
**one** was a real paying user. Revisit if non-bypass signups grow.

---

## The same family — other free-and-ungated paths

The brief asked for others in this class. Two, both deliberate, both ungated the same way:

- **Probe-first** (`server.js:2856`) — "FREE — the probe precedes teaching and consumes
  no credit, mirroring the Curriculum Designer." Same dispatch region, same
  above-the-gate position.
- **Freemium probe** (`server.js:2983`) — "FREE because `handleProbeChat` never decrements."
  This one is explicitly *for* zero-credit users, so ungated is intended.

Both sit above the paywall gate for the same structural reason: the gate is
positional, not a function anyone calls.

---

## Two measurement defects found on the way

These matter more than they look, because both make billing *look* fine or *look*
broken regardless of whether it is.

### 1. `total_paid_sessions` is never written

`profiles.total_paid_sessions` is **read but never incremented** — by any code path
or by the `atomic_decrement_credit` RPC, which touches `credit_balance` only. Its
only writes are `DEFAULT 0` at profile insert (migrations 001/021/041).

It is permanently `0` for every user. The worktree brief cited
`total_paid_sessions still 0` as evidence of the leak; **it would read 0 even if
billing worked perfectly.** Any cost/margin analysis keyed on this column is
measuring nothing.

### 2. There is no ledger of credit consumption

`atomic_decrement_credit` mutates `credit_balance` and writes **no audit row**.
`credit_grants` records Stripe purchases only — the interest-signup grant
(migration 007) and redeem codes (migration 006) both add credits without a row.

Consequence: **Summit cannot answer "was this session charged?" after the fact.**
Reconciling `granted − balance` is blind to untracked grants, so a served session
with a zero balance is indistinguishable from a served session that was never
charged. I could not settle one real case (`f1508944…`, a closed non-bypass project
session) either way for exactly this reason.

Refunds *do* have a ledger (`credit_refunds_owed`). Charges do not. That asymmetry
is the thing to fix first if billing correctness ever needs to be provable.

---

## Where per-usage metering would hook in

**Notes only — not a build, and not an argument for building it.** Recorded because
tracing the charge path is when this is cheap to learn.

**The good news:** the cost data already exists. `token_usage` carries
`session_id, endpoint, model, input_tokens, output_tokens, cache_creation_input_tokens,
cache_read_input_tokens, latency_ms, effort, is_test, is_internal`, and it is written
centrally by the `callModelWithTool` wrapper (migration 066 moved recording *into* the
wrapper specifically to stop double-counting). **That wrapper is the natural meter.**
One choke point already sees every billable call.

What is missing is everything on the *account* side:

1. **A consumption ledger.** The single hard prerequisite. Today's decrement is a
   bare `UPDATE ... SET credit_balance = credit_balance - 1`. Per-usage needs an
   append-only row per charge (user, session, amount, reason, timestamp) — which is
   also what fixes defect #2 above, independent of any pricing change.

2. **A denomination decision.** `credit_balance` is `int` and every call site
   assumes "1 session = 1 credit". Per-usage needs fractional or micro-unit money,
   which is a schema change plus every reader.

3. **Cost→price conversion.** `token_usage` has raw token counts but **no `cost_usd`
   column** — pricing lives in code. A meter needs the price table to be data, and
   needs to survive model swaps (per-agent model strategy is still open).

4. **The three existing decrement call sites** (`server.js:3237`, `:4659`, `:4830`)
   are all "commit the whole session at a boundary." Per-usage inverts that: charge
   accrues continuously and the *balance check* moves to the top of each turn.

5. **The free paths become the hard question, not the easy one.** Design and probe
   are free because a session is the billable unit. Under per-usage they generate
   real metered cost with no session to attach it to. **This is the decision the
   $0.20-avg design conversation is really about**, and it is Taylor's.

**Readers of `credit_balance` that a denomination change would touch:** the paywall
gate (`server.js:3021`), the routing profile (`server.js:3005`), the three decrement
sites, `getProfile` (`db.js:1083`), and the frontend 402 path.

---

## Passes run

Intent-check: N/A — no production code changed. Blast-radius: N/A — no shared
surface moved (`atomicDecrementCredit` untouched). Contract test: the
characterization suite pins design as free-and-ungated with a counter-example proven
by running the inverted assertion red before inverting it back.
