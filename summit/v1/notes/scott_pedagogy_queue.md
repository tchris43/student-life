# Scott pedagogy queue

**Purpose:** a living, Scott-meeting-ready list of Summit **behavior / pedagogy** issues for Scott to address via prompt iteration. This is the Scott half of Taylor's standing triage:

> Scott owns the pedagogy. Where Taylor can solve a symptom with **UX or expectations**, he does (those items live in the onboarding/UX track, not here). Everything else gets Scott's help.

**Relationship to other docs:**
- Canonical per-item detail (with status tags + source back-pointers) lives in `feedback_registry.md`, organized by component (Agent 1 / Agent 3 / Rule 1 / etc.). This doc is the **owner-organized, bring-to-Scott view** of the pedagogy subset.
- Distinct from `scott_prompt_audit_queue.md`, which is about IP-auditing the AI-drafted *projects* prompts (Mode-3 rewrite for authorship defensibility), not behavior feedback.

**How to use:** keep this updated as new pedagogy signals emerge from sessions. Scan before any Scott interaction. When Scott resolves one via prompt iteration, mark it ✅ and note which prompt/file changed.

**Status tags:** `⏳ Scott-pending` · `🛠 prompt-change-scoped` · `✅ resolved` · `👁 monitor`

---

## Open items

### 1. A3 anchors on the learner's first stated reason and never broadens
**The highest-value one.** When the learner gives a reason for something, A3 sticks with that frame and drills into it without surveying *other* candidate reasons/principles first — so the learner can't tell whether they explored the full space or just went deep on their own first guess.
- **Evidence (Taylor standalone sessions 2026-05-28):** pickleball-shot session stayed on "getting burned"; sleep session stayed on "interrupting the sleep cycle." Neither widened to alternative causes.
- **Taylor's read:** a *potential pedagogy error* — premature narrowing vs. breadth-before-depth. Is "go deep on the learner's hypothesis" the intended behavior, or should A2/A3 first map the space of reasons and *then* converge?
- **Status: ⏳ Scott-pending.** No clean UX mitigation — this is core loop pedagogy.

### 2. A3 gets stuck on one detail and pushes too hard
A3 over-fixates on a single sub-point and keeps pressing past usefulness.
- **Evidence:** Taylor standalone sessions 2026-05-28. Related to the existing 2026-05-14 registry row "A3 escalates pressure on terse responses."
- **Hypothesis:** worse when the chosen topic is broad.
- **UX mitigation Taylor owns (does NOT need Scott):** set the expectation that a standalone session targets a *very specific* topic, not a broad one (intro/expectations copy). This shapes the input so A3 has a bounded thing to work.
- **Pedagogy lever for Scott:** pressure-calibration — when to release a thread vs. keep pressing.
- **Status: ⏳ Scott-pending** (pedagogy) + onboarding mitigation in flight (Taylor).

### 3. A3 drills very deep even when the topic scope is small — needs depth calibration
However narrow the topic, sessions go extremely deep with no sense of "how far do you want to take this."
- **Evidence:** Taylor standalone sessions 2026-05-28.
- **Proposed lever:** an explicit *"how deep do you want to go?"* calibration. Same family as Scott's existing ideas: the 2026-05-19 "A1 sub-question: how much time do you have?" and the session-arc / cut-off problem.
- **Open question for Scott:** is this prompt-side (A1/A3 asks the learner and adapts) or a UX control (learner picks depth in onboarding)? Decides ownership.
- **Status: ⏳ Scott-pending on placement** (+ Taylor owns the UX side if it lands there).

