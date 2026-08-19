-- =====================================================================
-- 082 — sessions.fluency_drill_state: the deterministic drill's turn state
-- =====================================================================
-- IN ONE LINE: gives the rebuilt Fluency drill (shared-todo #283) somewhere to
-- keep "which node is pinned and what is owed" between turns, now that the loop
-- is a state machine instead of a conversation the model re-reads each time.
--
-- CONTEXT
--   Scott's 2026-08-18 rulings move the intelligence out of the live drill and up
--   to mint time: the live loop becomes a deterministic state machine over the
--   authored answer key (lib/fluency-drill-machine.js), and grading becomes a
--   normalized exact-match (lib/fluency-grader.js). The old loop carried its state
--   implicitly, in the transcript the model re-read every turn — which is exactly
--   how a node's answer got graded against a different node's canonical (V-010).
--   An explicit pinned node id, stored server-side, makes that unrepresentable.
--
-- WHAT IS IN THE BLOB
--   { turn, state, pinned, pending, banked, served }
--     turn    — monotonic learner-turn counter; drives cue rotation and due-ness
--     state   — idle | asked | revealed | done
--     pinned  — the fluency_nodes.id the current ask belongs to (THE binding)
--     pending — { [nodeId]: { requeueAt, missCount } }, the near-term re-queue
--     banked  — node ids that reached a clean unaided pull this session
--     served  — node ids already asked once this session
--
-- WHY jsonb AND NOT COLUMNS
--   Scott explicitly left the near-term re-queue gap and the spacing intervals to
--   Taylor's defaults, to be tuned later. A tuning change that needs a migration
--   is a tuning change that will not happen. The blob is per-session scratch that
--   nothing else reads or joins on; the DURABLE record of what the learner did is
--   fluency_reps, which is unchanged and stays the source of truth for strength.
--
-- SCHEMA-CHOICE NOTES
--   - NULLABLE, no default, no backfill. NULL = a drill that started before this
--     shipped, or the flag is off. The machine's hydrate() folds NULL, a partial
--     blob, and a corrupt blob to the same fresh-session start, so a missing or
--     stale value costs at most one re-asked node — never an error.
--   - No CHECK on `state`. hydrate() already rejects an unknown value by falling
--     back to idle; a bad value should degrade quietly, never fail a write mid-drill
--     (same posture as 075/078/079/080).
--   - No new GRANT: service_role already holds the sessions grants and a new column
--     inherits the table's.
--
-- FAIL-SOFT ORDERING — this can deploy in either order relative to the code.
--   setFluencyDrillState swallows its own errors, so a missing column means the
--   drill restarts from turn 0 on the next message rather than 500ing. It is the
--   080 shape, deliberately NOT the 078 shape.
--
--   ⚠ But do apply it: WITHOUT the column the drill has no memory between turns
--   and will re-ask the first node forever. Fail-soft here means "does not crash",
--   not "works".
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS fluency_drill_state jsonb;  -- {turn,state,pinned,pending,banked,served} (082)

COMMENT ON COLUMN public.sessions.fluency_drill_state IS
  'Deterministic Fluency drill turn state (shared-todo #283, migration 082): '
  '{turn, state, pinned, pending, banked, served}. Per-session scratch for the '
  'state machine in lib/fluency-drill-machine.js — `pinned` is the fluency_nodes.id '
  'the current ask is bound to, which is what makes the V-010 node cross-wire '
  'unrepresentable. NOT a record of learner performance: fluency_reps remains the '
  'durable ledger. NULL = pre-082 drill, flag off, or a fresh session.';
