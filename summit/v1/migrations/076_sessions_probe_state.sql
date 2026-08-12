-- =====================================================================
-- Migration 076 — sessions.probe_state (per-principle probe counter)
-- Date: 2026-08-12
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- =====================================================================
-- Purpose (feedback id 47 — over-probing):
--   The Gap-Finder asks 3, 4, 5 questions on a principle the learner already
--   answered. Measured in session probe-v2-2e2ad492 (2026-08-12): 49 agent turns,
--   four consecutive probes on one principle, and Taylor's reaction to three of
--   them was "I feel like I already answered this" / "it wanted me to explain
--   more than it asked" / "I was technically wrong on this. So it should have
--   just moved on".
--
--   The prompt's cap was the soft quantifier "a few exchanges per principle at
--   most" — feedback 47's systemic note: any budget that matters gets an integer,
--   never an adjective. But an integer alone does not help, because NOTHING
--   COUNTS. The model has to track how many questions it has asked about the
--   current principle across a 98-message transcript, which is bookkeeping, not
--   judgment — the one thing code does trivially and a model does badly.
--
--   So: the Gap-Finder now emits a `probe_meta` tool call per turn carrying
--   { principle_id, probe_type }, and this column holds the running count the
--   runtime derives from it. The count is fed back into the next turn's context.
--
--   NOT in this migration: forcing the close at the cap. Taylor ruled 2026-08-12
--   that this change only COUNTS AND TELLS; forcing is a separate step to be
--   measured against this one. That ordering is deliberate — variant F showed a
--   perfect classifier changes nothing while the model still holds a free-text
--   turn, so "does telling it work?" has to be answered before "does forcing it".
--
-- Schema-choice notes:
--   - jsonb, NULLABLE, no default, no backfill. NULL = a session that started
--     before this shipped, or one where the model has not yet declared a
--     principle. Readers treat NULL and a missing principle identically: no
--     count is asserted. Additive posture, same as 069/072.
--   - Shape: {"principle_id": "P4", "probes": 2, "updated_at": "..."} — ONE
--     principle, not a map. The scan is linear: it probes one principle at a
--     time and moves on, so a per-principle history would be storing something
--     nothing reads. The Scorer already receives per-principle results via
--     probe_principle_gaps.
--   - AUDIT: an ABSENT probe_meta must never be written as an empty object. The
--     runtime records absence as "same principle as the previous turn", which
--     makes the counter rise and the cap arrive SOONER. A silent {} would read as
--     "a new principle was declared" and reset the count to zero — turning a
--     missing tool call into unlimited probing, i.e. exactly the bug this exists
--     to fix, made invisible. Wrong in the safe direction, on purpose.
--   - No CHECK constraint: the tool's input_schema is the value gate (enum on
--     probe_type), matching how kind/material_type/is_input are handled.
--   - No new GRANT: service_role already holds the sessions grants; a new column
--     inherits the table's grants.
--
-- ⚠ APPLY BEFORE THE CODE DEPLOYS. db.js will send `probe_state` on the session
--   update; without the column PostgREST rejects the WHOLE update (the
--   033/047/065/066/069 silent-row-drop shape), which on this path would mean
--   probe turns stop persisting.
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_state jsonb;  -- {principle_id, probes, updated_at} — per-principle probe counter (feedback 47)

COMMENT ON COLUMN public.sessions.probe_state IS
  'Feedback 47 (over-probing): running count of probes on the CURRENT principle, '
  'derived from the Gap-Finder''s probe_meta tool call. Shape '
  '{"principle_id","probes","updated_at"}. NULL = pre-migration session or no '
  'principle declared yet. An absent probe_meta is treated as the SAME principle '
  '(count rises); it is never written as an empty object, which would reset the '
  'counter and silently restore unlimited probing.';
