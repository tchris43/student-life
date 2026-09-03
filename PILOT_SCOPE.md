# Summit Pilot Scope — Professor Reynolds (BYU CS)

Single source of truth for what we're building for this pilot. If it's not in here, it's backlog, not work.

---

## The three jobs (don't merge these)

### 1. Intro CS — Exam Readiness Check
**Input:** Professor uploads an exam (currently includes code-based questions).
**Output:** A readiness signal — are students prepared or not.
**Mode:** Free diagnostic. Not the paid learning product.
**Success metric (proposed):** Correlation between Summit's readiness signal and actual exam performance. Simplest version: run it before the exam, then compare flagged-as-unprepared students' actual scores against flagged-as-prepared. You don't need a control group for a v1 pilot — you need the signal to *predict* something real.

### 2. Interview Prep — Understanding Diagnostic
**Input:** Ongoing coursework / prep material.
**Output:** Where each student understands vs. misunderstands. Diagnostic only — no gap-closing in this class.
**Mode:** Free diagnostic.
**Success metric (proposed):** Qualitative — does the professor look at the gap map and say "yes, that matches what I see in office hours / grading"? This is a validation-of-signal-accuracy test, not an outcomes test. Testimonials/professor confirmation is the right metric here, not exam scores.

### 3. DB Modeling — Conceptual Understanding (Paid)
**Input:** Student project work.
**Output:** Confirmation the student understands the concepts behind what they built, not just that they made it work.
**Mode:** Paid learning mode.
**Success metric (proposed):** Final project quality/grading rubric performance, compared for students who used Summit's learning mode vs. those who didn't. This is your closest thing to an outcomes test, and it's also your best conversion-rate data point (free diagnostic → paid mode uptake) since it's the one class where paid mode is actually offered.

**Why three metrics, not one:** each class is testing a different claim (predictive accuracy / diagnostic accuracy / learning outcome). Picking one metric and forcing it onto all three will just produce noise you can't interpret.

---

## Non-goals for this pilot
- FERPA / BYU formal approval — explicitly deferred (zyBooks model: not certified, but mandatable and reports scores)
- General open-ended tutoring outside these three flows
- Any use case not requested by Reynolds for these three classes
- [add more as they come up — anything you're tempted to build that isn't above goes here, not into work]

---

## Grading scale

**THE LADDER — authored by Taylor 2026-09-01. Sent to Scott on #348; he rules, Reynolds
confirms the names and the count.**

| Tier | The learner… |
|---|---|
| **Practicing** | cannot derive the causal chain at all |
| **Forming** | almost derives it, but not quite |
| **Core** | derives it **after a nudge** |
| **Advanced** | derives it **cold**, with no nudge |
| **Mastery** | derives it cold **and** applies it to a transfer case |

**CORRECTNESS IS A GATE (Taylor, 2026-09-01).** The tiers above describe *how* the learner
produced the chain. Correctness sits underneath all of them: **a wrong answer caps at
Forming, however clean the reasoning was.** Core and above require the conclusion to be
right. This matches how Scott's Scorer already works — *"a correct answer puts the principle
in the 60s and above; an incorrect one, 60 and below"* — so the ladder and the instrument
agree rather than pulling against each other.

Note the shape: **mechanism gates entry to the ladder, correctness gates entry to Core.**
Two gates, then independence and transfer do the separating.

**Core is the bar.** A learner should aim for at least Core to feel ready to move forward.
Practicing is paired with encouragement to keep learning — the two lowest names are
deliberately non-punitive.

**FIVE tiers, not three.** Three was not enough against real data: 72% of scored principles
sit below 70, and "derives the chain" is a harder bar than 70, so most of a class would have
landed in an unnamed state. Practicing and Forming give the majority case a name.

**No weights, no point totals.** A weighted four-dimension rubric was drafted and discarded
— every tier required the same mechanism level, so mechanism was acting as a *gate*, not a
weight, and the tiers separate on independence and then transfer. It is a three-question
decision tree; the arithmetic added nothing to argue about.

