# Summit engineering log

One entry per decision or landed change. Claude fills in the **facts and numbers**. Taylor
writes the **problem, options, choice, why and lesson** in his own words. See `CLAUDE.md` §3.

Entry template:

```
## YYYY-MM-DD — <short name>
**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor)
**What changed:** (Claude, facts only)
**Before → after:** (Claude, numbers with how they were measured)
**Lesson:** (Taylor)
```

---

## 2026-11-17 — Students see no score number (batch C1)

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor)
**What changed:**
- Probe report (public/probe.html): dial, "NN · Band" line and the band-description headline removed; area cells say
  Gap / Shaky / Solid / Not probed; `stripScoreLines` removes the Scorer's own score phrases from the write-up.
- Project score card (public/index.html): big number, 10-dot track, "starting from NN" and reasoning toggle removed.
- Scoring, stored rows, learner payload, prof views untouched. Supersedes ruling #116 for students.
- Commits f08e8a8, 04e5e93 (staging, then production after Claude's PASS).
**Before → after:**
- Stored student reports carrying a score phrase in their prose: 24 of 74 before the strip, 3 after (all code
  content like `scores[91]`, correctly kept). Those phrases printed the RAW score.
- Verify test: red 4/6 → green 6/6; one more case added after Claude's staging FAIL, red → green 7/7.
- Structure: probe.html +~25 net lines; index.html −~30 lines.
**Lesson:** (Taylor)

---
## 2026-11-13 (PM) — New Exam 3 probe, API test driver, Session Review wired dark (batch B1–B4)

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor)
**What changed:**
- B1: new material aa458225 "CS111 Exam 3 Concepts (v2)" carved on staging and swapped in as the
  CS 111 course's only probe; 942914a1 was detached and kept. The carve ran in-process against the
  staging DB because the staging admin password isn't stored locally.
- B3: `tools/walk.js`, staging-only HTTP driver. Mints claudewalk with no password; `--dry` runs a
  local mock-AI server.
- B4 (item 7): Scott's move rules lifted into `lib/probe/move-review.js` (pure move). Shared
  `session-review.js`, plus probe and project inputs, wired after the probe report save and after the
  project score save. Unawaited, behind SESSION_REVIEW (off | dark | visible; unset = off).
  `tools/review-session.js` reviews one chosen session on demand. Migration 120 written, not run.
- Commits d3327af, 212c49a, acb0548, 64f309b, de55cf9, c95046d, c2cad98, 0af85ce (staging only).
**Before → after:**
- Carve: 470 s, 11 units. The answer-key checker could auto-run 0 of 44 keys (the source has no
  "what does this print" items). Claude checked all 44 by hand-written code and fixed 10 on staging.
- Structure: `challenge/grade.js` 218 → 150 lines. New modules: move-review 90, session-review 151,
  -probe 49, -project 54, -run 53 lines.
- Tests: challenge-grade 11/11 before and after the move. New: walk-driver 5, session-review 12,
  -probe 4, -project 4, -wiring 9. All were seen red first, and the 48 files near the changed
  surfaces pass 693/693.
- Bugs caught by tests before shipping: a reference answer could leak into the student's correction
  (label-prefixed sheet line); a project session would be graded against the wrong day's units on a
  later re-run (closed-session count without a time bound).
- Paid runs: the B1 carve (~$1, approved) and Claude's B2 walk (approved). No review was run against
  a real model.
- Not measurable yet: review quality and cost per session (S6/S9 comparison runs await approval).
**Lesson:** (Taylor)

---

## 2026-11-13 — CS 111 course batch: answer-key check, interest as stored data, checked transfer numbers

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor)
**What changed:** Promoted the 11-12 batch to prod (1dc6029) and applied the new opening
questions + take-or-leave fix to both prod templates. New `tools/check-answer-keys.js`
(CPython runs every seed/extension it can; flags self-correcting keys, two-output keys and
undefined calls; Link print forms equal). Interest kept on the course copy (migration 118) and
turned into one stored hook sentence per principle (migration 119, Haiku, staging only).
Tutor prompt: one-example tension opening; plan-supplied transfer problem wins; Linked Lists
session 2 gets 18, 6, 7, 9 in 25. Commits f2f7a65, d68db0b, bf2fd4c, a8cbf44 (staging; prod
awaits Taylor). Scott todo #386.
**Before → after:**
- Live CS 111 material (958f3109): 3 of 45 items checkable by running code before the
  programs file → 35 of 45 after; 0 wrong (2 Link keys differed only in print form, now accept both).
- Known 11-11 answer-key errors caught by the checker: 7 of 12 testable (cases 2, 6–11); 1, 3–5
  have no surviving code; 12 not mechanically detectable.
- Interest lens (staging walks, nursing major): prompt-only → principle openings with a
  nursing line ~0 of 4 (FAIL); stored hooks → 4 of 4 (PASS, 3 byte-for-byte, 1 differs in em-dash spacing).
