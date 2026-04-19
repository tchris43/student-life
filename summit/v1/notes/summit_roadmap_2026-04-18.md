# Summit AI — Revised Roadmap

**Date:** 2026-04-18
**Founders:** Taylor & Scott
**Audience:** Each other, and Prof. Reynolds
**Status:** Draft — for Scott review before 2026-04-22, then Reynolds conversation

---

## Executive Summary

Summit is betting that **real pedagogy delivered by AI produces durable understanding**. We are running this as a Lean Startup — the plan commits us to phases and decision gates, but feedback from real learners decides the content of each phase. By end of summer 2026 we expect validated evidence on both education and D2D markets, delivered through a single unified product.

**Three material changes since the 2026-04-08 plan:**
1. A new acquisition channel (Momentum) makes parallel education + D2D validation viable rather than D2D-only.
2. Capacity has dropped: Taylor ~10-15 hrs/week, Scott ~20 hrs/week or less. Combined ≈ 30-35 hrs/week.
3. Ownership of the two tracks has swapped: Taylor runs Education, Scott runs D2D. This plays to each founder's actual strengths and keeps the product education-shaped by default.

---

## The Plan ↔ Feedback Framework

The most common failure mode for early-stage products is building for months against untested assumptions. The most common failure for plan-averse founders is drifting without making real decisions. We want neither.

We hold three things in different grips:

| Grip | What it is | Examples |
|---|---|---|
| **Locked** | Commitments that do not change without a founder conversation | The 5 load-bearing rules, the mission, the values gate, the product-drift guardrail |
| **Directed** | Phases with decision gates. The direction is set; the content of each phase is what feedback tells us it should be | L0 → L1 → L2 → L3, biweekly loops, dual-market parallel run |
| **Open** | Questions the plan deliberately does not answer — the data will | Which market gets majority focus at L2, what features ship at L2, whether we fund-raise, what the manager dashboard looks like |

**The principle:** the plan decides **when** we make decisions. Feedback decides **what** we decide.

---

## What Changed Since 2026-04-08

### Capacity change
- Taylor: summer internship at 29 hrs/week → Summit drops to ~10-15 hrs/week
- Scott: second research job → ~20 hrs/week or less on Summit
- Combined: ~30-35 hrs/week, down from the original assumption

**Consequence:** weekly iteration loops become biweekly. This is not a failure — it is honest pacing.

---

## Phases with Decision Gates

### L0 — Riskiest Assumption Test (next 2 weeks)

**Hypothesis (both markets):** A real learner will engage productively with a struggle-based AI tutor on something they actually need to learn.

**Build:** v0.1 prompt already done. Site is live at [deployed URL]. Admin editor in place.

**Measure (dual-market, in parallel):**
- **Education (Taylor-led):** 1-2 real students working on real concepts. First candidates: roommate studying for finals, sibling, or a Momentum-sourced user.
- **D2D (Scott-led):** 1 rep via Noah working on a real objection (requires 3-5 real Aptive objections from Noah first).

**Metrics for each session:**
1. Did the learner generate a better second answer than first?
2. Did Summit ever break Rule 1 (never give the answer)?
3. Did the learner push back, engage, stay in the session?
4. Would they do it again?

**Decision gate:**
- **Both validated** → L1 on both markets, in parallel
- **One validated, one not** → L1 on the validated one; reconsider the other with Scott
- **Neither validated** → emergency cofounder conversation, reconsider the central bet
- **Ambiguous** → one more session before deciding

### L1 — Iterate the prompt against reality (biweekly loops, 6-10 weeks)

**Hypothesis:** We can refine Summit's behavior to reliably produce productive struggle across real learners in both markets.

**Cadence:** Biweekly per track. Each loop = revised prompt + 1-2 new sessions + observation + written learning.

**Stop conditions:**
- **Persevere** if 3 loops show decreasing rule violations AND productive engagement
- **Iterate** up to 5 loops if some progress but not yet reliable
- **Pivot** if 5 loops fail → emergency Scott session, reconsider whether the spec or the encoding is the problem

**Decision gate at end of L1:** Which market(s) have validated, and do we have a prompt reliable enough to scale?

### L2 — Scale the validated track(s) (several weeks, only if L1 passes)

Only begins after L1 gate. Builds only the infrastructure the validated market needs. Candidates include multi-concept sessions, RAG for longer source material, an implementer-facing interface, and possibly parts of the spec §6 Priming/Review phases.

**Guardrail:** even if D2D validates first, L2 additions cannot make Summit worse for education. If they would, the decision goes back to the founders.

**Continue measuring during L2.** Every 1-2 weeks per track minimum, even while building.

### L3 — Pilot (September, Aptive off-season)

Noah's team pilot if D2D passed L1 and L2. Professor/classroom pilot if education passed and a fall opportunity materializes. **By this point, we have ~5 months of validated learning behind every claim.** The pilot is a scaling exercise, not a validation exercise.

---

## Capacity and Cadence

- **Taylor:** ~10-15 hrs/week on Summit
- **Scott:** ~20 hrs/week or less
- **Combined:** ~30-35 hrs/week
- **Loop cadence:** biweekly per track (not weekly)

**How we stay honest about capacity:**
- Each biweekly loop produces a 1-paragraph written learning per track. If there is no written learning, the loop did not actually happen and we say so.
- No building ahead of validation. If L1 has not cleared, we do not build L2 infrastructure — not even "a little, to be ready."
- Sunday work stays banned.

---

## Innovation Accounting (what we measure, not what we hope)

**Per-session metrics (L0+):**
- Did the learner generate longer/more correct answers on second attempt vs first?
- Did Summit ever break Rule 1?
- Did the learner push back, engage, stay in the session?
- Would they do it again?

**Per-learner metrics (L1+):**
- Does the learner come back for a second session voluntarily?
- Does their generation quality improve session-over-session on the same or related concepts?
- For D2D: does Noah see improvement in roleplay performance after Summit sessions?
- For Education: does the learner demonstrate better understanding when tested fresh on the concept (verification via a targeted question, not recall)?

**Comparison metrics (L2+, Momentum-enabled):**
- On Momentum tasks, do Summit users vs non-Summit users perform differently?
- This is where the dual-product synergy becomes a validation asset.

---

## What Could Make Us Pivot

- Rule 1 drift under pressure proves unfixable in the prompt → reconsider whether the spec requires a different architecture
- Neither market validates at L0 → reconsider the central bet with Scott
- D2D validates but requires product changes that hurt education → choose one market, honestly
- Education validates but Scott's Econ testimony turns out to be n=1 with confounds → adjust pitch to not overclaim
- Capacity drops further → reduce scope, don't fake the cadence

---

## Reference

- Previous gameplan: `summit/v1/notes/summit_gameplan_shared.md` (2026-04-08)
- v0.1 prompt: `summit/v1/prompt.md`
- Spec: `learnHarder/design/specs/Summit_AI_Pedagogical_Instructions_v2_2.docx`
- Noah interview: `summit/v1/notes/noah_aptive_interview_2026-04.md`
