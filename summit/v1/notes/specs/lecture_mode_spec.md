# Lecture Mode — behavior spec

**Date:** 2026-08-17
**Status:** ⬜ Spec agreed in chat, build not started
**Authored by:** Taylor ruled every WHAT decision below in conversation on 2026-08-17.
Items marked **[Claude-filled]** are Claude's, surfaced for override, not Taylor's intent.

---

## WHY

Reynolds teaches intro CS and CS 391 this fall. The wide interview-prep scan is a
one-time, whole-subject diagnostic — it does not fit a course that meets three times a
week. Lecture Mode is the per-lecture shape: a learner arrives at a lecture already
knowing which part of it they are least equipped for, and the professor learns that the
class did the work.

**The stakes.** This is the shape that could apply to any lecture course, not just CS —
so it is the difference between a product that fits one class and one that fits a
department. It is also the cheaper half to be wrong about: a bad wide scan wastes one
session, a bad per-lecture loop wastes three a week for a semester.

**What it is NOT.** Not a revenue product. Per `two-products-one-engine` in the shared
wiki, the interview frame is what converts; this earns usage, habit, and evidence.

---

## WHAT

### Inputs
- One lecture's source material, uploaded by the professor (same upload path as today).
- The learner's answers during the probe.
- Nothing else. No prior-session state, no course-level material, no syllabus. (Those
  are named as later work in `two-products-one-engine`; they are out of scope here.)

### Outputs / effects
- **To the learner:** an annotated outline of the lecture.
- **To the professor:** that the learner completed it. Nothing else — not scores, not
  gaps, not answers.
- **Durable:** the probe session and its outline, stored the same way probe sessions are
  stored today.

### The flow
1. Professor uploads one lecture's material and publishes it.
2. A **copied** decomposer carves it and, in addition to today's principle hierarchy,
   names what the material **assumes the reader already knows**.
3. Learner opens the material. A probe runs over that assumed-knowledge set.
4. Learner receives the annotated outline.

### Out of scope for v1 — named so scope drift is visible
Post-lecture probe · routing gaps into a course or into Fluency · accumulating across
lectures · any professor-facing view beyond completion · syllabus or course-level
material as a prerequisite source.

---

## Acceptance criteria

**A1 — the annotated outline.**
GIVEN a published lecture material and a learner who has completed the probe,
WHEN the outline is produced,
THEN it contains one bullet for **every** topic in the lecture's principle hierarchy,
AND a learning objective appears **only** on topics where the learner showed a gap.

*Rationale (Taylor, 2026-08-17): an outline built only from gaps is three bullets in the
middle of a fifty-minute lecture. The bullets are the territory; the objectives are the
emphasis.*

**A2 — objectives are capped. [Claude-filled: the cap is 3]**
GIVEN a learner with gaps on more than three topics,
WHEN the outline is produced,
THEN at most three learning objectives appear.
*A study aid with eight objectives is a wall, not an aid.*

**A3 — a learner with no gaps still gets the whole outline. [Claude-filled]**
GIVEN a learner who showed no gaps,
WHEN the outline is produced,
THEN every topic bullet is present and no objectives appear — NOT an empty outline.

**A4 — the professor sees completion and nothing else.**
GIVEN a learner who completed a lecture probe,
WHEN the professor views their course,
THEN they can see that this learner completed it,
AND they cannot see the learner's score, gaps, objectives, or answers.

*Implementation note, REVISED 2026-08-27. This used to say "set the material's
`report_mode` to `completion`". **A professor can no longer set a level at all** — every
professor material is pinned to the top of the ladder and `/configure` ignores any level a
client sends, because him setting one on students' behalf is trigger (d) in the pilot
understanding §2. So A4 is no longer achieved by configuring a ceiling; it is the state a
learner is ALREADY in until they choose otherwise, since completion is the floor and
silence is never agreement. Lecture Mode therefore needs **no disclosure work at all** to
satisfy A4 — which is a simplification, not a gap. It still adds no new disclosure level
and must not. If Lecture Mode ever needs to FORCE completion-only regardless of what the
learner chooses, that is a new ceiling on a student's own decision and has to be ruled on
as a consent change, not implemented as a config default.*

**A5 — the learner is told before they start.**
GIVEN a lecture probe with anything visible to the professor,
WHEN the learner reaches the start screen,
THEN they are shown the disclosure notice **before the Begin button, not during the scan**,
AND they must answer how they appear on the professor's list — a name, or anonymous —
before Begin opens,
AND the level is locked at probe start and never updated for that session.