**Open, with Scott (#348):** whether **transfer** can promote a learner who still needs a
nudge (as written it cannot — Mastery requires cold derivation *and* transfer), and where
the tiers cut against the Scorer's actual distribution. The whole ladder goes to him as a
**suggestion**, not a decision — he is the intent author on pedagogy and can override any
of it.

- Each tier needs a clear, explicit rubric — not just a score cutoff translated into a label. A student (and Reynolds) should be able to read the rubric and know exactly what separates "Core" from "Advanced" for a given concept.
- **REVISED 2026-09-01 (Taylor): ONE general-purpose rubric, not one per class.** This line
  previously said the rubric content would differ by class. It does not. The tier definitions
  are written once and apply everywhere — which fits the instrument, since the Scorer's own
  anchors describe the *quality of what the learner produced*, not the subject matter. What
  differs by class is how the tiers are USED (readiness signal vs. diagnostic vs. mastery
  confirmation), not what Core or Advanced mean.
- **Taylor and Scott write the rubric — not Reynolds.** He confirms the tier names and count;
  he does not author the definitions.
- Non-goal: don't build a configurable/arbitrary-tier system for this pilot — hardcode the pilot's tier set and rubrics, generalize later if it proves out.

## Blockers (must fix before pilot can run)
1. ~~Exam upload rejects code-based exam content (intro CS blocker)~~ — **FIXED 2026-08-31** (`cc60dbf`, merged to main, **not yet pushed/deployed**).
   Cause: the extractor knew five extensions, so a `.py`/`.java`/`.sql` exam fell through and was refused with no trace anywhere.
   Fix: source-code files now read as text; unreadable types (`.zip`, legacy `.doc`) refuse with a message naming the extension and what to send instead; every refusal logs `ext=<ext>`.
   **Still open — ask Reynolds for the actual filename that failed.** The diagnosis was inferred from the code, never confirmed against his file, because the old refusal left no trace. If his exam was a PDF that failed for another reason, this fix does not cover it. (Otherwise: wait for `ext=` to appear in Render's logs on his next attempt.)
2. Probe questions don't format well
3. Original question generation doesn't work
4. Decomposer/architect pipeline ordering — evaluate placing master decomposer + architect at the end of probe/decompose
5. Stripe integration not reliable (DB modeling paid-mode blocker)
6. Grading scale conversion — numeric → Core/Advanced/Mastery, with rubric definition per tier per class

## Open decisions
- [ ] Confirm the three success metrics above with Reynolds directly — does he agree these are the right bars, and does he have a timeline/deadline per class?
- [x] ~~What's the minimum viable fix for the upload rejection?~~ **RESOLVED 2026-08-31: both.** The fork was a false either/or — a source file is already plain UTF-8, so parsing code was a one-line change, not a separate build. Graceful refusal is still needed for `.zip`/`.doc`.
- [ ] `.ipynb` (Jupyter notebooks) are currently read as raw JSON — the code is there but wrapped in cell scaffolding the probe sees as source material. Left as-is (failure would be loud, not silent); revisit if a notebook produces a junky probe. Alternative: refuse them with "export as .py".
- [x] ~~Who owns writing the rubrics?~~ **RESOLVED 2026-09-01: Taylor and Scott, and it is ONE
  general-purpose rubric rather than one per class.** See the Grading scale section.
- [ ] Final tier names/count for the grading scale — still Reynolds' to confirm.
- [ ] Where the tier cutoffs land, pending Scott on todo #348. Real distribution today: lecture
  median **51**, p90 **72**; per-principle median **60**, p90 **75**. A 70 floor for Core would
  put ~85% of lectures below the bottom named tier, so the cutoffs cannot be set until Scott
  rules whether the Scorer is calibrated correctly or drifting harsh.

---
*Last updated: 2026-08-31 (blocker #1 fixed). Anything not traceable to a line above is backlog — log it in BACKLOG.md, don't build it.*