- Tension opening examples (replay): 3 → 1 (2/2 runs). Transfer premise true (greedy loses):
  replay 2/2, staging walk PASS.
- Paid runs: replays ≈ $1.10; staging walks by Claude (chat) not metered here.
- Tests: `npm run test:verify` 350 → 369.
**Lesson:** (Taylor)

---

## 2026-10-27 — Challenge mode built end to end (rings 1–6), dark behind a flag

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor; rulings #155–#165 in the shared-todos ledger)
**What changed:** A walking skeleton for the interview turn (decide → policy → writer + tone
check → one decision-log row in probe_state), then each fake swapped for the real part: the
writer and tone check, the on-demand persona eval, Scott's move-by-move review + Jev area
scores + verdict, the evidence record, generated problems verified in a Skulpt sandbox, the
student and professor pages, the class-report section behind the shared privacy floors, and
project seeding. Commits 13d8faa → a0aa97f. Migrations 112–114 written, not applied.
**Before → after:**
- Interview length (first live eval, 4 scripted personas, before the pacing ruling): every
  interview ended in 4–6 turns; 28/29 code checks passed; ~$0.15 and 170 s per run. Not re-run
  after the pacing fix (paid run, needs Taylor's go).
- Unit and gate tests (`npm test`): ALL TIERS PASSED, 326 browser specs (was 324 before the
  challenge browser spec).
- Structure: `server.js` 12,281 → ~12,400 lines; `db.js` 8,894 → ~9,010; `lib/probe/engine.js`
  1,466 → ~1,530; new `lib/probe/modes/challenge/` ~1,200 lines.
- Post-build checks found 1 showstopper (interview messages would never save: label missing
  from messages_agent_check), 1 Gap-Finder regression-in-waiting (seeding read a column before
  its migration), and 1 pre-existing Gap-Finder bug (the lecture label).
**Lesson:** (Taylor)

## 2026-10-13 — Target architecture ruled; process reset

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor; the seven rulings and their Whys are in `docs/target-architecture.md`)
**What changed:** Ruled D1–D7 in `docs/target-architecture.md`. Added `CLAUDE.md` (Taylor
writes interfaces and test names for core modules; measure before/after; log prompt). Built a
browser prototype of the probe, report and decomposer for fast product iteration.
**Before → after (baselines recorded today, from production unless noted):**
- Codebase: `server.js` 12,280 lines, `db.js` 8,884 lines.
- Old single-call probe decomposer (`probe_decompose`, Opus 5, 9 calls, Sept 1–30): avg 322 s,
  max 661 s per call; avg 23.8K output tokens; hit the 32K output cap at least once.
- Split probe decomposer (`probe_decompose_split`, Opus 5, 144 calls since Sept 20): avg 51 s,
  max 152 s per call; avg 4.1K output tokens; about 15 calls and ~$2 per carve (estimated).
- Probe decomposer outcomes since instrumentation (`probe_carve_outcomes`, production): 7 of 8
  real attempts succeeded; the 1 failure was the Anthropic account out of credit. Two
  broken-JSON model outputs recorded in `generation_failures` (Sept 19, Sept 30).
- Test coverage gap: on staging, all 612 decomposer runs from the test suite failed validation
  and fell back to the old decomposer, so the pilot suite has never exercised the real probe
  decomposer.
**Lesson:** (Taylor)

## 2026-10-26 — Mutation score on the interviewer policy (CM-21)

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor)
**What changed:** Added `stryker-challenge-policy.json` (copy of `stryker-spike.json`,
scoped to `lib/probe/modes/challenge/policy.js` and `tests/unit/challenge-policy.test.js`).
No code or test changed. Policy rules under test: rulings #134, #137, #138, #139, #140.
**Before → after (measurement only, no after yet):**
- Mutation score: **61.19%** (164 killed / 268 mutants; 66 survived, 38 never reached by
  any test, 0 timeouts, 1 runtime error on the `module.exports` object). Score on covered
  code: 71.30%. Run time 15 s. `npx stryker run stryker-challenge-policy.json`, Stryker 10,
  tap runner; JSON report at `reports/mutation/challenge-policy.json` (git-ignored).
- Tests under measurement: 26 table cases, all green.
- Where the 104 surviving mutants sit: stage text (labels/goals/asks) 27; `nextStage`
  (skip optimize) 20, never called by any test; state the next turn reads (`listens`,
  `probes`, reset on advance, `stageTurns`, `bestRung`, `aloud`) 24; the clarify-stage
  auto-advance 13, mostly never reached; asking for the answer while stuck 9; the
  wrong-approach check (incl. `checked`) 5; the score-threshold helper `hi()` 2; asking
  for a hint after being stuck once 2; the 8-turns-per-stage limit 2.
- **After** (same day, same command): tests 26 → 45 (12 table cases, 2 `nextStage` tests,
  5 multi-turn state tests; 4 names Taylor's, the rest Claude's at his say-so). Mutation
  score **61.19% → 89.93%** (241 killed / 269; 27 survived, 0 no coverage, 1 error).
  Left surviving: 25 stage-text blanks (deliberately untested, wording not behavior) and
  2 equivalent mutants that no test can kill (`iv.bestRung != null` → `true` in
  `nextStage`; `x != null` → `true` in `hi()`, since `null >= t` is already false).
