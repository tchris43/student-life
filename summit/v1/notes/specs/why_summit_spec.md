# Why Summit — SPEC (behavior contract)

**Status:** DRAFT for Taylor review · **Author of decisions:** Taylor (transcribed by Claude) · **Date:** 2026-06-10
**Layer:** SPEC (tech-free WHAT / WHY / acceptance / failure). Plan lives at `../plans/why_summit_plan.md`.
**Source decisions:** Scott build list (`../why_summit_build_list_scott_2026-06-11.md`), the three `agent{1,2,3}_why_summit.md` prompts, and the 2026-06-10 decision Q&A.

> **Convention.** Acceptance criteria are `A#`; failure cases are `F#`. Each is Given / When / Then. Anything tagged **[DEFAULT — confirm]** is a Claude-chosen default for an item Taylor green-lit as "defaults are good to go" — flagged so it can be overridden on review. **[DEFER]** = out of MVP scope, tracked in the deferred list at the bottom.

---

## WHAT

Why Summit is **the one free taste of a Summit learning session, in a special form, gated behind a completed probe.** It is **not** a separate brand-new-user door. It replaces the existing generic free taste: instead of the base `agent1 → agent2 → agent3` taste, an eligible user gets the **Why-Summit variant** of that same pipeline (`agent1_why_summit → agent2_why_summit → agent3_why_summit → A4`), seeded with what their probe already revealed about them.

The feature reads:
- **Probe results** for the user's most recent completed probe — specifically the knowledge gaps and topic/material observations that seed the session intake.
- **Entitlement state** — whether the user's single free taste is still unused, and whether a Why-Summit session is already in progress (resumable).
- **Credit/payment state** — for users with no free taste left who want another paid session (commerce is walled off from the agents).
- **Intake answers** the user gives Agent 1 during the session.

It produces:
- A **running Why-Summit learning session** (the variant `agent1 → agent2 → agent3` conversation), with Agent 1's internal Probe phase skipped/shortened because the probe already supplied gaps.
- An **A4 score + summary** at session end, with the indictment exchange excluded from scoring but persisted.
- **Persisted global learner context** chosen by the scoring agent, so a returning user isn't re-surfaced the same things.
- A **post-session summary + offer** screen (the only place commerce appears).
- **Instrumentation events** across the funnel (probe → why-summit start → completion → indictment → offer → purchase → repeat).

The single entry path: **complete a probe → click into your free Summit session → it runs the Why-Summit variant → end → score + offer.**

---

## WHY

- **The free taste is the conversion surface.** Reynolds' Demo-1 criterion is "feel of the product." The free taste is what a learner feels first; making it probe-seeded means the very first session already knows the learner's gaps instead of cold-starting from a generic intake. That is the wedge that turns a curious probe-taker into a Summit user.
- **The probe is a hard prerequisite by design — it earns the seed.** Without a probe there is nothing to seed the intake with, and no observed-success signal to justify giving away a session. Gating the free taste behind a probe also means every free session is attached to a real learner who already did work.
- **Click-in is load-bearing for observation.** Requiring the user to actively click into the session (not auto-launching it) gives a clean observed-intent signal — we can measure who chooses to start, separate from who merely finished a probe.
- **Pay-per-usage after the freebie is the business model.** One free taste, then metered credits. The commerce firewall keeps the pedagogy honest — the agents never know whether a learner has paid, so the session can't soften or harden based on willingness to pay.
- **Indictment is shown but not scored.** The Why-Summit prompts surface an "indictment" — the hard truth about the cost of the learner's current approach. It's pedagogically load-bearing to *show* the learner, but scoring it would punish them for the very gap the session exists to expose, so it's excluded from the A4 score.

---

## Components (maps to Scott's build list)

1. **Eligibility & variant selection** — who gets Why-Summit vs the base taste.
2. **Probe → intake seeding** — which of the 8 A1 handoff fields come from the probe.
3. **The session run** — A1 (probe-shortened) → A2 brief → A3 → end_loop.
4. **Entitlements (free taste)** — consume-on-end, resumable, single-in-flight.
5. **Payments / credits** — pay-per-usage after the free taste; commerce firewall.
6. **Scoring & tags** — A4 score, indictment exclusion + render-strip.
7. **Persistence** — global learner context chosen by A4; transcripts/handoffs/briefs/source.
8. **Post-session summary + offer.**
9. **Instrumentation.**

---

## Acceptance criteria

### Eligibility & variant selection