*Revised 2026-08-27: "the notice for that level" is gone with the per-level copy. There is
ONE notice now (`DISCLOSURE_NOTICE`), it states the floor, and the rungs are described
where they are actually chosen — on the report screen, after the scan.*

**A6 — probe length follows the material. [Claude-filled]**
GIVEN a lecture whose assumed-knowledge set has N entries,
WHEN the probe runs,
THEN its length is driven by N — there is no separate configured length for Lecture Mode.
*Rationale: a second number would drift against the existing 3–8 clamp.*

**A7 — the shared path is untouched.**
GIVEN Lecture Mode is built and deployed,
WHEN an existing gapfinder or prober material is opened,
THEN its behavior is byte-for-byte what it was before,
AND `agent_decomposer.md` and the shared `DECOMPOSE_TOOL` are unmodified.

*Rationale (Taylor, 2026-08-17): migration 078 records the Scorer emitting `gap_classes`
unprompted, off a tool schema's field description alone. Adding a field to a shared tool
schema demonstrably changes behavior in modes that were supposed to ignore it. Hence a
copy, not a parameter.*

**A8 — Lecture Mode ships dark.**
GIVEN the feature flag is off,
WHEN any user uses Summit,
THEN Lecture Mode is unreachable and nothing about existing behavior differs.

---

## Failure cases

**F1 — the material assumes nothing.**
GIVEN a lecture whose assumed-knowledge set is empty (intro CS week one is the normal
case, not an edge case),
WHEN a learner opens it,
THEN **no probe runs** and the learner is handed the plain, unannotated outline.
*(Taylor, 2026-08-17. Explicitly NOT falling back to probing the day's own foundational
roots — that tests content the learner has not seen yet, which is the failure the whole
prerequisite design exists to avoid.)*

**F2 — the material assumes nearly everything (a review lecture).**
GIVEN a lecture whose assumed-knowledge set exceeds the wide-scan ceiling,
WHEN a learner opens it,
THEN it runs as a **wide scan**, before and after the lecture.

*(Taylor, 2026-08-17.) This deliberately collapses a special case: a review lecture is
not a broken prerequisite probe, it is a wide scan by definition — so the wide scan is
what Lecture Mode becomes when the assumed set gets large, not a separate product.*
**[Claude-filled: the threshold is the existing 3–8 clamp's ceiling]** — reusing the
number that exists rather than inventing a second one.

⚠️ **Two consequences of F2, recorded so they are not discovered in Reynolds' class:**
- The "~2-minute pre-class check" framing that settled the anti-homework objection does
  **not** hold for a review lecture. Acceptable if review lectures are a few times a
  semester; a real problem if they are not.
- A pre + post wide scan puts that one session near **$0.80** rather than $0.23
  (measured baseline: `note-2026-08-17-probe-cost-measured` in the shared wiki).

**F3 — the decompose fails. [Claude-filled]**
GIVEN the copied decomposer errors or returns no usable hierarchy,
WHEN the professor publishes,
THEN the material does **not** publish,
AND no learner is shown a skeleton with nothing behind it.
*Mirrors the decompose gate shipped in migration 075 (#263).*

**F4 — the learner abandons mid-probe. [Claude-filled]**
GIVEN a learner who starts a lecture probe and leaves,
WHEN the professor views completion,
THEN that learner does not read as complete.

**F5 — Pre-Test is hidden, not deleted.**
GIVEN Pre-Test has been removed from the professor and student UIs,
WHEN the one existing published Pre-Test material is opened,
THEN it still runs exactly as before.
*(Taylor, 2026-08-17: hide, don't remove. One published material uses it; 22 materials
carry `mode: null` and depend on the default branch staying intact.)*

---

## The honest floor

- **Nothing here has been observed.** No learner has used Lecture Mode, no professor has
  seen its completion view, and the annotated-outline format has never been in front of
  anyone. This is a design, not a finding.
- **The assumed-knowledge list is only as good as one document.** A concept assumed from
  three weeks earlier and never mentioned in today's file cannot appear in it. The fixes
  (course-level decomposition, or a syllabus uploaded once as a spine) are out of scope
  and unbuilt.
- **A2's cap of 3, F2's threshold, and A6's length rule are Claude's**, not Taylor's
  intent. If the outline feels thin or the review-lecture threshold fires at the wrong
  size, those are the three numbers to move first.
