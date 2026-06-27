# Fluency Mode — Document Index

*Discovery anchor for the whole Fluency Mode feature. If you're an AI agent or developer asked about Fluency Mode, start here. Last updated 2026-06-23.*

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
- **Slice 1 — Strength, Automaticity & Rep History (T7–T9, T12):** spec `fluency_mode_strength_decay_spec.md` (v0.2) + plan `../plans/fluency_mode_strength_decay_plan.md` (v0.2) + config defaults for Scott `fluency_strength_config_defaults_for_scott.md`. Two append-only logs (`fluency_reps`, `fluency_speed_items`) → two **derived** scores: **retention** (half-life, assistance-graded + Bjork bonus) + **automaticity** (speed). No score columns on nodes (full-derive). Depth excluded (handled upstream in Summit). Priority lean B (retention floor → automaticity). **Built + committed.**
- **Slice 2 — The Queue & Selection (T10):** spec `fluency_mode_queue_spec.md` + plan `../plans/fluency_mode_queue_plan.md`. Prioritized "what's due" list (lean-B buckets: Unknown → At-risk → Not-automatic → Done) over the drillable surface (built nodes = consolidate + un-built leaves = originate, A2-gated); per-project **and** per-session views, synced; **free selection** (queue recommends, never forces). **Consolidate queue built + tested** (`lib/fluency-queue.js`, 9 tests; batch read helpers; no migration); originate half + endpoint/UI deferred (A2 + drill-runtime).

**Cross-cutting Scott items**
- **`fluency_mode_scott_todos.md`** — unmetered-billing question + current-memory-state briefing.

## Downstream specs (not yet written)
- **Spec C remainder** — the Fluency drill prompt (Scott, P1–P19) + leaf origination mechanics (T6/P8) + repair-then-drill (T13–T14).
- **Spec D** — entitlement / unmetered + speed round (T11–T12, T15).

## One-line status
Spec A: built, committed, **shipped behind `FLUENCY_ENCODING_ENABLED` (off)** — awaiting Scott's `agent5.md` + A2 type-tagging. Spec B: schema **built + committed** (migration 038) + revised per Scott; surface composition + partial write-logic deferred, A2-gated. Spec C slice 1 (strength/automaticity): **built + committed** (migration 039, the math, 12 tests). Spec C slice 2 (queue): **consolidate queue built + tested** (`lib/fluency-queue.js`, 9 tests, no migration); originate half + endpoint/UI deferred (A2 + drill-runtime). Spec D not started.