- **A1.** Given a user who has completed at least one probe AND whose free taste is unused, When they open their free Summit session, Then the session runs the Why-Summit variant prompts (`agent1_why_summit`, `agent2_why_summit`, `agent3_why_summit`).
- **A2.** Given a user whose free taste is already consumed (and no paid credits), When they try to start a session, Then they are NOT given a Why-Summit session — they are shown the offer to purchase. (See A18–A21.)
- **A3.** Given the variant is selected for a session, When the session is running, Then the variant choice is **frozen at session start** and does not change mid-session even if entitlement/credit state changes.
- **A4.** Given an eligible user, When the Why-Summit session starts, Then base-taste prompts and Why-Summit prompts are **never mixed** within one session — it is all-variant or all-base.
- **A5.** Given a paid user (no free taste left, paying with credits), When they start a session, Then it runs the **standard pipeline** (`agent1`/`agent2`/`agent3`), **NOT** the Why-Summit variant. Why Summit runs **only** as the one free taste; paid sessions are standard Summit. (Origin: Taylor 2026-06-16 — reversed the earlier default.)

### Probe → intake seeding (the 8 A1 handoff fields)

The A1→A2 handoff has 8 fields (a–h). Variant = all 8; base = a–f (6). Field sources:

- **A6.** Given a completed probe, When Agent 1 assembles its handoff, Then **field a (topic & scope)**, **field d (observed relationship to the material)**, and **field f (what didn't surface)** are seeded **from the probe**, not re-elicited from scratch.
- **A7.** Given the probe already surfaced the learner's gaps, When Agent 1 reaches its internal Probe phase (its Rule 3), Then that phase is **skipped or shortened** because the gaps already exist from the real probe.
- **A8.** Given the variant session, When Agent 1 runs, Then **field g (struggle anchor)** is produced by Agent 1's **Method Priming** (Rule 2.5) — NOT from the probe (the probe is a knowledge diagnostic and cannot surface lived struggle).
- **A9.** Given the variant session, When Agent 1 runs, Then **field h (source material / A1 source invitation)** still runs normally (the source-invitation machinery is not skipped).
- **A10.** Given fields **b (motivation)**, **c (background landscape)**, and **e (huge vein)**, When Agent 1 runs, Then those are elicited in-session from the learner (intake), as in the base taste.

### The session run

- **A11.** Given an eligible user who clicks into their free session, When the session begins, Then it must require an explicit click-in (it does not auto-launch) so the start is an observed intent signal.
- **A12.** Given a running Why-Summit session, When Agent 1 finishes intake, Then Agent 2 produces a brief and Agent 3 runs the session, ending on `end_loop`.
- **A13.** Given `end_loop` fires, When the session ends, Then A4 scores the session and the post-session summary + offer is shown.

### Entitlements (free taste)

- **A14.** Given an unused free taste, When the user **Ends** (completes via `end_loop`) the Why-Summit session, Then the free taste is consumed. (Origin: Taylor "A9 — consumed on End.")
- **A15.** Given the user abandons a Why-Summit session mid-way (free taste still not consumed), When they return to that same session, Then they **resume** it (continue mid-conversation, not restart), and the credit is still not yet consumed. (Origin: "the credit doesn't get burned until the end.")
- **A16.** Given the user has a Why-Summit session in progress, When they try to start **another / different** Why-Summit session, Then they cannot — they are routed back to resume the in-progress one. (Origin: Taylor's A11/A12.)
- **A17.** Given the user completed a probe but never started the free session, When time passes, Then the free taste remains available (it is not consumed by the probe). No expiry in MVP, **as long as the free taste is one session** (the single-in-flight + single-taste invariant bounds the giveaway). (Origin: Taylor 2026-06-16 — "no expiry as long as it is one session.")

### Payments / credits

- **A18.** Given a user with no free taste left, When they choose to purchase, Then they buy **credits** (a quantity sized to cover more than one session), not a single one-shot session. (Origin: Taylor "buy enough credits to last them past one session.")
- **A19.** Given a paid (standard) session, When the learner is chatting, Then credit is consumed at **session granularity** (1 credit per session), via the existing credit infra. (Origin: Taylor 2026-06-16 — "per session is fine." Per-token metering is a possible future direction, deferred.) Note: this is the existing standard-session credit behavior; Why Summit itself is always free, so this criterion governs the *paid product the offer leads to*, not the Why-Summit session.
- **A20.** Given a paid session that the user abandons, When they return, Then they **always resume where they were** and previously-consumed credit is not re-charged. (Origin: "pay then abandoned → they can always come back to where they were.")
- **A21.** Given any session, When the agents run, Then they **never see payment or credit state** — commerce is walled off; the offer appears only in post-session UI. (Commerce firewall.)

### Scoring & tags

- **A22.** Given a completed session containing an indictment exchange, When A4 scores the session, Then the indictment exchange is **excluded from the A4 score** (keyed on the indictment tag). (Origin: Taylor "exclude indictment from score.")
- **A23.** Given an indictment exchange exists, When it is rendered to the user, Then the **indictment tag is stripped** from the user-facing render, but the exchange itself is **persisted**. (Origin: Taylor "strip the indictment from the users.")

### Persistence

- **A24.** Given a completed session, When A4 finishes, Then the **scoring agent (A4) chooses what persists as global learner context** — Claude/plumbing does not pick this. (Origin: Taylor "that persistence should be chosen by the scoring agent.")
- **A25.** Given a returning user with persisted global learner context, When a later session runs, Then previously-surfaced context is **not re-surfaced** redundantly.
- **A26.** Given any session, When it completes, Then the **transcript, the A1→A2 handoff, the A2 brief, and the decomposed source material** are persisted.

### Post-session summary + offer

- **A27.** Given a completed session, When the summary screen renders, Then it shows the **A4 render + what-was-built + the offer**.
- **A28.** Given the offer is shown, When the user has a free taste just consumed, Then the offer is the purchase path described in A18.

### Instrumentation

- **A29.** Given the funnel, When a user moves through it, Then these events are recorded: `probe_completed`, `why_summit_started`, `session_completed`, `indictment_completed`, `offer_viewed`, `purchase`, `repeat_purchase`.
- **A30.** Given a completed session, When instrumentation records it, Then **token cost per session** is captured and **indictment exchanges are queryable**.

---

## Failure cases

- **F1.** Given a user who has NOT completed a probe, When they try to reach the free Why-Summit session, Then they are blocked and **routed to the probe first** (the probe is the entry). **[DEFAULT — confirm.]**
- **F2.** Given a user whose free taste is consumed and who has zero credits, When they try to start a session, Then they are shown the offer (A2) and no session starts.
- **F3.** Given a probe whose expected seed field (a/d/f) is empty or absent, When Agent 1 assembles the handoff, Then it falls back to the normal "didn't surface" handling rather than erroring. **[DEFAULT — confirm.]**
- **F4.** Given a session already in progress, When the user opens a new-session entry point, Then instead of a second session they are returned to resume the in-progress one (A16) — no duplicate session is created.
- **F5.** Given the user abandons the free session, When they later return, Then resume restores the conversation mid-flight (A15) and does not double-charge or double-consume the free taste.
- **F6.** Given Agent 2 (brief) fails after retry, When the session cannot produce a brief, Then the user sees a graceful "couldn't build your session, try again" and the free taste is **not** consumed (consume-on-end only). **[DEFAULT — confirm.]**
- **F7.** Given Agent 3 fails mid-session, When a turn errors, Then the user can retry the turn; the session remains resumable and the free taste is not consumed. **[DEFAULT — confirm.]**
- **F8.** Given A4 (scoring) fails, When scoring is attempted, Then the session is **rolled back to an open/retryable state** (the learner retries via Finished or keeps chatting) and the **free taste is NOT consumed** — it stays `in_progress` (resumable) and is consumed only when the session genuinely closes (A4 success). (Origin: Taylor 2026-06-17 — "only close at real transition," superseding the 2026-06-16 consume-on-fail default. The code's existing A4-failure behavior is a retry-friendly rollback, so there is no completion to consume on; a transient scoring error must not burn the one free taste.)
- **F9.** Given two concurrent attempts to start/resume the same user's Why-Summit session (e.g., two tabs), When they race, Then the second is resolved to **resume the same single session** (per A16) — no second session and no double-consume. **[DEFAULT — confirm: last-write-wins on the shared session row; resume is idempotent.]**
- **F10.** Given a payment that succeeds but the session-start then fails, When the user returns, Then their **credits are intact** (purchased credits are not lost) and they can start/resume. (Commerce firewall + credit durability.)
- **F11.** Given the indictment tag is malformed or absent in a transcript, When A4 scores, Then scoring proceeds over the full transcript (no exchange excluded) rather than erroring — fail-open on scoring, fail-safe on render (if no tag, nothing to strip). **[DEFAULT — confirm.]**

---

## Deferred / not in MVP (tracked, not built now)

- **[DEFER] Free-taste expiry (Scott D6).** Abandoned-forever free sessions do not expire in MVP (A17). Add an expiry policy pre-pilot if free-session squatting becomes a problem.
- **[DEFER] True per-token credit metering.** MVP meters paid usage at session granularity on the existing credit infra (A19); per-token pay-per-usage is the stated direction.
- **[DEFER] Staging env + base/module prompt compile.** Operational, lives in the plan, not a behavior contract.
- **Scott-owes:** D5 (credit-pack price), D6 (expiry policy). Tag exact prompt wording for the indictment tag belongs to the prompt files, not this spec.

---

## Ruled at review (2026-06-16) — all resolved

1. **A5** — RULED: paid sessions run the **standard** pipeline, NOT the variant. Why Summit is free-taste-only.
2. **A19** — RULED: session-granularity metering (1 credit/session); applies to the standard paid product, not Why Summit (which is free).
3. **A17** — RULED: no expiry in MVP, given the free taste is bounded to one session.
4. **F8** — RULED (2026-06-17, revised): A4-failure does **NOT** consume the free taste — the session rolls back to retryable, taste stays `in_progress`, consumed only at a genuine close. (Reversed the 2026-06-16 default after seeing the code's retry-friendly A4-fail rollback.)