### 4. Intake analogy feels random / not always helpful
A1's analogy during *intake* sometimes lands as arbitrary rather than illuminating.
- **Already on Scott's radar** (he's iterating).
- **Likely intersects the 2026-05-26 best-analogy-default change** (use the strongest analogy *for the principle*, not whatever the learner's domain offers). Confirm with Scott whether that change — currently scoped to A2/A3 — also tightens A1's *intake-phase* analogy use.
- **UX mitigation Taylor owns:** partly pre-emptable with expectations copy / a slide deck framing what the analogies are for.
- **Status: ⏳ Scott-pending** + onboarding mitigation (Taylor).

### 5. Course-template master gameplan: overarching pre-built curriculum + per-student session tailoring
**Origin: Taylor 2026-05-29, during Slice 3 of the courses build.** Course-item templates (prof-authored) need an *overarching* master gameplan built up front with a fixed number of sessions, so each student instance inherits that curriculum on instantiation; per-session sub-gameplans are then tailored to the individual student (the existing per-session synthesis pattern). Today: course-item templates have `master_gameplan` null at config time, and the per-student copy ends up with a master built lazily by A2 on the student's *own* session 1 — which means students in the same course don't share a curriculum, defeating the "course" framing.
- **Code state:** instantiation already copies `master_gameplan` from template to student copy (Slice 3, `getOrCreateStudentCopy`), so the carry-over half is done. **What's missing is a "no-learner-yet, build from prof's source material + description" synthesis path** — A1/A2 currently assume a learner is in front of them.
- **Pedagogy questions for Scott (the core load-bearing call):**
  1. *How* should A2 synthesize a master gameplan when there's no learner yet — just topical source material + the prof's scope description? Different inputs than the regular intake → synthesis flow. Same principle-hierarchy + curriculum decomposition output, but no analogical-domain or background to anchor.
  2. *When* in the flow should it trigger — on first source upload, on a prof "Generate curriculum" click, on first preview-as-student?
  3. *How* should per-session sub-gameplans differ from today's per-session synthesis — does the prof's course-level master constrain the focus more than a personal-project master would?
- **Implication if not solved:** the "course" experience is presently no different from N students independently doing a personal project on the same topic. The cross-student curriculum coherence Reynolds will ask about doesn't exist yet.
- **Status: ⏳ Scott-pending** (prompt + pedagogy). Code path (a "build template master_gameplan" endpoint + UI trigger) is small once the prompt shape is clear; ~30-60 min of plumbing.

### 6. Project session 1 should auto-start instead of requiring an explicit "begin" click
Today, project creation lands the user in a "now click to begin" state rather than dropping them straight into session 1. Taylor's instinct is auto-start: cleaner flow, fewer friction points between project setup and the actual learning, better continuity from onboarding/expectations-setting into the first session.
- **Evidence:** Taylor 2026-05-29 — flagged during demo-readiness review.
- **Pedagogy question for Scott:** does landing the user in session 1 immediately serve the expectations-setting goal, or does the explicit click serve a "commitment" pedagogy beat worth preserving? The 2026-05-26 "Simple Summit walkthrough" intent argues for fewer breaks in the arc; would auto-start strengthen or weaken that?
- **Taylor's direction:** auto-start unless Scott pushes back.
- **Status: ⏳ Scott-pending** (UX flow with pedagogy implications).

### 7. Probe `student_report` should be length-bounded in the Scorer prompt
The first-session-probe flow (migration 031) stores the probe's `student_report` as the project memory that session 2's A2 reads to start the learner at level. The system **hard-caps that memory at ~3990 chars** (the `recordMemory` limit) — so an over-long student report gets truncated mid-sentence before it ever reaches A2. The real fix is upstream: `agent_scorer.md` should bound the `student_report` length (a few paragraphs), not rely on the backstop.
- **Origin:** Taylor 2026-06-16 — surfaced building the first-session-probe Mechanism B.
- **Pedagogy question for Scott:** what's the right length/shape for a student-facing diagnostic summary that (a) points at gaps without closing them, and (b) is compact enough to serve as durable session-2 context?
- **Status: 🛠 prompt-change-scoped** (Scott bounds `student_report` in `agent_scorer.md`; truncation backstop stays as defense-in-depth).

---

## Positive signals (keep doing)

- **2026-05-28 — A3 excelled at teaching AI-assisted coding for a junior dev.** Taylor: Summit "did a beautiful job helping me try to learn how I can write better AI-assisted code." (verify-AI-code dogfood project.) Worth pointing Scott + Reynolds to as a working example of the diagnose-AI-code use case.

---

*Started 2026-05-28 from Taylor's standalone-session feedback. Update as new pedagogy signals land.*
