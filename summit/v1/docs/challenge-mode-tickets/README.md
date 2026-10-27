# Challenge mode tickets

## "next"
When Taylor says "next", look at the statuses and do the one next thing:
- No question sheet for the next batch yet → write it and stop.
- Sheet answered, batch not built → build it unattended (stop only for a ruling).
- Batch built, not reviewed → walk through it commit by commit (he predicts each first),
  quiz 3 questions, update statuses, then stop.
- Next item is an OWN ticket → ask him 3 design questions and wait for his sketch;
  after that: critique, write failing tests, hints only while he codes.
- Ring finished → run the checkpoint (he explains from memory; you correct and quiz).
Always say in one line what you're doing and what you need from him.


From the slip rule to "first test student on staging", then out to professors and projects. Written 2026-10-26; "Today" lines in each ticket were checked against the code that day. The design behind all of this is [`docs/challenge-mode-design-options.md`](../challenge-mode-design-options.md) (Ruling A, the mode interface, the shared evidence record).

## How to use a ticket

Each ticket is a folder with one [`README.md`](../../prototype/interview/README.md):
- **Why**: what it changes for a student or professor.
- **Today**: what the code does now, with `file:line` so you can look for yourself before deciding anything.
- **RULING NEEDED**: the decision only you can make, as a question. Propose your answer first; Claude critiques it. Claude's earlier take sits in a collapsed block underneath: open it only after you've proposed.
- **Shared setup** lives in [`SETUP.md`](SETUP.md): tools to load, the rulings query and challenge ruling ids, a code map of the probe seams, test commands, known traps. Every prompt reads it first. **When a session has to look something up that every ticket would need, add it there.**
- **Tag** (the line under the title): **OWN**, **STEER** or **DELEGATE**, explained below. It decides how deep you go on the ticket.
- **Prompt to start this ticket**: paste it into a fresh Claude Code session. It matches the tag. An OWN prompt runs the full design-and-hand-write loop. A STEER or DELEGATE prompt adds the ticket to its batch's question sheet and then builds the whole batch.

**Update a ticket's Status (in its file and in the list below) the same turn it finishes**, with the commit hash.

## Working as CTO: deep on a few, light on the rest

| Tag | What you do | Tickets |
|---|---|---|
| **OWN** | Design it and hand-write the core piece. The ticket's "You hand-write:" line names the exact function or test body, and its "Skill:" line names what it trains. | CM-08, CM-09b, CM-11b, CM-18 (CM-15d moved to STEER 2026-10-27) |
| **STEER** | Make the ruling and write the test names. It's built with its batch. | CM-04, CM-15a (done), CM-15b, CM-09a, CM-10, CM-19a, CM-13, CM-14, CM-16, CM-17a, CM-17b |
| **DELEGATE** | Claude builds it, with tests as the gate. You read a summary. | CM-15c, CM-20a, CM-20b, CM-11a, CM-17c, CM-19b, CM-22 |

CM-23 has no tag. It's the human trial.

**SHARE FROM PROTOTYPE** (CM-15c, CM-10, CM-20a, CM-20b): move the tested function out of `prototype/interview/template.html` into `lib/probe/modes/challenge/`, then have `prototype/interview/build.py` inline it, the way `policy.js` works today ([`prototype/interview/README.md`](../../prototype/interview/README.md), "Shared with v1").

## How to run a batch

A batch is a ring's STEER and DELEGATE tickets that can be built together. Start one by pasting the prompt of any ticket in it. Every ticket's prompt runs the same batch.

- **(a) The question sheet.** Claude writes one file, `docs/challenge-mode-tickets/batches/<batch>-questions.md`, with a section per ticket. Each section has at most 3 questions and never asks anything the code already answers. STEER sections end with "Test names: Taylor writes" and 3 suggested names. DELEGATE sections list the test names Claude plans, for your veto.
- **(b) You answer the whole sheet in one sitting.** Every ruling goes into the rulings ledger.
- **(c) Claude builds the whole batch unattended.** Characterization tests come first. Moves and behavior changes are separate commits. `npm run test:affected` runs as it goes and the full gate (`npm test`) runs once at the end. It stops only for something that needs a ruling, which includes the five mandatory stops and any prompt wording.
- **(d) One walkthrough of every commit, then a 3-question quiz.** DELEGATE tickets get a short summary, not a line-by-line.
- **(e) Statuses are updated** in each ticket and in the list below, with commit hashes.

**OWN tickets run on their own, between batches:**
- You sketch the design first. Claude asks questions and critiques it. It doesn't propose a design.
- You write the piece named under "You hand-write:". Claude writes the rest.
- When you're debugging, Claude gives hints, not fixes.

## Walking skeleton: build it with fake parts, then swap in real ones

