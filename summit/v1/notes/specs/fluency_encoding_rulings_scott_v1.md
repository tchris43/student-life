# Fluency Encoding-Record — Scott's Rulings (v1) + supporting responses

> **Purpose:** single context-load file for the current Fluency Mode build. Compiles
> shared-todo **#14** (Scott's rulings on the 5 flagged encoding-record questions + the
> memory decision) plus Scott's other fluency-relevant responses (#6 billing, #7 memory
> baseline, #16 model assignment, #15 blocking files).
> **Source of truth:** shared_todos (Supabase `shared-todos` project). Compiled 2026-06-24.
> Scott's full ruling doc lives on his machine at `Summit/Modes/Fluency_Encoding_Rulings_Scott_v1.md`.
> The questions these answer live in `summit/v1/notes/specs/fluency_mode_encoding_record_scott_handoff.md`.

---

## #14 — Scott's encoding-record rulings (v1) — the build contract

Scott has ruled on all five `[Scott]` questions in the encoding-record handoff, plus a
sixth memory decision. **Build the encoding record to these:**

1. **VERBATIM (AC4):** exact words only, no paraphrase. A5 may trim to the tightest
   verbatim span; **never reword.**

2. **TRUNK / LEAF (AC5/AC14):**
   - **structural (trunk)** = has dependents → Fluency *consolidates only*.
   - **leaf** = nothing depends on it → Fluency *may originate*.
   - Classification lives in **A2**, derived from the `depends_on` graph.
   - **Ambiguous-case default = TRUNK** (safe; avoids breaking P11).

3. **METADATA (v1):** capture two fields beyond phrasing —
   (a) the **analogy/domain that landed**, and
   (b) the **correction** (misconception → fix).
   *Drop for v1:* grasped-immediately-vs-worked-through, granular struggle points.

4. **THIN (AC9):** confirmed. Flag thin when there's no clear phrasing; Fluency
   **re-elicits a fresh durable anchor** rather than nudging from absent phrasing.
   Scott specifies this in the Fluency prompt.

5. **VERSIONING (AC7):** versioned, history retained, **no overwrite.**

6. **MEMORY = LEARNER-GENERATION-ONLY (new):** the curated learner memory stores what the
   **learner produced**, not the AI's turns (AI words = reception). **KEEP the full
   transcript separately/intact** for scoring, spec-audit, and the discovery loop. Anchor
   each learner snippet to its node/topic + the #3 traces so it stays usable.

**A2 BUILD NOTE:** mint a **stable cross-session node identity at master-gameplan time**
(today's `p1`/`p2` ids are per-gameplan and don't survive across sessions).

---

## #6 — Fluency billing model (RESOLVED 2026-06-24, Scott + Claude)

**Prepaid balance ("laundromat") model:**
- Student loads a balance (e.g. $10 at a time). Each Summit **session** debits ~$1.50 from
  the balance (price TBD; margin thin vs ~$1.18 run-cost — consider $2–3 for headroom).
  Sessions are pre-built from the principal material.
- **Why prepaid (not per-session charges):** Stripe ~$0.30 + ~3% per charge ≈ 20% of a
  $1.50 charge; loading $10 once amortizes the fee across ~6 sessions (~6%). **Never charge
  per-session transactions.**
- **FLUENCY MODE IS FREE once a paid session unlocks it.** Unlimited drilling until
  automatic. Resolves the unmetered question: (a) Fluency runs on Haiku (pennies even
  heavy), (b) gated behind a paid session so the paid climb covers it, (c) soft fair-use cap
  stops abuse. Pedagogically enforces **"you can only drill what you climbed."**
- **B2B:** principal/department loads/covers the balance for their people. Same mechanic,
  different payer.
- Run-cost target ~$1/session; real cost lever is trimming the Agent 3 prompt + keeping
  cache warm, **not** a weaker model.

---

## #7 — Fluency memory baseline (Scott's briefing — glance only)

Today's shape, to be replaced by the structured encoding record (Spec A / Step Zero):
- Memory = **freeform prose** in `learner_memories` (≤4000 chars), project-scoped
  (A4 `memory_summary`) + learner-global (first close).
- **NO** per-node schema, **NO** verbatim phrasing capture, **NO** trace/strength signal.
- **P9** (nudge from learner's own prior words) needs verbatim phrasing; **P2** (scaffolding
  scales to trace + node strength) needs per-node trace — neither exists yet; both run on
  the structured record being built.
- Access = call-site convention, not per-agent perms; Fluency is standalone (like Probe)
  with its own read access (T13). `consent_memory` flag enforces nothing yet.
- Write Fluency prompts against the **structured record**, not today's freeform prose shape.

---

## #16 — Model assignment (Scott, 2026-06-24 cost review)

Fluency-relevant lines from the per-agent model swap:
- **FLUENCY drilling → Haiku**, with **Sonnet for the harder moves**: repair-then-drill,
  originate-new-leaf, thin-node re-elicit.
- (Context) Agent 2 / synthesis: Haiku → **Sonnet** (hardest reasoning job; bad gameplan
  silently degrades downstream). Scorer / Agent 4: Opus → **Sonnet**. Agent 3 / chat stays
  **Sonnet** (it is the product; ~87% of session cost — lever is prompt trim + warm cache).

---

## #15 — Blocking Fluency files Scott still needs (open task on Taylor)

Scott only has the older **v0.1** Fluency set locally. For the prompt work + billing call he
needs the current versions dropped into `shared_files`:
1. `fluency_mode_encoding_record_spec.md` (Spec A)
2. `fluency_mode_encoding_record_scott_handoff.md`
3. `fluency_mode_scott_todos.md` (unmetered-billing question + current-memory briefing)
4. `Fluency_Mode_Design_Resolutions` (the "reasoned design decisions" doc — MISSING from folder)
5. **Spec B** — scope/unlock semantics (T3–T5)
6. **Spec C** — rep history / strength / decay / the queue (T7–T10)
7. **Spec D** — billing + speed round (T11–T12, T15)
8. Confirm whether the new-named context/taylor/scott docs (`fluency_mode_context.md`,
   `fluency_mode_taylor.md` = T1–T16, `fluency_mode_scott.md` = P1–P19) supersede Scott's
   local v0.1 versions, and send the current ones if so.

---

### Cross-references in the repo
- Spec A: `summit/v1/notes/specs/fluency_mode_encoding_record_spec.md`
- Handoff (the 5 questions): `summit/v1/notes/specs/fluency_mode_encoding_record_scott_handoff.md`
- Plan: `summit/v1/notes/plans/fluency_mode_encoding_record_plan.md`
- Migration: `summit/v1/migrations/036_fluency_encoding_record.sql`
- Lib: `summit/v1/lib/encoding-record.js`
