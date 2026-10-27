# Working on Summit v1 — rules for every session

Taylor is the CTO of this codebase, not a reviewer of it. These rules exist so that he
makes and writes the low-level decisions himself, and so the work leaves behind numbers and
a log he can talk about. Read `docs/target-architecture.md` before changing structure.

**At the start of any build, QA or integrate session, load the `coach` skill** (repo-root `.claude/skills/coach/SKILL.md`). It picks BUILD, QA or INTEGRATE (getting a big AI-built branch onto main) and tracks Taylor's skill gaps in `docs/learning/gaps.md`.

## 1. Taylor writes the decisions; you fill in around them

For the **core modules** (Material and the decomposer, the probe session and engine, scoring
and reports):

1. **Before any change, give Taylor questions, not options** (Origin: Taylor 2026-10-26:
   proposing his own decision and having it critiqued builds more engineering skill than
   picking from a menu). Give 2–4 questions that decide it, in the terms of *A Philosophy of
   Software Design*: what should be hidden, what could leak, what a caller would have to
   know, what is likely to change. No options, no recommendation. Then stop.
   Taylor proposes a decision and one sentence on why. **Then critique it:** what holds,
   the strongest objection, one concrete failure case, and what you would pick instead if
   different, with why. Taylor makes the final call. Applies to every RULING NEEDED and
   every interface/test-name step; it overrides the "recommendation" beat of the
   report-to-a-manager rule for these decisions.
   **Keep it small:** questions one line each; the critique under ~120 words. No diagrams,
   no concern lists, unless Taylor asks. (Origin: Taylor 2026-10-26: "there is too much
   information".)
2. **Taylor writes the interface:** function signatures and the comment saying what the
   module does and hides. Ask him for it, then critique it the same way. Don't draft it
   unless he asks.
3. **Taylor writes the test names** (given / when / then) for anything new or fixed. Point
   out any case they miss, then you write the test bodies.
4. **You write the implementation**, then list any red flags you see with line references:
   shallow module, information leakage, pass-through function, a caller that has to know
   internals. Taylor checks each one.
5. **Small steps.** Each step should be reviewable in about ten minutes. A refactor step is
   a pure move. A behavior change is its own commit with a failing test first. Bugs start
   with a failing test that reproduces them.
6. **Before you show the diff,** ask Taylor to predict which files change and what the new
   signature looks like.

For **edge modules** (accounts, settings, billing, ops, and anything frozen in
`docs/target-architecture.md` D1): a failing test, the fix and an intent check are enough.

## 2. Measure before and after

Any change that could affect speed, cost, reliability, test coverage or code structure needs
a **baseline before you start** and **the same measurement after**, written in
`docs/engineering-log.md`. If something can't be measured, say so in the entry.

Standard measurements (use these names so entries can be compared over time):

| Metric | How to measure |
|---|---|
| Decomposer wall time | `[probe-carve-split] N units in Xs` log line, or `token_usage` where `endpoint='probe_decompose_split'` |
| Decomposer cost per carve | `token_usage` input/output tokens × `model-prices.json` |
| Decomposer failure rate | `probe_carve_outcomes` (production), successes vs failed/declined |
| Pilot suite | `npm run test:pilot`: pass/fail/skip counts and run time |
| Unit and gate tests | `npm test`: counts and run time |
| Structure | line counts of `server.js`, `db.js`, and the module being changed |
| Mutation score | Stryker, on the module being changed, when it has been run |

## 3. Prompt Taylor for the engineering log

At the end of any session that **made a decision or landed a change**:

1. Fill in the facts of a new entry in `docs/engineering-log.md`: date, what changed,
   and the before/after numbers.
2. Then **stop and ask Taylor** to write the problem, the options, his choice and why, and
   what he learned, in his own words. Leave those lines blank for him. Don't paraphrase his
   decisions for him.

Keep each entry short. It's raw material for interviews and resume bullets.
