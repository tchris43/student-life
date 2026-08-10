# Spec — Token / Pay-Per-Usage Credit Model

**Layer:** SPEC (the WHAT + WHY + edge behavior). Technology-free. Doubles as the mechanical-verification contract — every clause is checkable as pass/fail.
**Status:** ✅ LOCKED 2026-06-08 (Taylor sign-off — 10a scoped-completion-guarantee added). **AMENDED 2026-08-04** (Taylor sign-off — clauses 1/2/4 re-based from tokens to measured dollars; clause 2a added for cached-token discount; pricing + divergence recorded in §6). PLAN layer is **post-demo** — the seeded-session feature ships on the *current* per-session credit model for the demo; this token migration follows.
**Created:** 2026-06-08. Origin: Taylor (move off per-session credits to per-usage) + Scott 2026-05-19 (per-usage, visible meter, stop-and-prompt).
**Prerequisite for:** `seeded_session_spec.md` credit-clauses 16–18 (build the seeded session natively on this model).
**Sequencing caution:** this touches the live paywall/funnel the demo uses → land it **after** the current demo, not this week.

---

## 1. WHY

Users should pay for what they actually consume, not for lumpy fixed sessions:

- **Fairer** — a 5-minute session costs less than a 40-minute one.
- **Transparent** — a visible balance, like Claude/ChatGPT, so a mid-session prompt to pay never feels like bait-and-switch.
- **Norm-aligned + Scott-aligned** — matches the AI-product norm and Scott's 2026-05-19 decision (per-usage, visible meter, stop-and-prompt on exhaustion). The per-session "1 credit = 1 session" model was a speed shortcut that drifted from this.

## 2. WHAT (happy path)

A learner holds a **credit balance**. Paid interactions consume credits based on the **tokens the models actually use**; a **visible meter** shows what's left. Before a turn the balance can't cover, the session **pauses and prompts a top-up** — no silent cutoff, no free finish. Buying adds credits, framed by the value it unlocks ("$X to close these gaps"). **Free Probe consumes nothing.**

## 3. Behavioral clauses (verification-ready)

**Unit & metering**
1. A paid session consumes from the learner's balance based on the **actual cost of the model calls** made during that session — the real dollar spend across all agent calls, computed from each call's token counts at that model's current rates.
2. The internal unit is **dollars of measured model spend**; the learner's balance is shown as **credits**, where 1 credit = a fixed, **margin-protecting** dollar amount of spend. The dollar-per-credit ratio is **configurable** and **never displayed** to the learner.
2a. Cached tokens are metered at their **actual discounted cost**, not at full input price. A session that benefits from prompt caching costs the learner correspondingly less. The markup applies to real cost, so the stated multiple holds regardless of cache hit rate.
3. **Free Probe consumes nothing** — no balance is required or decremented to run a Probe.
4. The learner *may* be shown a **relatable estimate** (e.g., "5 credits ≈ roughly 3 sessions") for intuition — but **never** the raw dollar-per-credit ratio.

**Balance display & exhaustion**
5. The learner sees a **visible credit balance** that updates as they consume.
6. Before a turn the balance cannot cover — checked against input tokens + worst-case `max_tokens` output, *before* sending — the session **pauses and prompts a top-up**. No silent cutoff, no free continuation.
7. On top-up mid-session, the **same session resumes** where it paused (not a restart).
8. Balance **never goes below zero** (the pre-send gate prevents it); the decrement is **atomic** under concurrent sessions/tabs (no double-spend).
9. A turn that fails mid-stream consumes only the tokens **actually used**, not the worst-case estimate.

**Purchasing**
10. The conversion offer is a **plain credit purchase**: it grants a pack of credits and makes **no commitment** about what those credits will accomplish. Offer copy is *"buy credits to keep going."* The gap map may still be shown as context for why the learner wants to continue, but it is **not a promise**.
11. Purchased credits **persist** across sessions and projects — a balance, not a project-scoped allowance.
12. Price ($X) and pack size (N) are **configurable**; validation-phase starts **low** (a commitment signal, not margin-optimized).

**Access tiers**
13. A learner with **zero balance and no bypass** is **free tier → Probe only** (matches `seeded_session_spec.md` clause 5b).
14. A **bypass** learner is **unmetered** — never gated or charged. (Usage may still be measured for analytics.)
15. **No migration of legacy per-session credits.** At cutover, legacy credit counts are **retired**; existing users are granted either **bypass** or **nothing** (start at zero). No credit-to-token conversion to design.

## 4. Error & edge handling

| ID | Situation | Required behavior |
|----|-----------|-------------------|
| T1 | **Zero balance at paid-session start** | Can't start the paid session; prompt to buy. Free Probe stays available. |
| T2 | **Top-up mid-session** | Resume the **same** session where it paused (clause 7). |
| T3 | **Turn fails mid-stream** | Charge only the tokens actually used (clause 9). |
| T4 | **Concurrent consumption** (two tabs) | Atomic decrement — no double-spend, never negative (clause 8). |
| T5 | **Balance runs out mid-session** | Session pauses and prompts a top-up (clause 6). No free continuation, no scoped exception. |
| T6 | **Cutover while a user holds a legacy balance** | Legacy balance retired per clause 15 (comp via bypass if warranted). Migration-execution timing is a PLAN-level detail. |

## 5. Out of scope / dependencies

- **Exact pricing numbers** (dollar-per-credit ratio, pack sizes) — configurable. Set 2026-08-04 (see §6); revisit post-validation.
- **Refund semantics** (refund unspent credits vs full-$ within a window) — adapt the existing refund policy; tracked separately.
- **The seeded-session feature** — its own spec; this model **satisfies** its credit-clauses 16–18.
- **The live demo's funnel** — unchanged this week; this model lands after the demo.

## 6. Open / notes

- **Divergence from the obvious default (Taylor 2026-08-04).** The original spec metered *tokens*; this was changed to meter *dollars*. The obvious-but-wrong version is a fixed token-per-credit ratio — it looks equivalent and silently breaks the margin whenever per-agent model selection changes (Opus/Sonnet/Haiku differ ~5× in cost). Any future change that reintroduces a fixed token ratio is a regression of this decision.
- **Pricing set 2026-08-04 (Taylor):** learners pay **$3 per $1 of measured model spend** (3× markup). Packs at **$5 / $10 / $15 / $20**. Note Stripe's 2.9% + $0.30 makes the $5 pack an effective ~2.7×, and the free Probe (Opus, unmetered per clause 3) is a cost center the markup absorbs — blended margin sits below 3× until Probe cost per visitor is measured.

- **Scoped-completion guarantee REMOVED (Taylor 2026-08-04).** Clause 10a originally promised that gaps shown at purchase time would finish free if credits ran out (the "honesty boundary" ruling of 2026-06-08). Dropped in favor of a plain credit purchase — it removed unbounded free-overflow cost and the per-gap tracking machinery it would have needed. The honesty problem 10a was solving (a mid-session paywall feeling like bait-and-switch) is now handled by offer copy — *"buy credits to keep going"* — not by a guarantee. Revisit if learners react badly to the pause.
- **Relatable-estimate wording/accuracy** (clause 4) — a UX detail, resolve at build.
- **Margin calibration** of the ratio + pack size — business, post-validation.

---

**Verification use:** walk clauses 1–15 + T1–T6 against the running system, each pass/fail. Failures localize to this layer (wrong behavior) vs. the PLAN (right behavior, wrong mechanism).
