# Challenge mode tickets

From the slip rule to "first test student on staging", then out to professors and projects. Written 2026-10-26; "Today" lines in each ticket were checked against the code that day. The design behind all of this is [`docs/challenge-mode-design-options.md`](../challenge-mode-design-options.md) (Ruling A, the mode interface, the shared evidence record).

## How to use a ticket

Each ticket is a folder with one [`README.md`](../../prototype/interview/README.md):
- **Why**: what it changes for a student or professor.
- **Today**: what the code does now, with `file:line` so you can look for yourself before deciding anything.
- **RULING NEEDED**: the decision only you can make, as a question. Propose your answer first; Claude critiques it. Claude's earlier take sits in a collapsed block underneath: open it only after you've proposed.
- **Shared setup** lives in [`SETUP.md`](SETUP.md): tools to load, the rulings query and challenge ruling ids, a code map of the probe seams, test commands, known traps. Every prompt reads it first. **When a session has to look something up that every ticket would need, add it there.**
- **Prompt to start this ticket**: paste it into a fresh Claude Code session. It makes the session confirm "Today" is still true, give you questions to think about (never options), critique the ruling, interface and test names you propose, show red tests before code, and have you predict the diff before it is shown.

**Update a ticket's Status (in its file and in the list below) the same turn it finishes**, with the commit hash.

## The rings: core first, then outward

Work inside out. A ring is done before the next one starts, except where a ticket says otherwise.

| Ring | What works when it's done |
|---|---|
| **0. The interviewer's brain** | The pure policy that picks the interviewer's next move, tested and mutation-scored. |
| **1. One interview turn** | A scripted candidate can do a whole interview against mocks, on a fixed hand-written problem: Jev decides, the policy chooses, the writer speaks, every decision is logged. Proven by the on-demand eval, with no page. |
| **2. The review** | The finished interview is graded once and stored: evidence record, move-by-move review, verdict. |
| **3. Fresh problems** | Each interview gets a new, original, verified problem, stored as a material, and a session can start from it. |
| **4. The student screen** | A student can actually use it: the page, the review screen, the feature flag. |
| **5. Staging and first student** | One real candidate uses it on staging. Self-serve only: ring 6 isn't built yet. |
| **6. Professors and projects** | Interviews show up in the professor's class report, and an interview's misses seed a project. |

### Ring 0: the interviewer's brain
- [x] [CM-01 · Interviewer policy in the codebase (slice 1)](ring-0-interviewer-brain/01-CM-01-interviewer-policy-in-the-codebase-slice-1.md) · done 6d895b2
- [x] [CM-02 · Small slips corrected inside the chosen move (slice 2)](ring-0-interviewer-brain/02-CM-02-small-slips-corrected-inside-the-chosen-move-sli.md) · done e751b8d
- [x] [CM-21 · Mutation score on the policy](ring-0-interviewer-brain/03-CM-21-mutation-score-on-the-policy.md) · done 7933e96

