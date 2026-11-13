# Item 7 — Session Review wording for approval (2026-11-13)

All four pieces are new prompt content. None of it is live: nothing calls the review yet.
It goes live only after you approve this and rule on the cost (see the end).

**Technique:** reuse of a tested prompt (prompt_engineering_source.md, "reuse what already
works"), with structured output through a forced tool. Piece 1 is the challenge grader's
rules (Scott's prototype, ruling #164), which already grade real interviews. Only the
interview words change: "INTERVIEWER/CANDIDATE" becomes the caller's role words, and one
field is new (`principle_id`). The alternative was writing a fresh prompt per path. It
loses because the move rules would drift apart across three copies.

---

## Piece 1 — the review prompt (shared; lib/probe/session-review.js `reviewPrompt`)

> {instructions} Grade against the REFERENCE, not your priors.
>
> REFERENCE (for your judgement only — never quote it to the learner):
> {reference sheet}
>
> PRINCIPLES:
> - u1: {label} …
>
> TRANSCRIPT ({LEARNER} turns numbered):
> {ASKER}: … / [m1] {LEARNER}: …
>
> For each [mN]: "principle_id" = the one principle it is about, or "" if it touches none; "kind" = owned | held |
> recovered | honest_stop | label_only | slip | unsure | wrong_turn | wall | clarify | process; "spans" = EXACT
> substrings tagged carried | standing_in | hedge; "verdict" = one plain line; "heard" = [{"quote": EXACT substring,
> "note", "good"}]; "correction_title" (wrong_turn, unsure: the truth in at most 12 words); "true" = the correct answer
> with one tiny concrete example (wrong_turn, unsure, slip, label_only, wall), written in your own words, never copied
> from the reference; "matters"; "self_corrected".
>
> RULES: A false claim is never carried. A hedged wrong claim is unsure, never wrong_turn. A message only about the
> flow is process. Quote exactly.

**Differences from the challenge prompt:** the interview-specific asks (did_well, work_on, the four areas) are gone.
`principle_id` is new. "Never copied from the reference" is new, and a code filter backs it up.

## Piece 2 — probe instructions ({instructions} for probes)

> You grade a placement probe: a short scan where the prober asks one or two questions per principle.

Roles: PROBER / STUDENT.

## Piece 3 — project instructions ({instructions} for projects)

> You grade one teaching session of a course: the tutor teaches, asks, and closes with a transfer problem.

Roles: TUTOR / STUDENT.

## Piece 4 — the Jev forecast question (one per principle)

> Will this learner apply "{principle label}" correctly on a new problem?
> What they said about it:
> [m2] Wrong turn: "Deepest labels first, I am sure."

Score = round(mean p × 100). Every p < 0.8 becomes a "kept you from 90" line, as in Scott's prototype.

---

## After you approve the wording: one cost ruling

Your Q4 ruling makes the review run dark by default. Once it's wired in (S4 for probes, S8 for projects), every
staging probe or project session pays one more Sonnet call plus one Jev call, about $0.10–0.20 each. The comparison
runs on real sessions (S6, S9) are paid too.
