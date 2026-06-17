# Taylor — Why Summit First Session: Build List v1.0
*June 11, 2026. Scope: ship the standalone-door Why Summit experience (brand-new user → Agent 1 intake → Agent 2 brief → Agent 3 Why Summit session → Agent 4 score → offer). The course door (Probe-fed) is parallel design work, flagged at the bottom — do not block on it. Prompt content is Scott's; everything below is yours.*

> Saved verbatim from Scott, 2026-06-11. This is the source build spec; the technical
> plan derived from it lives alongside (see `notes/plans/` when it's written).

---

## 1. Prompt wiring & variant selection

- Deploy the prompt family: `agent1_why_summit` v0.1, `agent2_why_summit` v0.1, `agent3_why_summit` v0.2, alongside the existing base Agent 1/2/3 prompts.
- **The free-session flag selects all three Why Summit variants together.** If the user's free entitlement is unused → Why Summit prompts; otherwise → base prompts. Never mix (a base Agent 1 feeding a Why Summit Agent 3 breaks the handoff contract — the variants pass eight fields, base passes six).
- Inject `why_summit_source_v0_2.md` into Agent 3's system context on Why Summit sessions only. It is model-facing; it must never render to the user.
- Build step: variants compile as base + module from single sources of truth (Scott maintains one base + one module per agent; deployment gets complete standalone prompts). Even simple concatenation at defined insertion points is fine — the requirement is that a base edit can never silently miss a variant.
- Live versions strip the response tags and the DECISION LOG sections; developer versions keep both. Developer runs are how Scott QAs — keep both deployable.

## 2. Pipeline orchestration

- Flow: Agent 1 runs with user → handoff (eight fields) → Agent 2 runs invisibly → session brief → brief is Agent 3's first user message → session runs → `end_loop` tool call → Agent 4 reads the full transcript → outputs render.
- **Agent 4 wiring:** on Why Summit sessions, the exchange tagged `[Agent 3 — Why Summit — Indictment]` is excluded from the understanding score (the prompt-side delta is Scott's two-liner; the tag boundary is what you key on). The Indictment text still persists — it's conversion evidence.
- Persist per user: `GLOBAL LEARNER CONTEXT` (landscape, verified domain, struggle anchor — field g) so returning sessions skip re-surfacing per the existing returning-learner rules; full transcripts; handoffs; briefs.
- `decomposed_source_material`: when Agent 2 authors it (field h = "none"), persist it like any other — later sessions read it, never raw source.

## 3. Entitlements & payments

- One free session per user. **Consume on completion (`end_loop` fired), not on start** — an abandoned session must not burn the free run. (Edge: define "abandoned" — Scott decision D6 below.)
- Per-session purchase: Stripe (or equivalent), single SKU, price configurable without deploy. Purchase unlocks exactly one session.
- **Agents never see payment state.** No flag, no field, nothing in any prompt context beyond "this session is active." The commerce firewall is architectural, not just behavioral.
- Offer placement: post-session UI only (after the score/summary render). Never injected into conversation.

## 4. Onboarding & UI

- **Upload affordance at onboarding** — Agent 1's source invitation needs somewhere to point. Accept the common formats (PDF, docx, txt/md, images); uploaded material flows to Agent 2 as source.
- Post-session summary screen: Agent 4's learner-facing render + what was built + the offer. (Copy is Scott's — build-plan S8.)
- Tag stripping at the render layer as a backstop, in case a live prompt ever leaks an identifier.

## 5. Instrumentation (must exist at launch — the conversion crux is unmeasurable without it)

- Funnel events: signup → intake_completed → session_completed → indictment_completed → offer_viewed → purchase → repeat_purchase.
- **Token cost per session** — the free session is the CAC; the unit economics live on this number.
- Tag-based extraction: pull all `[... Indictment]` exchanges across transcripts (indictment quality is the leading conversion hypothesis — Scott analyzes, you make it queryable).
- Session duration, completion rate, abandonment point, and channel-fire counts (greppable via tags on developer runs).

## 6. Staging environment

- Scott runs full Agent 1 → 2 → 3 → 4 flows end to end before any user does, with: prompt hot-swap (point a run at edited prompt files without redeploy), transcript export, and both developer/live render modes.
- This is the very next dependency — everything above can land incrementally, but staging blocks Scott's QA loop.

## 7. Decisions you need from Scott (don't guess)

- **D5 — price point** for the per-session SKU (placeholder OK for staging).
- **D6 — abandonment definition** for entitlement consumption (e.g., no `end_loop` + N hours idle = not consumed?).
- **Free-session scope at multi-context scale** — per user globally for standalone (current call); revisit per-course when the course door ships.

## 8. Parallel / future — design now, don't block ship

- **Gap-map schema (S1/T1)** with Scott: the structured output of Probe's scoring agent that will join Agent 2's inputs for the course door. The Agent 2 variant's decision log marks the insertion point.
- Course door wiring: Probe pipeline → learner report → free-session CTA → topic-fixed Agent 1 entry.
- Cohort cap config for the eventual capped pilot.