### Ring 1: one interview turn
- [x] [CM-03 · Lock the mode on the session at creation](ring-1-one-interview-turn/01-CM-03-lock-the-mode-on-the-session-at-creation.md) · **done** (4f70489)
- [ ] [CM-04 · The registry picks the mode from the session](ring-1-one-interview-turn/02-CM-04-the-registry-picks-the-mode-from-the-session.md) · decision 2
- [x] [CM-05 · Fill the gaps in the turn pins before the move](ring-1-one-interview-turn/03-CM-05-fill-the-gaps-in-the-turn-pins-before-the-move.md) · **done** (f5b0ca8)
- [x] [CM-06a · Gap-Finder owns its turn: move the body into the mode](ring-1-one-interview-turn/04-CM-06a-gap-finder-owns-its-turn-move-the-body-into-the.md) · **done** (2580e03)
- [x] [CM-06b · The engine passes structured input to the mode](ring-1-one-interview-turn/05-CM-06b-the-engine-passes-structured-input-to-the-mode.md) · **done** (7b483b4)
- [x] [CM-07 · Jev door behind the AI gateway, with a mock](ring-1-one-interview-turn/06-CM-07-jev-door-behind-the-ai-gateway-with-a-mock.md) · **done** (a572dc0)
- [x] [CM-15a · Decide: Jev answers the typed questions](ring-1-one-interview-turn/07-CM-15a-decide-jev-answers-the-typed-questions.md) · **done** (11ef683)
- [ ] [CM-15b · Speak: the writer phrases the chosen action](ring-1-one-interview-turn/08-CM-15b-speak-the-writer-phrases-the-chosen-action.md)
- [ ] [CM-15c · Tone rules enforced in code](ring-1-one-interview-turn/09-CM-15c-tone-rules-enforced-in-code.md)
- [ ] [CM-15d · Wire the turn and log every decision](ring-1-one-interview-turn/10-CM-15d-wire-the-turn-and-log-every-decision.md) · decision 9
- [ ] [CM-20a · On-demand eval: scripted candidates + code checks](ring-1-one-interview-turn/11-CM-20a-on-demand-eval-scripted-candidates-code-checks.md)

