# Rings 2–6 — every decision the rest of the build needs (2026-10-27)

One sitting. Each line is a fork with Claude's recommendation (→). Answer "all recs" or name the ones you change.
⛔ = on the must-stop list (grading, privacy, session state, auth/paywall, prompt content).

## Pacing (found by the first live eval: interviews end in 4–6 turns)
1. ⛔ **Stage pacing.** Jev scores almost every message "committed" (0.85–0.99), so each stage lasts one message.
   → A stage needs **at least 2 student messages** before `advance` (unless the student asks to move on); **Approach is never skipped** — an approach mentioned while clarifying moves to Approach and asks the rung check there; **no close until the editor has code** (or the student asks to end).
2. **The R1 check** fails when a committed student asks for a hint and gets one. → Count a requested hint as a valid answer to a commit. (Check fix, not behavior.)

## Ring 2 — the review
3. ⛔ **Grader prompt (CM-09b).** → Port the prototype's `scoreInterview` prompt **word for word** (`prototype/interview/template.html:544-549`), including its rules ("a false claim is never carried", process messages never held against them). Same post-processing: quotes must be exact substrings, a wrong claim is never green, up to 3 key moments.
4. ⛔ **Area scores come from Jev (CM-09b).** The prototype sends Jev the reference solution + transcript and asks the four area questions. → Keep it, inside #152's four fields (`problem` carries the reference; `history` the transcript). **If Jev is down during grading, the grade throws and the scoring retry/sweep recovers it** — never a verdict without area scores.
5. ⛔ **Hint penalty.** Prototype: problem-solving × max(0.5, 1 − 0.12 × hints). → Keep.
6. **Evidence items from moves.** → Each `wrong_turn`/`unsure`/`slip`/`label_only`/`wall` move becomes a `missed` item, a self-corrected one `shown_with_help`, everything owned/held `shown`; all lane `syllabus`.

## Ring 3 — fresh problems
7. ⛔ **Generator prompt (CM-11a).** → Port `genPrompt` word for word (`template.html:277-295`), same difficulty text and 14 focus topics, 3 tries.
8. ⛔ **Running generated Python safely (CM-11b, decision 7).** → **Skulpt** (the same in-JS Python the prototype verifies with) inside a Node **worker thread** with a time limit, killed at the limit. No real filesystem, sockets or processes exist inside it by construction. Vendored with its MIT notice + a `THIRD-PARTY.md` row.
9. **Who owns a self-serve problem's material (CM-13, decision 8).** → The student who generated it; one material per generation; **returning opens their own interview/report, never a fresh attempt** (the owner-preview rule #87 applies to professors' materials only, keyed off `pedagogy='challenge'`).
10. **Material key (CM-04).** → `probe_config.pedagogy` = `'challenge'`; `probe_config.mode` keeps meaning the variant.
11. ⛔ **Who may start one (CM-14).** → Any signed-in student, **terms + consent gates as usual (#103)**, **free** (no credits) while flag-gated, max **5 generated problems per student per day**.

## Ring 4 — the student screen
12. **Page (CM-16, decision 10).** → A separate `public/challenge.html` (problem panel + chat + editor, from the prototype's layout), reusing `summit-ui.css`.
13. ⛔ **Flag (CM-19b).** → `CHALLENGE_MODE_ENABLED`, default off everywhere; off = the start route 404s and the page says it isn't available.

## Ring 5 — staging
14. **Deploy.** → Push to `main` (staging), apply migration 112 to staging AND prod, set `TYPESAFE_API_KEY` on Render staging (prod later), flag ON on staging only. **Nothing promoted to production.**

## Ring 6 — professors and projects
15. ⛔ **What a professor sees of interviews (CM-17b).** → Same floors as Gap-Finder (consent filter, 5-student minimum) lifted into a shared module; the interview section shows only the **verdict count and area averages** — never a transcript, move, or quote.
16. **Project seeding (CM-18, decision 11).** → An interview is seeded **only by explicit session id** (from its review's button), never picked as "newest"; only `missed` and `shown_with_help` items carry over (#136).

## What still needs you after the build (can't be done by Claude)
- CM-22: you play one interview on staging. CM-23: the first test student.
