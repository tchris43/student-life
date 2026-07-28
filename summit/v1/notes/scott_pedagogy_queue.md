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

### 0. 🔴 A3 makes the learner GENERATE VOCABULARY — cold outside learner quit the session (2026-07-24)
**This is now the top item — it displaces #1.** First outside-observer session (natalierenae924, non-technical college-age learner, financial-literacy project) watched live by Taylor. Full detail: `session_feedback_2026-07-24_natalie.md`; transcript in-repo at `notes/transcripts/session_2026-07-24_natalierenae924.md`.

**What happened.** A3 asked the learner to produce the *word* for a concept she had already explained correctly — **7 separate times**, each with escalating hints rather than supplying the label. She answered **"I don't know" 5×**; every time A3 re-asked with a new hint. At 03:03 she typed **"Can you stop teaching me vocabulary?"** — A3 said *"Fair — I hear you"* and then **argued why vocabulary matters**, taught one more term, and asked for two more labels. It also told her outright: *"But I'm looking for a specific tool."* She quit mid-question: **"Can we end the session?"** The unit the Architect had scoped as *"quick — you already know a lot of this"* ran **32 minutes on 4 terms**. Turn ratio across 44 exchanges: A3 ~198 chars, learner **~22 chars**.

**Taylor's proposed rules (need Scott's ruling):**
1. **Generate concepts, never vocabulary.** Labels are arbitrary — there's no reasoning path to the word "surplus." Extracting them isn't desirable difficulty, it's a guessing game the learner can only lose.
2. **Teach vocabulary FIRST**, then run generation with the labels in hand. *"Summit should start with vocabulary."*
3. **Pre-check which terms the learner already knows**, so known ones are skipped and unknown ones are just taught.
4. **"I don't know" is an exit, not a retry trigger.** Supply the term and move on.
5. **Accept the first reasonable answer**; don't push for the exact one unless the learner claimed to know it.
6. **An explicit stop signal changes behavior *before* any defense of the method.**
7. **Question quality:** stop asking obvious-answer questions, stop asking the learner to name their own categories, don't ask for mental math mid-concept. Taylor's named reference for the prompt: *Preach My Gospel* — "Asking Questions" / **ineffective questions**.

**The uncomfortable part: this was already decided and never shipped.** Registry § Rule 1, **2026-05-13 — vocabulary-name carveout**, sourced from Scott's own Chrome-extension session: *"lexical labels = recognition territory, can be given. Conceptual claims about WHY = generation territory, never given."* Item was logged ⏳ Scott-pending and never landed in `agent3.md`. This session is that gap costing a real learner.

**It also answers the open pre-check in item 10(b).** The question was *method vs. execution*. She never objected to thinking — she objected to guessing labels, being re-asked after "I don't know," and being told a specific answer was being hunted. **It's execution** → prompt-quality fix, no strictness dial, no cost to the anti-gaming posture.

**Recurrence, not novelty.** Every failure here is an existing ⏳ row: items **2** and **3** below, plus registry 2026-05-14 (doubles down when redirected) and 2026-05-14 (escalates on terse responses). Two prior signals came from Taylor and Scott and were discountable as unrepresentative users. **This is the third, from a cold outside learner who abandoned the session.**

**Positive to preserve:** the **final application task** landed — apply today's terms to your own real budget, name a real risk and the tool you'd reach for. Taylor: *"She really likes the final application tool. Maybe we need to make more questions like this."* Candidate template for mid-session beats, not just the close.

- **Status: ⏳ Scott-pending — top of the next agenda.** Rule 2 (teach-vocab-first) is the one that reorders the loop; the rest are calibration.

### 1. A3 anchors on the learner's first stated reason and never broadens
**Previously the highest-value one; see #0.** When the learner gives a reason for something, A3 sticks with that frame and drills into it without surveying *other* candidate reasons/principles first — so the learner can't tell whether they explored the full space or just went deep on their own first guess.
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