### Ring 2: the review
- [ ] [CM-08 · Store the evidence record](ring-2-the-review/01-CM-08-store-the-evidence-record.md) · decision 4
- [ ] [CM-09a · Grade per session, validate per mode](ring-2-the-review/02-CM-09a-grade-per-session-validate-per-mode.md)
- [ ] [CM-09b · Shared move-by-move grader (Scott's Session Review)](ring-2-the-review/03-CM-09b-shared-move-by-move-grader-scott-s-session-revie.md) · decision 5
- [ ] [CM-10 · Interview verdict](ring-2-the-review/04-CM-10-interview-verdict.md) · decision 6
- [ ] [CM-19a · An interview ended early is still graded](ring-2-the-review/05-CM-19a-an-interview-ended-early-is-still-graded.md) · decision 12
- [ ] [CM-20b · On-demand eval: judges and verdict checks](ring-2-the-review/06-CM-20b-on-demand-eval-judges-and-verdict-checks.md)

### Ring 3: fresh problems
- [ ] [CM-11a · Generate an original problem on the server](ring-3-fresh-problems/01-CM-11a-generate-an-original-problem-on-the-server.md)
- [ ] [CM-11b · Verify the reference against the brute force, safely](ring-3-fresh-problems/02-CM-11b-verify-the-reference-against-the-brute-force-saf.md) · decision 7
- [ ] [CM-13 · A verified problem becomes a material](ring-3-fresh-problems/03-CM-13-a-verified-problem-becomes-a-material.md) · decision 8
- [ ] [CM-14 · Start a session from a generated problem](ring-3-fresh-problems/04-CM-14-start-a-session-from-a-generated-problem.md)

### Ring 4: the student screen
- [ ] [CM-16 · Student page](ring-4-the-student-screen/01-CM-16-student-page.md) · decision 10
- [ ] [CM-17c · Student review for challenge](ring-4-the-student-screen/02-CM-17c-student-review-for-challenge.md)
- [ ] [CM-19b · Feature flag](ring-4-the-student-screen/03-CM-19b-feature-flag.md)

### Ring 5: staging and first student
- [ ] [CM-22 · Staging](ring-5-staging-and-first-student/01-CM-22-staging.md)
- [ ] [CM-23 · First test student](ring-5-staging-and-first-student/02-CM-23-first-test-student.md) · needs decision 3 answered

### Ring 6: professors and projects
- [ ] [CM-17a · Lift the privacy floors out of Gap-Finder's report](ring-6-professors-and-projects/01-CM-17a-lift-the-privacy-floors-out-of-gap-finder-s-repo.md)
- [ ] [CM-17b · Professor report goes through the mode](ring-6-professors-and-projects/02-CM-17b-professor-report-goes-through-the-mode.md)
- [ ] [CM-18 · Seed a project from the findings](ring-6-professors-and-projects/03-CM-18-seed-a-project-from-the-findings.md) · decision 11

## What's already in place (refactor step 2, 722d4ff, 2026-10-06)

- **Engine** ([`lib/probe/engine.js`](../../lib/probe/engine.js)) owns start/resume, gates, persistence, score-once and recovery. **Gap-Finder** (`lib/probe/modes/gapfinder/`) owns prompts, grading and report shaping. The registry ([`lib/probe/modes/index.js`](../../lib/probe/modes/index.js)) is the only file that names a mode.
- **Contract tests** in `tests/contracts/` pin the borders by behavior: `probe-engine-start` (12), `probe-engine-turn` (8), `probe-engine-scoring` (12), `probe-engine-result` (6), `probe-mode-gapfinder` (9).
- **Not done:** the turn body still lives in `runTurn` ([`engine.js:974`](../../lib/probe/engine.js#L974)); the mode isn't locked on the session; grading binds Gap-Finder at boot. Ring 1's CM-03 to CM-06 finish that job.

## Decisions waiting on Taylor

| # | Ticket | Decision |
|---|---|---|
| 1 | CM-03 | When a professor changes a material's mode, do students already partway through keep the mode they started with? |
| 2 | CM-04 | Where a material says which mode it is |
| 3 | CM-07 | What Jev may receive, and whether TypeSafe's retention answer is required before a real student's messages go to it |
| 4 | CM-08 | Where the evidence record is stored |
| 5 | CM-09b | Port Scott's move-by-move grader now, or ship challenge with its own grade() first |
| 6 | CM-10 | Does "Strong hire" require every area ≥ 65? |
| 7 | CM-11b | How generated Python is run safely on the server |
| 8 | CM-13 | Who owns a self-serve problem's material, given ruling #87 |
| 9 | CM-15d | Where the per-turn decision log lives |
| 10 | CM-16 | Separate student page or a mode of `probe.html` |
| 11 | CM-18 | Should success.html's "newest session" pick include interviews? |
| 12 | CM-19a | Is an interview ended early still graded? |

<details><summary>Claude's earlier recommendations (open only after you've proposed your own)</summary>

| # | Ticket | Decision | Claude's recommendation |
|---|---|---|---|
| 1 | CM-03 | When a professor changes a material's mode, do students already partway through keep the mode they started with? | **Yes, lock it at session creation** (same pattern as `disclosed_mode`) |
| 2 | CM-04 | Where a material says which mode it is | **A new `probe_config.pedagogy` key**, so `mode` keeps meaning "Gap-Finder variant" |
| 3 | CM-07 | What Jev may receive, and whether TypeSafe's retention answer is required before a real student's messages go to it | **No names or ids; problem + transcript only. TypeSafe answered before CM-23** |
| 4 | CM-08 | Where the evidence record is stored | **New jsonb columns on `sessions`**; a reports table is a later refactor (target-architecture D3) |
| 5 | CM-09b | Port Scott's move-by-move grader now, or ship challenge with its own grade() first | **Now, as the shared grader (G4)**, without moving Gap-Finder onto it yet |
| 6 | CM-10 | Does "Strong hire" require every area ≥ 65? | **Yes** |
| 7 | CM-11b | How generated Python is run safely on the server | **A short-lived subprocess with time/memory limits, no network or filesystem** |
| 8 | CM-13 | Who owns a self-serve problem's material, given ruling #87 | **A system owner, with the student recorded as requester** |
| 9 | CM-15d | Where the per-turn decision log lives | **A jsonb array on the session** |
| 10 | CM-16 | Separate student page or a mode of `probe.html` | **Separate `challenge.html`** |
| 11 | CM-18 | Should success.html's "newest session" pick include interviews? | **No: interviews seed only with an explicit session id** |
| 12 | CM-19a | Is an interview ended early still graded? | **Yes, with a per-mode minimum** (Taylor said this in the step 1 quiz; not yet a logged ruling) |

</details>

Prompt wording (CM-09b, CM-11a, CM-15a, CM-15b) is approved by Taylor before any eval runs; it comes with those tickets.
