# Fluency Mode — Document Index

*Discovery anchor for the whole Fluency Mode feature. If you're an AI agent or developer asked about Fluency Mode, start here. Last updated 2026-07-17.*

> **Conversation to read (2026-07-17):** [`../scott_fluency_decompose_convo_2026-07-17.md`](../scott_fluency_decompose_convo_2026-07-17.md) — Scott + Taylor working session proposing that the **Architect builds the canonical fluency nodes/branches/leaves up front from source material** (not learner-generated), routes them to a fluency "word bank," and A5 later attaches the learner's closest production. Also: skip-to-Fluency gated on a probe/70-score, flashcard UX, global "GO" drill button. **Not yet a locked spec** — has an open node-provenance conflict with Spec A. Read before touching the encoding record or leaf-origination model.

> **What's new (2026-06-29, from Scott) — the drill runtime is now specced.** The Fluency drill prompt is **written** (was "not yet written" in the prior index). Three new artifacts, brought into the repo from Scott's shared_files on 2026-06-30:
> - **`../../prompts/agent_fluency_drill.md`** (relocated 2026-07-03 from notes/prompts/fluency/; admin key `agent_fluency_drill`) — the finished v1 drill agent prompt (Scott). The behavioral core of the consolidation runtime: governing law, Rule 1, the 5-tier ladder, the nudge discipline, the rep, repair-then-drill, the sentence-bank sharpening, the speed round, the queue. v1 draft — zero live test runs yet (cf. the Prober's 7 revisions); expect testing to tighten it.
> - **`fluency_drill_taylor_responsibilities.md`** — the engineering DELTA beyond the v0_1 substrate. Adds **TD1–TD7**: TD1 input contract (first-message payload) + TD2 tool surface (`log_rep`/`set_partial`/`write_trace`/`emit_speed_item` + sentence-bank r/w) are the **blocking pair** — the prompt is not runnable until they exist. TD3 sentence bank, TD4 deterministic (AI-free) speed-round match checker **(RULED 2026-07-03 per Scott #94: LEXICAL match — normalized directional full coverage — for conceptual-link items, every load-bearing word present, no dropped content words; strict deterministic key-match for terminal/recall. Supersedes the #81 "embedding" wording — see `fluency_speed_round_spec.md` + `fluency_drill_taylor_responsibilities.md` TD4)**, TD5 timed UI + beat-your-time + correctness-gates-speed, TD6 link rotation/selection, TD7 dev/live variant strip.
> - **`fluency_strength_rulings_scott_v1.md`** — Scott's rulings on Spec C Slice 1 (strength/automaticity, 2026-06-26): binary pass/fail outcome (gradation carried by assistance level + latency); **conceptual nudge = weak pass, never a fail**; half-life boost scales by recall effort relative to current strength (Bjork bonus); correctness gates speed; depth excluded; lean-B priority; at-risk floor ~0.70–0.75 (ripen, don't catch early); high automaticity bar.
>
> *These are canonical in Scott's shared_files (Supabase `shared-todos` project); the repo copies were synced 2026-06-30 and can drift if Scott edits the originals. Build tracking: shared-todo #68 (drill runtime) + #69 (Scott to live-test the prompt).*

Fluency Mode is the **consolidation half of Summit** — it walks a schema from "built but expensive" (where a session leaves it) to automatic retrieval through repeated generation. It is a standalone, entitlement-gated, unmetered prompt/agent. Designed, partially specced, not yet built.

## Read-this-first
- **`fluency_mode_context.md`** — what Fluency Mode is, the governing law ("consolidation is generation repeated until automatic"), how it works, where it sits in the architecture. The conceptual orientation.

## Design handoffs (the settled decisions)
- **`fluency_mode_taylor.md`** — engineering responsibilities T1–T16 (the encoding record, scope/unlock, leaf origination, rep history, queue, routing, entitlement).
- **`fluency_mode_scott.md`** — system-prompt responsibilities P1–P19 (Rule 1 ported, posture calibration, the rep, cued generation, repair-then-drill, speed round, queue framing).

## Build artifacts — Spec → Plan → Code (per CLAUDE.md three-layer process)

**Spec A — The Encoding Record + Capture-at-Close** (Step Zero; everything is blocked behind it)
- **Spec (WHAT/WHY + acceptance/failure):** `fluency_mode_encoding_record_spec.md`
- **Plan (the HOW — data model, API, error handling, tests):** `../plans/fluency_mode_encoding_record_plan.md`
- **Scott handoff (the 5 original flagged questions):** `fluency_mode_encoding_record_scott_handoff.md`
- **Scott's rulings (v1, 2026-06-24 — answers to the questions):** `fluency_encoding_rulings_scott_v1.md`
- **A2/A5 prompt contract (for Scott to write the prompts):** `fluency_a2_a5_contract_for_scott.md`

**Spec B — Scope & Unlock Model** (T3–T5; builds on the record)
- **Spec (WHAT/WHY + acceptance/failure):** `fluency_mode_scope_unlock_spec.md`
- **Plan (the HOW):** `../plans/fluency_mode_scope_unlock_plan.md`
- **Scott's rulings (v1, 2026-06-25):** `fluency_scope_unlock_rulings_scott_v1.md` — surface = gameplan ⋈ record; un-built trunks surface flagged (no eject); partial set by Fluency / cleared server-side at close.

**Spec C — Consolidation runtime** (T7–T10; sliced — large + heavily Scott-coupled)
- **Slice 1 — Strength, Automaticity & Rep History (T7–T9, T12):** spec `fluency_mode_strength_decay_spec.md` (v0.2) + plan `../plans/fluency_mode_strength_decay_plan.md` (v0.2) + config defaults for Scott `fluency_strength_config_defaults_for_scott.md` + **Scott's rulings (v1, 2026-06-26): `fluency_strength_rulings_scott_v1.md`** (binary pass/fail; conceptual nudge = weak pass; effort-scaled half-life boost; correct-gates-speed; at-risk ~0.70–0.75; high automaticity bar). Two append-only logs (`fluency_reps`, `fluency_speed_items`) → two **derived** scores: **retention** (half-life, assistance-graded + Bjork bonus) + **automaticity** (speed). No score columns on nodes (full-derive). Depth excluded (handled upstream in Summit). Priority lean B (retention floor → automaticity). **Built + committed.**
- **Slice 2 — The Queue & Selection (T10):** spec `fluency_mode_queue_spec.md` + plan `../plans/fluency_mode_queue_plan.md`. Prioritized "what's due" list (lean-B buckets: Unknown → At-risk → Not-automatic → Done) over the drillable surface (built nodes = consolidate + un-built leaves = originate, A2-gated); per-project **and** per-session views, synced; **free selection** (queue recommends, never forces). **Consolidate queue built + tested** (`lib/fluency-queue.js`, 9 tests; batch read helpers; no migration); originate half + endpoint/UI deferred (A2 + drill-runtime).

**Spec C — Drill Runtime** (the prompt + the engineering to make it live; T13–T14 + TD1–TD7)
- **The prompt (Scott, written 2026-06-29):** `../../prompts/agent_fluency_drill.md` (relocated 2026-07-03 from notes/prompts/fluency/) — the standalone drill agent (governing law, Rule 1, 5-tier ladder, nudge discipline, the rep, repair-then-drill, sentence-bank sharpening, speed round, queue framing). v1 draft, untested live.
- **Engineering responsibilities (Taylor, 2026-06-29):** `fluency_drill_taylor_responsibilities.md` — the delta beyond the v0_1 substrate. **TD1 (input contract) + TD2 (tool surface) are the blocking pair**; TD3 sentence bank; TD4 AI-free speed match-checker (**RULED #94: lexical directional full-coverage match for conceptual items — every load-bearing word present; strict key-match for terminal**); TD5 timed UI; TD6 link rotation; TD7 dev/live variant strip.
- Open prompt-refinement (NOT engineering — Scott's live testing): the sharpening procedure, the process→speed-round transition, the originate-vs-consolidate runtime branch. Tracked by shared-todo #69.

**Cross-cutting Scott items**
- **`fluency_mode_scott_todos.md`** — unmetered-billing question + current-memory-state briefing.

## Downstream specs (not yet written)
- **Leaf origination mechanics** (T6/P8) — the originate-cold-leaf write path + scaffolded first contact, still to be specced as code.
- **Spec D** — entitlement / unmetered + speed round (T11–T12, T15).

## One-line status
Spec A: built, committed, **shipped behind `FLUENCY_ENCODING_ENABLED` (off)** — awaiting Scott's `agent5.md` + A2 type-tagging. Spec B: schema **built + committed** (migration 038) + revised per Scott; surface composition + partial write-logic deferred, A2-gated. Spec C slice 1 (strength/automaticity): **built + committed** (migration 039, the math, 12 tests); Scott's rulings landed (`fluency_strength_rulings_scott_v1.md`). Spec C slice 2 (queue): **consolidate queue built + tested** (`lib/fluency-queue.js`, 9 tests, no migration); originate half + endpoint/UI deferred (A2 + drill-runtime). Spec C drill runtime: **prompt written (Scott, 2026-06-29) + engineering delta specced (TD1–TD7)** — NOT built; TD1/TD2 (input contract + tool surface) are the blocking pair; prompt is untested live (#69). Spec D not started.