### 8. Probe asks about source-material specifics the student hasn't seen
During the **2026-06-17 prod first-session-probe walkthrough**, the Prober asked specifically about content from the probe's source doc ("AI Sprints") that the **student never saw** — the source material is the prof's answer key (server-side / firewall, never shown to the learner). Probing as if the student has read that specific doc lands as confusing/unfair.
- **Root:** `agent_prober.md` is the **June-8 DEVELOPER draft** (header: `DEVELOPER PROBE MODE JUNE 8 2026`), **not** finalized Scott pedagogy. Line 23: *"There is no intake, no warm-up… The learner has just had the lecture. They enter and go straight to work."* So the draft Prober **assumes the student already consumed the material**.
- **RESOLVED — runs COLD (Taylor 2026-06-17):** the first-session probe is a **cold diagnostic BEFORE any teaching** (the student has NOT done a reading/lecture). So the draft Prober's "the learner has just had the lecture" assumption is **wrong for this use**. → **Prober-prompt change for Scott:** the Prober must NOT assume prior exposure — diagnose the student's conceptual reasoning *without* referencing the prof's specific source doc (which the student never sees; it's the server-side answer key). This is a prober-prompt change, not a UX-expectations fix.
- **Status: ⏳ Scott-pending** (rewrite `agent_prober.md` for a cold diagnostic — no "just had the lecture" framing, no references to unseen source specifics).

