-- =====================================================================
-- Migration 072 — Fluency leaf `is_input` (the non-derivable given)
-- Date: 2026-08-11
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- =====================================================================
-- Purpose (shared-todo #266, Scott via Claude — standing item from #254/#253/#249):
--   The Master Decomposer already authors `input: true` on a leaf to mark a
--   NON-DERIVABLE GIVEN: a fact or material the learner should be TOLD, never asked
--   to mine (Scott: "never Socratically circle on something the learner can't
--   derive"). The mark has been authored since #195 item 6 and validated by the
--   master schema — but it was stored NOWHERE, so it never reached the drill, and a
--   non-derivable leaf still got a "take your best guess" cue. This column is the
--   storage home; lib/fluency-drill.js is the consumer.
--
--   TAYLOR RULED 2026-08-11: an input leaf is still DRILLED, but the drill HANDS the
--   given instead of asking the learner to produce it, and it stays in the rotation
--   for retention. The alternative considered and rejected was skipping input leaves
--   entirely: a given the learner is expected to hold still needs revisiting, and
--   the #124 generation→exposure inversion does not apply to a leaf that has nothing
--   to generate by definition.
--
-- Schema-choice notes (same additive posture as 069 `kind`):
--   - boolean, NULLABLE, no default, no backfill: existing rows keep working. NULL
--     and false both mean "derive it as usual" — today's behavior, and the safe
--     direction: a forgotten mark makes the learner derive something they could have
--     been handed (mildly annoying), never hands away a target they should have built
--     (a silent loss of the learning). Only an explicit true changes anything.
--   - The DEFAULT is applied in the drill RENDERER, not as a column default and not
--     in the db.js mapper, which passes the value through raw — so "authored false"
--     stays distinguishable from "never authored", which is the query that proves the
--     round-trip landed. Same discipline as `kind` (069) and `material_type` (046).
--   - No CHECK: the JSON-schema (schemas/master_gameplan.json, leaf `input`) is the
--     single value gate, as with kind + material_type.
--   - No new GRANT: service_role already holds the fluency_nodes grants (036); a new
--     column inherits the table's grants.
--
-- ⚠ APPLY BEFORE THE CODE DEPLOYS — db.js will send `is_input` on every canonical
--   node write, and without the column PostgREST rejects the WHOLE batch (the
--   033/047/065/066/069 silent-row-drop shape), so the word bank would stop being
--   written at project-approve time.
-- =====================================================================

ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS is_input boolean;  -- true = non-derivable given: the drill HANDS it; NULL/false = derive as usual

COMMENT ON COLUMN public.fluency_nodes.is_input IS
  'Shared-todo #266: the Decomposer''s `input: true` mark — a non-derivable given the '
  'learner is TOLD, never asked to mine. The drill hands it and keeps it in rotation '
  'for retention. NULL/false = derive as usual (legacy + unmarked leaves).';
