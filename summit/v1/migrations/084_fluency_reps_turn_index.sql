-- =====================================================================
-- 084 — fluency_reps.turn_index: one production, one rep
-- =====================================================================
-- IN ONE LINE: give a rep the identity of the turn that produced it, so a learner
-- resending a turn whose stream died cannot bank the same production twice.
--
-- CONTEXT (shared-todo #271, filed 2026-08-11 out of the #105 audit; E-002 in the
-- Fluency Mode violation log). The drill writes reps and then saves its bookmark.
-- If the connection dies between those two writes, the bookmark never advanced --
-- so when the learner resends (and the UI invites exactly that: "Something went
-- wrong -- try sending again"), the state machine replays the SAME turn from the
-- SAME prior state and produces the SAME rep. fluency_reps is append-only with no
-- dedupe key, so it lands twice.
--
-- WHY IT MATTERS. Every consolidation curve, queue priority and provenance claim
-- reads fluency_reps. A duplicated rep silently overstates retention for that node
-- -- the learner is told they know something better than they do, and the spacing
-- schedule stops asking for it. This is the same inflation #155 fixed prompt-side,
-- arriving through a different door.
--
-- WHY A KEY IS NOW POSSIBLE AND WASN'T WHEN #271 WAS FILED
--   #271 names two candidate seams and says neither is designed. Both were framed
--   against the OLD drill, where an LLM called log_rep as a tool: a replayed turn
--   was a genuinely fresh model call with nothing stable to key on, which is why
--   the note says "prompt discipline cannot fix this one".
--
--   #283 replaced that runtime with a pure state machine (lib/fluency-drill-machine.js).
--   Its state carries a monotonic `turn`, persisted between turns, and it emits at
--   most one rep per node per turn -- "exactly one legal move per turn, over a node
--   PINNED by id". A replay re-runs a PURE function over the same prior state, so it
--   reproduces the same turn number. That is a real idempotency key, and it did not
--   exist when the todo was written.
--
-- SCHEMA-CHOICE NOTES
--   - NULLABLE, and the index is PARTIAL on `turn_index IS NOT NULL`. Two reasons.
--     Existing rows have no turn and must not be touched -- this is live learner
--     data, and #284 is already open about one bad rep in it. And two other callers
--     still write reps (lib/fluency-cards.js, the legacy LLM drill in
--     lib/fluency-drill.js); they pass no turn, stay outside the index, and keep
--     their current behavior exactly.
--   - The key is (drill_session_id, node_id, turn_index) and NOT (node_id,
--     turn_index): turn numbers restart at 0 for every drill session, so without the
--     session the index would reject a legitimate second session on the same node.
--   - drill_session_id is part of the key and is itself nullable on this table. A
--     row with a NULL session cannot be deduped -- NULLs are distinct in a unique
--     index -- which is correct: without a session there is no replay to collapse.
--   - NO CHECK on turn_index. A wrong number must be visibly wrong in a query
--     rather than a rejected write on the drill's hot path.
-- =====================================================================

ALTER TABLE public.fluency_reps
  ADD COLUMN IF NOT EXISTS turn_index integer;   -- NULL = written by a caller that has no turn

COMMENT ON COLUMN public.fluency_reps.turn_index IS
  'The drill state machine''s monotonic turn counter at the moment this rep was produced '
  '(shared-todo #271, migration 084). Together with drill_session_id + node_id it is the '
  'idempotency key that collapses a resent turn onto the row it already wrote. NULL for reps '
  'from callers with no turn concept (lib/fluency-cards.js, the pre-#283 LLM drill) and for '
  'every row written before this migration; those are excluded from the unique index.';

-- The dedupe itself. PARTIAL so pre-existing and turn-less rows are untouched.
CREATE UNIQUE INDEX IF NOT EXISTS fluency_reps_turn_dedupe_idx
  ON public.fluency_reps (drill_session_id, node_id, turn_index)
  WHERE turn_index IS NOT NULL;

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): only NEW
-- tables need grants. fluency_reps already has them and a new column inherits, so
-- there is deliberately nothing to grant here.