### 9. Probe takes too long / doesn't converge
**2026-06-17 prod walkthrough** — Taylor: "this probe is going to take way too long." The Prober (June-8 dev draft) lacks tight stopping criteria, so the diagnostic drags. A diagnostic that feels endless won't get used. Directly the handoff's open question: *"how many exchanges is a 'complete' diagnostic?"* (system treats ≤5 as too-thin-to-score, but there's no clear upper bound / convergence rule).
- **Status: ⏳ Scott-pending** (prober convergence — when to call the diagnostic done; tighten in `agent_prober.md`).

### 10. How much struggle / how strict — two linked findings on the Socratic dial
**Umbrella:** where's the line between productive struggle and friction that just costs us the learner? Two 2026-07-17 findings that point at the same dial. **Sent to Scott as todo #149** (the teach-boundary half).

**(a) A1 taught a full unit inside "intake" — bug or formalize?** LED-display sales-training session (curriculum-designed, session_index 1, returning/first-session branch). A1's session-1 orientation was clean, but it then taught the entire foundation (pixel pitch, refresh rate, brightness — with definitions, numeric thresholds, and two corrections) across ~14 turns. Violates `agent1_returning.md` lines 41 / 90 / 127 ("you do not teach", "2–5 turns"). Likely cause: over-reading movement 3's "bring today's principle alive" as "teach the principle."
- **Downstream:** (i) redundancy — A3 will re-teach the same foundation from the gameplan; (ii) runs *against* the impatient learner, who twice tried to skip ahead and got *more* teaching.
- **The fork for Scott:** (1) **bug** — tighten the principle-alive move so it stops at the read; or (2) **formalize** — if immediate-climb is good UX, move the foundation teach into A1 by design and dedupe A3. Taylor-owned product call rides on which Scott picks.

**(b) Socratic strictness vs. impatient-user annoyance — is a relaxation lever worth it?** Taylor's tension (this same day): the never-give-the-answer stance may annoy impatient learners and cost retention. Framing to carry in — this is *already* partly reconciled (Rule 1 softened 2026-05-13 to allow scaffolding + worked examples + sub-fact answers, never the learning-target answer); the research *licenses* relief (desirable difficulty only helps while struggle is **productive**). Claude's rec: **not** a global "less Socratic" toggle (guts the anti-gaming IP), but **adaptive scaffolding depth** — escalating hint concreteness + frustration detection that shortens the loop. **Check first:** is the annoyance about the *method* or bad Socratic *execution* (circular questions, re-asking answered points)? The latter is a prompt-quality fix, no dial needed.

- **Why linked:** (a) is the dial set too *strict/long* (teach + hold the learner past what they wanted); (b) is whether/how to add a *release valve*. Same underlying question: how much struggle, and who controls the depth. Sibling to items 2 + 3 above (A3 pressure-calibration / depth calibration) — the whole cluster is one pedagogy conversation about calibration and learner control.
- **Regression harness for whatever lands:** the frustrated-learner test (Rev 9, `onboarding_agent_prompt_brief_2026-04-20.md`).
- **Status: ⏳ Scott-pending** (teach-boundary is pedagogy; strictness lever is pedagogy) **+ Taylor-owned product question** on (a)'s formalize path. Full detail: `feedback_registry.md` § Agent 1 + § Rule 1 (both 2026-07-17). Todo #149 sent.

### 11. Probe on a *project spec* — Prober execution quality + Scorer fairness (2026-07-28)
**First real two-mode probe run** (Taylor, Pre-Test on a recursive-backtracking maze **assignment
spec**). Full detail + transcript: `session_feedback_2026-07-28_taylor_maze_probe.md`. **Use-case
framing for Scott:** the material is *the instructions for a project* — so the goal is "confirm the
student understands a complex assignment + knows where to get help before starting," not mastery
grading. **Strategic:** Summit's value = root-cause reasoning diagnosis; question-generation is
commodity/configurable — prompts should center on getting to the root of what's not understood.

**Prober execution (mostly bad-Socratic-*execution*, sibling to item 10(b) + items 2/3):**
- 🔴 **Made the learner sound WRONG when they were RIGHT** — the (2,3) sequence: learner correct from
  turn 1, Prober kept "correcting" ("count the characters carefully…"). *"Why is it making it sound
  like I am wrong?"* This is the highest-severity execution bug — it manufactures a false error and
  erodes trust.
- **Over-drills an established pattern** (≥3 Qs per maze dot after the mechanic was obvious → 1–2).
- **Asks trivially simple Qs when competence is already demonstrated** ("what is here?") — doesn't
  calibrate up off shown understanding.
- **Redundant / verbatim-repeated questions.**
- **Synonym pedantry** — drilled "hole" vs "space" when the concept was clearly right.
- **Instruction/recall content shouldn't get hard conceptual drilling** — the 3×5 min-size and exact
  error-message format are recall (re-referenceable in the doc), not reasoning gaps.
- **✅ KEEP:** the TA-style scaffolding (2×4→3×5 walk-through), moving on rather than over-drilling,
  and the "keep it on you" refusal — *nuance:* for the assignment-completion use case, some info is
  worth surfacing (a pure refusal may be the wrong default here).

**Scorer fairness:**
- 🔴 **Penalized the learner for the PROBE's own miss** (P5, 35/100): the Scorer's own text admits the
  probe never isolated a truly-unsolvable maze, yet scored a gap. An un-probed principle should be
  "unprobed," not "gap."
- **Recall gaps over-scored** (P7 60, P5): recall ≠ conceptual gap — should be low-stakes, especially
  for instruction material.
- **The 0–100 scale is confusing + discouraging** (35/60 read as failure to learner AND prof) —
  Taylor wants to raise whether to move to a scale matching current educational expectations (and
  possibly hide the raw score from learners).

- **Status: ⏳ Scott-pending** (Prober execution quality + Scorer fairness rules + scale). Related
  registry: `feedback_registry.md` § Probe Mode (2026-07-28). Overlaps item 8 (probe asks about
  unseen specifics) + item 10(b) (bad Socratic execution).

---

## Positive signals (keep doing)

- **2026-05-28 — A3 excelled at teaching AI-assisted coding for a junior dev.** Taylor: Summit "did a beautiful job helping me try to learn how I can write better AI-assisted code." (verify-AI-code dogfood project.) Worth pointing Scott + Reynolds to as a working example of the diagnose-AI-code use case.

---

*Started 2026-05-28 from Taylor's standalone-session feedback. Update as new pedagogy signals land.*
