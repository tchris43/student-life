# Spec — Token / Pay-Per-Usage Credit Model

**Layer:** SPEC (the WHAT + WHY + edge behavior). Technology-free. Doubles as the mechanical-verification contract — every clause is checkable as pass/fail.
**Status:** ✅ LOCKED 2026-06-08 (Taylor sign-off — 10a scoped-completion-guarantee added). PLAN layer is **post-demo** — the seeded-session feature ships on the *current* per-session credit model for the demo; this token migration follows.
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
1. A paid session consumes from the learner's balance based on **actual model tokens** (input + output) across all agent calls in that session.
2. The internal unit is tokens; the learner's balance is shown as **credits**, where 1 credit = a fixed, **margin-protecting** number of tokens. The token-per-credit ratio is **configurable** and **never displayed** to the learner.
3. **Free Probe consumes nothing** — no balance is required or decremented to run a Probe.
4. The learner *may* be shown a **relatable estimate** (e.g., "5 credits ≈ roughly 3 sessions") for intuition — but **never** the raw token ratio.

**Balance display & exhaustion**
5. The learner sees a **visible credit balance** that updates as they consume.
6. Before a turn the balance cannot cover — checked against input tokens + worst-case `max_tokens` output, *before* sending — the session **pauses and prompts a top-up**. No silent cutoff, no free continuation.
7. On top-up mid-session, the **same session resumes** where it paused (not a restart).
8. Balance **never goes below zero** (the pre-send gate prevents it); the decrement is **atomic** under concurrent sessions/tabs (no double-spend).
9. A turn that fails mid-stream consumes only the tokens **actually used**, not the worst-case estimate.

**Purchasing**
10. The conversion offer is framed as **"$X to close these gaps"** and grants a **pack of N credits** — sized (configurably) to **comfortably cover** closing the shown gap map, leaving the learner with **extra credits** for future use.
10a. **Scoped completion guarantee.** The "$X to close these gaps" purchase commits to closing the **specific gaps shown at purchase time**. If a learner exhausts their balance while still closing **those** gaps, the remaining work on them **completes for free** (no pause-to-pay) — the promise is honored. Pricing (clause 12) is set so this free-overflow is **rare**. The guarantee is scoped to the originally-shown gaps only; work **beyond** them (new topics, re-probes, extra depth the learner pursues afterward) meters normally.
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
| T5 | **"$X closes these gaps" but heavy usage exceeds the pack** | The originally-shown gaps **complete for free** (scoped guarantee, clause 10a) — no pause-to-pay on the gaps they paid to close. Pricing makes this rare. Work **beyond** those gaps meters normally (T1 / clause 6). |
| T6 | **Cutover while a user holds a legacy balance** | Legacy balance retired per clause 15 (comp via bypass if warranted). Migration-execution timing is a PLAN-level detail. |

## 5. Out of scope / dependencies

- **Exact pricing numbers** ($X, N, token-per-credit ratio) — configurable; a Taylor + Scott business call, tuned post-validation.
- **Refund semantics** (refund unspent credits vs full-$ within a window) — adapt the existing refund policy; tracked separately.
- **The seeded-session feature** — its own spec; this model **satisfies** its credit-clauses 16–18.
- **The live demo's funnel** — unchanged this week; this model lands after the demo.

## 6. Open / notes

- **Clause 10a resolves the honesty boundary (Taylor 2026-06-08).** "$X to close these gaps" is a **real scoped guarantee** — the originally-shown gaps complete even if credits run out, free. Pricing is set so overflow is rare (we eat the outlier cost by design; the margin absorbs it). Honest end-to-end. The guarantee is scoped to the shown gaps — it is **not** unlimited paid usage.
- **Relatable-estimate wording/accuracy** (clause 4) — a UX detail, resolve at build.
- **Margin calibration** of the ratio + pack size — business, post-validation.

---

**Verification use:** walk clauses 1–15 + T1–T6 against the running system, each pass/fail. Failures localize to this layer (wrong behavior) vs. the PLAN (right behavior, wrong mechanism).
