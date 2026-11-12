# Scott's move-by-move Session Review for projects and probes — PLAN ONLY (item 7, 2026-11-13)

Nothing is built. Scoring is a core module, so per summit/v1/CLAUDE.md you write the interface
and the test names, and each step is about 10 minutes of review.

## In plain words
The move-by-move grader already exists, but only inside challenge mode, and it is written for a
coding interview. The ticket (CM-09b) calls it "shared"; in the code it is not. The pieces that
apply Scott's review rules can be reused unchanged. The prompt, the reference sheet and the score
are interview-specific. Scott's forecast score ("mean probability × 100", "What kept you from 90")
was never brought into v1; it lives only in the prototype.

## 1. What exists (lib/probe/modes/challenge/grade.js, commit 21edfac)
- **Reusable as-is:**
  - `MOVE_KINDS` (:42-54): Scott's 11 move kinds, with weights.
  - `candidateMoves` (:93-101): one move per learner turn, paired with what it answered.
  - `shapeMoves` (:116-144): drops quotes that aren't exact, applies "a wrong claim is never green", picks at most 3 key moments, and keeps a running "standing".
  - `evidenceFrom` (:150-158): builds the evidence record (sessions.evidence, migration 112). It hard-codes mode 'challenge' at :157, and 112's status on production needs checking.
- **Not reusable:**
  - `reviewPrompt` and `factsSheet` (:85-113): interviewer/candidate wording and a coding-problem payload.
  - The Jev four-area score and `weightedVerdict` (:183-202).
- **The forecast** exists only in prototype/session-review/template.html:1432-1462. It makes one Jev call with one yes/no question per principle. Score = mean p × 100; every p < 0.8 becomes a "kept you from 90" line tied to a move. Per ruling #153 there is no Claude stand-in for Jev, so a Jev outage means no forecast.

## 2. What each path needs
**Probes (Gap-Finder).**
- Today's grading is one Sonnet `runScorer` call (lib/probe/modes/gapfinder/grading.js:219). It produces the student and professor reports plus per-principle scores.
- It has a good reference to grade against: seeds, answers and rubric.
- It lacks a principle id on each move, which the forecast and the class map need.
- First-session probes also include intake turns, which would show up as moves.
- Plug-in point: run beside the scorer, after the reports are saved, as a background job that can't fail the session.

**Projects.**
- Today's grading is one Sonnet A4 call (`scoreSession`, server.js:6147), stored in `scores.score_data`. Its gaps feed the next session.
- There's no per-turn seed or rubric, so the reference would be this session's units from the plan (canonical text and leaf elements), plus the transfer problem and the student's answer.
- Most learner turns are replies inside teaching ("ok", a guided step), so many moves would come out as process or help-given moves.
- Plug-in point: after `createScore`, in the background, saved as `score_data.move_review`. No migration needed.

## 3. Steps (about 10 minutes each; run dark first)
- **S1.** Lift the four reusable pieces into a shared module, with the mode passed in. Test: the existing challenge-grade tests pass unchanged.
- **S2.** YOU write the interface: what a path supplies (reference sheet, role words, principle list) and what it gets back. You name the test, e.g. "a move quoting text not in the turn has no span".
- **S3.** Probe reference adapter: payload becomes the reference sheet, and each move gets a principle id. Test: the reference never reaches student-facing output.
- **S4.** Probe dark run after the reports are saved, never throwing. Test: a review failure leaves the session scored and its reports unchanged.
- **S5.** Bring in the forecast: Jev questions, then the score and the "kept you from 90" lines. Test: Jev down → no forecast, review still kept.
- **S6.** Comparison script (read-only): on N real probe sessions, the current scores beside the forecast and the key moments, plus one transcript graded 3 times to check consistency. Logged in the engineering log.
- **S7.** Project adapter: this session's units as the reference, intake/indictment turns cut. Test: teaching-turn replies are classed as process, not wall.
- **S8.** Project dark run after `createScore`. Test: the A4 score is saved even when the review throws.
- **S9.** The same comparison for projects.

Only after S6, S9 and your ruling does anything become visible to a student or professor.

## 4. Cost
- **Probe:** one more Sonnet call (about $0.10–0.15) plus one Jev call, roughly doubling grading cost.
- **Project:** one more Sonnet call (about $0.15–0.20) plus one Jev call. Long sessions may hit the output cap.
- **Dark mode:** pays this on every session unless a flag or sample rate limits it.

## 5. Questions for you (no recommendation, per the core-module rule)
- **Q1.** Once it's visible, what does the forecast score replace: the probe's scores, the project's A4 score and gaps, or neither?
- **Q2.** In a project session, which learner turns count as moves? Does help the tutor just gave make a turn "recovered" or "shown with help"? (Needs Scott.)
- **Q3.** What does a caller supply, and what stays hidden? Does each path hand over its own reference sheet and role words, or does the shared module know about probes and projects?
- **Q4.** Is it acceptable that the forecast depends on Jev, with no score when Jev is down, for probes the pilot depends on? (Ruling #153; the forecast questions for projects need Scott.)

## 6. Risks
- Gap-Finder probes are short scans, about one move per principle, so the review will be thin there.
- Project transcripts are mostly teaching, so the review may say little that A4 doesn't already.
- Exact-quote checks drop paraphrases, so some spans will come back empty.
- The review prompt for probes and projects is new prompt content. It needs your approval and Scott's.
- The architecture doc says to keep the two scorers separate unless the prototype shows they should merge. This plan is that decision.
