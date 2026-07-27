# Spec — world-state carries forward across sessions (todo #121 W3)

**Date:** 2026-07-25 · **Author:** Taylor (contract) / Claude (writeup+build)
**Scope:** the CODE PLUMBING only — a per-project "current world state" slot that
saves at close and is delivered to Agent 2's next-session synthesis. **Agnostic:**
the slot is a free-form note; the code never interprets it or branches on the
mastery mode. The pedagogy CONTENT (what the note holds, how the next session opens
from it) is Scott's prompt work — flagged Out of Scope below.

This is a modification to an existing load-bearing flow (the session-close → memory
→ A2-synthesis carryover), so per CLAUDE.md the standalone-spec rigor is light; the
contract + failure cases live inline here.

---

## Bottom line (plain)

Every Summit session lives inside a persistent "world" (the `spine`). Today each
session opens that world FRESH — whatever happened in it last session (the artifact
built, the case position, the analogy-map) doesn't carry over, so session 2 restarts
the story ("the world doesn't survive the session boundary"). This adds a single
per-project slot that remembers the world's current state and hands it to the next
session's planner. The plumbing is agnostic — the prompts own what's in the note.

## Behavior contract (acceptance)

- **A1 (given** a project session that reaches close **when** the tutor emits a
  `world_state` note on the close signal **then** it is saved to the project's
  `world_state` slot, overwriting the prior value.
- **A2 (given** a returning session (2+) **when** Agent 2's synthesis context is
  assembled **then** the project's current `world_state` is included in that context.
- **A3 (given** a fresh project's session 1 (no world_state yet) **when** synthesis
  runs **then** the context OMITS the `world_state` key entirely (not `null`) — the
  context JSON is byte-identical to pre-W3. (Intent-check 2026-07-25: an
  unconditional `world_state: null` line is NOT byte-identical; the key is now added
  only when a value exists.)

## Failure cases

- **F1 (given** the close signal carries NO `world_state` (tutor didn't emit one —
  e.g. Scott's prompt not updated yet, or end_loop didn't fire) **when** the session
  closes **then** the slot is UNCHANGED (keeps its prior value); the session and
  scoring proceed normally. The plumbing is inert until the prompt emits a note.
- **F2 (given** the save to `world_state` fails (DB error / bad projectId) **when**
  it is attempted **then** it is swallowed (logged, not thrown) — a save failure
  NEVER blocks the close, the score, or the response. The slot keeps its prior value.
  (This is the deliberate deviation from `setProjectDecomposedSource`, which throws:
  there, a missed write causes an infinite re-decompose loop; here, a missed write
  just means the next session opens from the last-known world, which is fine.)
- **F3 (given** the read of `world_state` fails at synthesis **when** A2 context is
  built **then** it degrades to empty (fresh open), fail-soft — never blocks synthesis.
- **F4 (given** a standalone (non-project) OR a standalone-in-project
  (`bypassProjectCurriculum`) session **when** it closes **then** NO world_state is
  saved — a topic-driven side session must not overwrite the main curriculum world
  (Taylor 2026-07-25). The save is project + curriculum sessions only.
- **F5 (given** a PREMATURE / soft-failed `end_loop` (transfer_problem with no
  application_problem, or posed-in-tool-but-not-visible) that stays in `loop`
  **when** the tutor emitted a world_state on it **then** NOTHING is saved — the
  save fires ONLY from the two real-close branches (transfer-problem-posed +
  incomplete-session), never on end_loop *detection*. (Intent-check 2026-07-25.)

## Changes (code plumbing — mirror-pattern)

1. **migration 054** — `ALTER TABLE projects ADD COLUMN world_state text` (nullable;
   mirrors 053's `master_decomposed_source`; column inherits the table's grants).
2. **db.js** — `getProjectWorldState(projectId)` (fail-soft null, mirrors
   `getProjectDecomposedSource`) + `setProjectWorldState(projectId, worldState)`
   (**fail-soft — logs + returns `{updated:false}` on error, does NOT throw**).
3. **server.js** —
   a. add an OPTIONAL `world_state` string field to the `end_loop` tool schema (the
      close signal A3 already carries `application_problem`/`tier`/`brief_summary` on).
   b. in the end_loop close handler, when `endLoopInput.world_state` is a non-empty
      string AND the session is a project session, call `setProjectWorldState`
      (fire-and-forget / fail-soft).
   c. in the A2 synthesis context builder (`buildA2Context` master path), fetch +
      include `world_state` alongside `master_gameplan` / `prior_session_summaries`.
4. **tests** — db round-trip; setter fail-soft (no throw on bad projectId); context
   includes world_state when present + omits cleanly when absent.

## Out of scope — Scott's prompt work (flagged, does NOT block this plumbing)

- The tutor (A3) prompt emitting a `world_state` note on `end_loop` (what to write,
  per mastery mode — produce/apply/living-analogy/master).
- The next-session prompt (A2 and/or A3) OPENING the episode from the delivered
  world_state.
- Until those land, the plumbing saves/delivers an empty slot — harmless, inert,
  byte-identical behavior to today (A3 acceptance).

## Decisions locked

1. **Agnostic slot, not per-mode boxes** (Taylor) — free-form note; code never
   branches on the mastery token (which is also non-canonical in live data:
   `apply` vs `apply_to_live_case`, `master_the_artifact` vs `master-the-artifact`).
2. **Single overwritten value, not an append list** (Taylor) — "current state" is one
   value; a dedicated `projects.world_state` column, not a `learner_memories` row.
3. **Save-hook = the `end_loop` close signal** (Claude, plumbing choice) — A3 knows
   the world's state at close and already emits structured close data there; the code
   reads an optional field off it. Note: when end_loop doesn't fire, no capture that
   session (F1) — acceptable (fail-soft; prior value retained).
4. **Fail-soft save** (Taylor, contract) — never block the session/score on a save miss.
