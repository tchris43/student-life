# Curriculum Designer — SPEC (Master Builder Phase 1)

**Status:** locked 2026-07-03 (Taylor authored the decisions via outline-and-fill; Claude assembled).
**Implements:** Scott's `notes/strategy/master_builder_technical_scope_2026-06-30.md` §2 (design layer), Phase 1.
**Depends on:** the locked `master_gameplan` contract — `schemas/master_gameplan.json` + `lib/master-gameplan-schema.js` (Phase 1 slice 1, shipped 2026-07-03). Phase-0 past-last-rung gate (commit `6797c41`) reads the `curriculum` this produces.

---

## WHAT

When a project is created, before any teaching happens, the learner goes through a **Design Curriculum** step: a conversation that scopes the goal, standard of mastery, number of sessions, and depth, then proposes an ordered curriculum (the session arc). The learner reviews the proposed arc, gives feedback or approves. On approval the curriculum becomes the project's master gameplan and the first teaching session begins. The learner can later **edit the curriculum text from the project page**; edits take effect for future sessions.

## WHY

Today the curriculum is built silently by the per-session teaching agent (Agent 2) as a side effect of session 1 — no human design input, no defined endpoint. That is the root of the curriculum "wander" (teaching runs past its intended arc) and of there being no notion of "done." A deliberate design step gives the learner ownership of the plan and a bounded arc the system can complete against.

## Terminology

- **User-facing:** "Design Curriculum" (the step) / "your curriculum."
- **Internal / architecture:** Master Builder — Scott's Master-Intake + Master-Architect agents (shared-todos #89).
- **master gameplan:** the persisted curriculum object (shape = `schemas/master_gameplan.json`).

---

## Acceptance criteria (Given / When / Then)

### Entry
- **AC1.** Given a new project *with* source material, When the learner opens it for the first time (no curriculum exists yet), Then the Design Curriculum step runs before any teaching session can start.
- **AC2.** Given a new project with *no* source uploaded, When opened, Then the Design Curriculum step still runs — source-less design, scoping the curriculum from the conversation alone.
- **AC3.** Given a project whose curriculum already exists, When opened, Then the learner goes to normal sessions; the designer does **not** re-run.

### Conversation + approval
- **AC4.** Given the designer has gathered enough (goal, standard of mastery, session count, depth), When ready, Then it presents a proposed curriculum (ordered session arc) to the learner.
- **AC5.** Given a proposed curriculum, When the learner gives feedback, Then it is revised and re-presented — looping until the learner approves.
- **AC6.** Given a proposed curriculum, When the learner approves, Then the curriculum is validated, persisted as the project's master gameplan, and the first teaching session begins **as session 1 of the arc**. The Design Curriculum step is itself not a teaching session and consumes no rung — teaching starts at the first curriculum unit.
- **AC6a (session accounting).** Given a project, When the system counts how many curriculum rungs have been taught — for session numbering and for the "complete" state — Then it counts only **closed teaching sessions that advance the curriculum arc**. The Design Curriculum step and any off-curriculum / standalone session in the project are excluded.
- **AC7.** Given an approved curriculum, When the learner views the project, Then they **see the approved arc** (session roadmap) — it is not hidden.

### Draft / resume
- **AC8.** Given an in-progress design conversation, When the learner sends messages, Then the in-progress proposal is saved as a draft that survives leaving the page.
- **AC9.** Given a saved, not-yet-approved draft, When the learner returns to the project, Then the designer **resumes** where it left off.
- **AC10.** Given a project with no approved curriculum yet, When the learner tries to start a teaching session, Then it is **blocked** until a curriculum is approved.

### Edit-after-start (versioning-by-edit)
- **AC11.** Given an approved curriculum, When the learner edits the curriculum text from the project page, Then the edit is validated; if it breaks dependency-completeness it is **rejected** and not saved.
- **AC12.** Given a *valid* edit, When saved, Then subsequent teaching sessions use the edited curriculum; already-closed sessions are unchanged.
- **AC13.** Given an edit that changes the number of sessions in the curriculum, When saved, Then the project's "complete" state is **recomputed** against the number of **already-closed teaching sessions (curriculum rungs, per AC6a)** — an edit that shrinks the arc below that number completes the project; one that grows it can reopen a previously-complete project.

---

## Failure cases (Given / When / Then)

- **F1.** Given the designer produces a curriculum that fails validation (orphan / mis-sequenced dependency / missing source material), When approval is attempted, Then the system retries the designer a bounded number of times; if still invalid, it surfaces an error and does **not** persist a broken curriculum or start teaching.
- **F2.** Given repeated validation failure, When the learner is affected, Then they are told the curriculum couldn't be built and can retry — they are never dropped into teaching with no/invalid curriculum.
- **F3.** Given the learner edits the curriculum into an invalid state (AC11), When they save, Then the edit is rejected with a clear reason (which unit is orphaned / mis-sequenced) and the prior valid curriculum remains in effect.
- **F4.** Given a source-less design (AC2) where the conversation lacks enough to form a valid arc, When the designer cannot produce one, Then it **asks the learner for more detail** rather than emitting an empty/invalid curriculum.
- **F5.** Given the learner abandons the design step and never returns, Then the project stays in "design not complete" (no teaching, draft preserved) — no partial curriculum leaks into teaching.

---

## Out of scope (deferred)

- **Course/template design** (one curriculum, many enrolled learners) → Phase 2.
- **Full "redesign from scratch"** re-run of the designer → deferred; edits (AC11–13) cover changes. The designer runs only at project start.
- **"Start design over"** (discard draft + restart) → deferred; resume only (AC9).
- **Concurrent design from two devices** → not handled in Phase 1 (last-write-wins).
- **Time / turn limit** on the design conversation → open-ended in Phase 1.

## Open — Scott's lane (#89)

- The turn-by-turn Master-Intake + Master-Architect conversation behavior (his prompts).
- `standard_of_mastery` field set (D3) + completion model (D4).