Most of what's left is new code plugging into borders the refactor already pinned, so each ring starts with the **thinnest end-to-end path that runs**. Every part that isn't built yet is a fake that returns something dumb. Each later ticket **swaps one fake for the real part**. (When a change to *existing* code ripples in ways you didn't expect, use Mikado instead: try it naively, note each break, undo, fix the smallest break first.)

Every swap carries two kinds of tests:
- **The skeleton test**: one test that plays a whole interview. It never changes and has to stay green after every swap. It catches "I broke something somewhere else."
- **The part's own edge-case tests**: many small tests on just the part being swapped in. The weird cases go here, because they're cheap and a failure points at the exact line.

**Your role at each swap:**
1. Draw the boundary: what goes in, what comes out, what it hides.
2. Name the cases, especially the weird ones: "what input would make this do something stupid?"
3. Rule when a case turns into a decision.
4. Check the result: red before, green after, skeleton still walks. On OWN tickets you also write the code.

**Claude's role:** test bodies, code, running everything, and saying when a case uncovered a decision.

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

Each ring ends with a **checkpoint**. Without notes: draw what this ring added, name the rules it guarantees, and say where a bug in it would live. Claude quizzes you with 3 questions. Then you update `docs/code-map.md` yourself. Anything you can't explain, you reopen that ticket's walkthrough.

### Ring 0: the interviewer's brain
- [x] [CM-01 · Interviewer policy in the codebase (slice 1)](ring-0-interviewer-brain/01-CM-01-interviewer-policy-in-the-codebase-slice-1.md) · done 6d895b2
- [x] [CM-02 · Small slips corrected inside the chosen move (slice 2)](ring-0-interviewer-brain/02-CM-02-small-slips-corrected-inside-the-chosen-move-sli.md) · done e751b8d
- [x] [CM-21 · Mutation score on the policy](ring-0-interviewer-brain/03-CM-21-mutation-score-on-the-policy.md) · done 7933e96
- [ ] **Ring 0 checkpoint**

### Ring 1: one interview turn
Order: **CM-15d, the skeleton (STEER)** (fake writer, fake grade) → **Batch 1a** (CM-15b + CM-15c swap in the real writer and the tone check) → **Batch 1b** (CM-20a swaps the canned candidate for the scripted personas) → **Ring 1 checkpoint**. CM-04 moved to ring 3: the skeleton stamps the session `challenge` directly, so a material only needs to say it's an interview once real materials exist.

Done:
- [x] [CM-03 · Lock the mode on the session at creation](ring-1-one-interview-turn/01-CM-03-lock-the-mode-on-the-session-at-creation.md) · **done** (4f70489)
- [x] [CM-05 · Fill the gaps in the turn pins before the move](ring-1-one-interview-turn/03-CM-05-fill-the-gaps-in-the-turn-pins-before-the-move.md) · **done** (f5b0ca8)
- [x] [CM-06a · Gap-Finder owns its turn: move the body into the mode](ring-1-one-interview-turn/04-CM-06a-gap-finder-owns-its-turn-move-the-body-into-the.md) · **done** (2580e03)
- [x] [CM-06b · The engine passes structured input to the mode](ring-1-one-interview-turn/05-CM-06b-the-engine-passes-structured-input-to-the-mode.md) · **done** (7b483b4)
- [x] [CM-07 · Jev door behind the AI gateway, with a mock](ring-1-one-interview-turn/06-CM-07-jev-door-behind-the-ai-gateway-with-a-mock.md) · **done** (a572dc0)
- [x] [CM-15a · Decide: Jev answers the typed questions](ring-1-one-interview-turn/07-CM-15a-decide-jev-answers-the-typed-questions.md) · **done** (11ef683)

Own, the skeleton:
- [x] STEER · [CM-15d · Wire the turn and log every decision](ring-1-one-interview-turn/10-CM-15d-wire-the-turn-and-log-every-decision.md) · decision 9 (deferred to CM-20a) · **done** (13d8faa, 572b8d6)

Batch 1a (question sheet `batches/1a-questions.md`):
- [x] STEER · [CM-15b · Speak: the writer phrases the chosen action](ring-1-one-interview-turn/08-CM-15b-speak-the-writer-phrases-the-chosen-action.md) · **done** (13d8faa)
- [x] DELEGATE, share · [CM-15c · Tone rules enforced in code](ring-1-one-interview-turn/09-CM-15c-tone-rules-enforced-in-code.md) · **done** (13d8faa)

Batch 1b (question sheet `batches/1b-questions.md`):
- [x] DELEGATE, share · [CM-20a · On-demand eval: scripted candidates + code checks](ring-1-one-interview-turn/11-CM-20a-on-demand-eval-scripted-candidates-code-checks.md) · **done** (572b8d6, 21edfac)

- [ ] **Ring 1 checkpoint**

### Ring 2: the review
Order: **Own: CM-08** → **Batch 2a** (CM-09a + CM-19a) → **Own: CM-09b** → **Batch 2b** (CM-10 + CM-20b) → **Ring 2 checkpoint**

Own:
- [x] **OWN** · [CM-08 · Store the evidence record](ring-2-the-review/01-CM-08-store-the-evidence-record.md) · decision 4 · **done** (21edfac)

Batch 2a (question sheet `batches/2a-questions.md`):
- [x] STEER · [CM-09a · Grade per session, validate per mode](ring-2-the-review/02-CM-09a-grade-per-session-validate-per-mode.md) · **done** (already in wiring.js validatorFor (found 2026-10-27))
- [x] STEER · [CM-19a · An interview ended early is still graded](ring-2-the-review/05-CM-19a-an-interview-ended-early-is-still-graded.md) · decision 12 · **done** (21edfac)

Own:
- [x] **OWN** · [CM-09b · Shared move-by-move grader (Scott's Session Review)](ring-2-the-review/03-CM-09b-shared-move-by-move-grader-scott-s-session-revie.md) · decision 5 · **done** (21edfac)

Batch 2b (question sheet `batches/2b-questions.md`):
- [x] STEER, share · [CM-10 · Interview verdict](ring-2-the-review/04-CM-10-interview-verdict.md) · decision 6 · **done** (21edfac)
- [x] DELEGATE, share · [CM-20b · On-demand eval: judges and verdict checks](ring-2-the-review/06-CM-20b-on-demand-eval-judges-and-verdict-checks.md) · **done** (21edfac)

- [ ] **Ring 2 checkpoint**

### Ring 3: fresh problems
Order: **Batch 3a** (CM-11a) → **Own: CM-11b** → **Batch 3b** (CM-04 + CM-13 + CM-14) → **Ring 3 checkpoint**

Batch 3a (question sheet `batches/3a-questions.md`):
- [x] DELEGATE · [CM-11a · Generate an original problem on the server](ring-3-fresh-problems/01-CM-11a-generate-an-original-problem-on-the-server.md) · **done** (2d206c4)

Own:
- [x] **OWN** · [CM-11b · Verify the reference against the brute force, safely](ring-3-fresh-problems/02-CM-11b-verify-the-reference-against-the-brute-force-saf.md) · decision 7 · **done** (2097992)

Batch 3b (question sheet `batches/3b-questions.md`):
- [x] STEER · [CM-04 · The registry picks the mode from the session](ring-1-one-interview-turn/02-CM-04-the-registry-picks-the-mode-from-the-session.md) · decision 2 · moved from ring 1 (file stays in the ring 1 folder) · **done** (2d206c4 (probe_config.pedagogy))
- [x] STEER · [CM-13 · A verified problem becomes a material](ring-3-fresh-problems/03-CM-13-a-verified-problem-becomes-a-material.md) · decision 8 · **done** (2d206c4)
- [x] STEER · [CM-14 · Start a session from a generated problem](ring-3-fresh-problems/04-CM-14-start-a-session-from-a-generated-problem.md) · **done** (2d206c4)

- [ ] **Ring 3 checkpoint**

### Ring 4: the student screen
Order: **Batch 4a** (CM-16 + CM-19b + CM-17c) → **Ring 4 checkpoint**. This ring has no OWN ticket.

Batch 4a (question sheet `batches/4a-questions.md`):
- [x] STEER · [CM-16 · Student page](ring-4-the-student-screen/01-CM-16-student-page.md) · decision 10 · **done** (876bcf4)
- [x] DELEGATE · [CM-19b · Feature flag](ring-4-the-student-screen/03-CM-19b-feature-flag.md) · **done** (2d206c4, 876bcf4)
- [x] DELEGATE · [CM-17c · Student review for challenge](ring-4-the-student-screen/02-CM-17c-student-review-for-challenge.md) · **done** (876bcf4)

- [ ] **Ring 4 checkpoint**

### Ring 5: staging and first student
Order: **Batch 5a** (CM-22) → **CM-23 trial** → **Ring 5 checkpoint**. This ring has no OWN ticket.

Batch 5a (question sheet `batches/5a-questions.md`):
- [ ] DELEGATE · [CM-22 · Staging](ring-5-staging-and-first-student/01-CM-22-staging.md)

Human trial:
- [ ] [CM-23 · First test student](ring-5-staging-and-first-student/02-CM-23-first-test-student.md) · needs decision 3 answered

- [ ] **Ring 5 checkpoint**

### Ring 6: professors and projects
Order: **Batch 6a** (CM-17a + CM-17b) → **Own: CM-18** → **Ring 6 checkpoint**

Batch 6a (question sheet `batches/6a-questions.md`):
- [x] STEER · [CM-17a · Lift the privacy floors out of Gap-Finder's report](ring-6-professors-and-projects/01-CM-17a-lift-the-privacy-floors-out-of-gap-finder-s-repo.md) · **done** (1df4ef9)
- [x] STEER · [CM-17b · Professor report goes through the mode](ring-6-professors-and-projects/02-CM-17b-professor-report-goes-through-the-mode.md) · **done** (1df4ef9)

Own:
- [x] **OWN** · [CM-18 · Seed a project from the findings](ring-6-professors-and-projects/03-CM-18-seed-a-project-from-the-findings.md) · decision 11 · **done** (1df4ef9)

- [ ] **Ring 6 checkpoint**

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
