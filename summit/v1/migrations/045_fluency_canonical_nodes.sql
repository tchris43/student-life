-- =====================================================================
-- Migration 045 — Fluency canonical word bank (Architect-emitted nodes)
-- Date: 2026-07-17
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Fluency Mode's drill target becomes the CANONICAL, source-derived wording
--   (the branch, e.g. "reversal of reputation", and every leaf, e.g. the word
--   "liberal" = confident/secure) rather than loose learner-generated nodes.
--   The Master-Architect decomposes and pre-writes these canonical nodes into
--   fluency_nodes at project-APPROVE time (the "word bank"); A5 later ATTACHES
--   the learner's closest production as a trace to the matching canonical node
--   (create -> attach flip). See notes/plans/fluency_word_bank_plan.md.
--
--   Reuses the existing fluency_nodes structure as-is:
--     - identity (scope_id, node_key): a branch node_key = the decomposition
--       unit_id; a leaf node_key = its leaf_key. The (scope_id, node_key) UPSERT
--       is what merges the Architect's pre-write with A5's later attach.
--     - type ('trunk'|'leaf') + parent_node_key: branches are 'trunk', leaves
--       are 'leaf' with parent_node_key = the branch's node_key. (Columns already
--       exist from migration 036; this migration only adds the canonical text.)
--
-- Schema-choice notes:
--   - All four columns are nullable / defaulted so this is purely additive: no
--     backfill, existing rows keep working (canonical_text NULL = a legacy /
--     A5-discovered node, not a word-bank node).
--   - is_canonical distinguishes an Architect-written word-bank node (true) from
--     an A5-discovered off-map node (false) — see plan failure case F1.
--   - No new GRANT: service_role already holds SELECT/INSERT/UPDATE on
--     fluency_nodes (migration 036); new columns inherit table grants.
-- =====================================================================

ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS label               text,     -- display name: branch principle name OR leaf term ("liberal")
  ADD COLUMN IF NOT EXISTS canonical_text       text,    -- drill target: branch statement ("reversal of reputation") OR leaf meaning ("confident/secure")
  ADD COLUMN IF NOT EXISTS canonical_reasoning  text,    -- branch-level low-varying reasoning (NULL for leaves)
  ADD COLUMN IF NOT EXISTS is_canonical         boolean NOT NULL DEFAULT false;  -- true = Architect-written word-bank node