**Lesson:** (Taylor)

## 2026-10-26 — CM-03: a probe session locks its pedagogy at creation

**Problem:** if the material mode changed mid probe, the the probe mode would change too and mess with the grading.
**Options considered:** we could allow that, or lock at creation.
**Chose / why:** I chose to lock at creation so that the student gets graded on waht they expeccted (ruling #141)
**What changed:** New `sessions.pedagogy` column (migration 111, applied to staging + prod).
`mintProbeV2Session` and `convertSessionToProbeV2` stamp it (default `gapfinder`);
`getSessionMeta` reads it, NULL → `gapfinder`. The ticket named two creation paths; there
are three (the intake hand-off was missing). Nothing reads it to choose the mode until CM-04.
Commit 4f70489.
**Before → after:**
- `db.js`: 8,884 → 8,893 lines.
- New verify test `probe-mode-switches-mid-scan.test.js`: red 5/5 → green 5/5.
- Affected tests (the verify test + 46 files touching these functions): 780/780 pass, 59 s.
  Full gate and pilot suite not run (no measurement for those).
**Lesson:** (Taylor)

## 2026-10-26 — CM-06a: Gap-Finder owns its turn

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor) — ruling #146
**What changed:** The turn body (variant, prompt, sealing, counter note, tools, the model
call, the leak retry, the empty-reply retry, reading the end signal) moved out of the
engine's `runTurn` into `takeTurn` in `lib/probe/modes/gapfinder/index.js`. The engine keeps
gates, persistence, the failure row, the closing problem and scoring. The mode gets narrow
doors and a write-only `out`. Pure move, no test edits. Commit 2580e03.
**Before → after:**
- `engine.js`: 1,580 → 1,459 lines. `gapfinder/index.js`: 234 → 380.
- Mode interface the engine calls for a turn: 10 hooks → 1 (`takeTurn`).
- Border tests 105/105 before and after; `test:affected` 613/613; pilot suite 25/25 (2.5 min).
**Lesson:** (Taylor)

## 2026-10-26 — CM-06b: the engine passes structured input to the mode

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor) — rulings #149, #150, #151
**What changed:** Each mode exports `parseInput(body)`; the engine calls it before the
stream opens and answers a bad value with a 400, then hands `input: { editor, signal }` to
`takeTurn`. Typed text stays in the history only. Gap-Finder accepts both and ignores them.
Saving editor/signal with the turn is carried to CM-09a. Commit 7b483b4.
**Before → after:**
- `engine.js`: 1,459 → 1,466 lines. `gapfinder/index.js`: 380 → 402.
- Turn contract tests: 16 → 20 (4 new, seen red, now green). `test:affected` 572/572.
- Full gate: 3,766 pass, 0 fail, 2 min 45 s (no before run; before = after − 4 new tests).
**Lesson:** (Taylor)

## 2026-10-26 — CM-07: Jev door behind the AI gateway

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor) — rulings #152, #153
**What changed:** New `lib/jev.js`: `jevAsk(questions, { stage, history, problem, code })`,
re-exported by `lib/ai-gateway.js`. Only those four fields reach TypeSafe; every failure
throws `JevUnavailableError` (no Claude stand-in); mock under `TEST_MOCK_ANTHROPIC=1`.
Nothing calls it yet (CM-15a). Commit a572dc0.
**Before → after:**
- `lib/jev.js`: 0 → 126 lines. `ai-gateway.js`: 862 → 866.
- New `tests/unit/jev-door.test.js`: red 9/9 (stub) → green 9/9. Gateway border 39/39 unchanged.
- Jev latency and cost per call: not measurable yet (no caller, no pricing from TypeSafe).
  Play-test 1 baseline: ~290 ms per decision through the local server.
**Lesson:** (Taylor)

## 2026-11-11 — Course access for students (CS 111 Exam 3 Review, code RRVAY9)

**Problem:** (Taylor)
**Options considered:** (Taylor)
**Chose / why:** (Taylor)
**What changed:** The dashboard box sends a short bare code to the course join (links and
probe ids open the probe as before); enrolled courses show on home, probe first then
projects; a course copy whose student is still enrolled starts free (`lib/course-access.js`,
access_mode 'course'); free users get no "+ New project" and no access-code banner.
Commit 310b3ec, promoted to production 2026-11-11.
**Before → after:**
- `server.js` → 12477 lines (+15), `db.js` +21, new `lib/course-access.js` 32 lines.
- New tests: `course-project-paywalled.test.js` red 3/4 → 4/4; `dashboard-course-access.spec.js`
  red 5/8 → 8/8. Full gate passed on push.
- Not measured: time-to-course for a real student (the prod walk was done by Taylor).
**Lesson:** (Taylor)
