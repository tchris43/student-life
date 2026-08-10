-- =====================================================================
-- Migration 070 — projects.master_decomposition_links (shared-todo #258)
-- Date: 2026-08-10
-- Author: Taylor (ruling: required cutover) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   #258 gives the Master-Decomposer a third product alongside the teaching prose
--   (053: master_decomposed_source) and the unit graph (058: master_decomposition):
--   the BUILD-LAYER LINKS between conceptual nodes — the connections the learner
--   produces in session. A link is never a leaf and is never drilled, so it does
--   NOT belong in the decomposition array (whose items mint fluency_nodes rows);
--   it is a sibling layer, stored here and reassembled into
--   master_gameplan.links at approve.
--
--   Written ATOMICALLY with the other two in setProjectDecomposeOutput, so the
--   decompose gate's prose-presence check stays a valid proxy for "decomposed":
--   all three columns land in one UPDATE or none do.
--
--   Stored as jsonb (an array of {from_unit_id, to_unit_id, statement}). Nullable:
--   source-less projects and every project carved before this cutover have none,
--   and the base master_gameplan schema keeps `links` OPTIONAL so those legacy
--   masters still promote. The REQUIRED check lives on the Decomposer's own
--   payload (validateDecomposePayload), not here and not at promotion.
--
--   ⚠ SHAPE ASSUMPTION (Taylor 2026-08-10): Scott filed #258 naming `links` but
--   never defined the field. {from_unit_id, to_unit_id, statement} is Taylor's
--   read; it is the open question on shared-todo #260. If Scott answers with a
--   different shape, THIS COLUMN DOES NOT CHANGE (jsonb) — only the schema's
--   `links.items` and the link invariants in checkDependencyCompleteness do.
--
-- GRANTs:
--   None needed — new COLUMN on the EXISTING `projects` table, which inherits the
--   table's grants (the 2026-10-30 42501 rule is about new TABLES). No RLS change.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS master_decomposition_links jsonb;

COMMENT ON COLUMN public.projects.master_decomposition_links IS
  'Shared-todo #258: the Master-Decomposer''s build-layer links between conceptual '
  'nodes ([{from_unit_id, to_unit_id, statement}]). Written atomically with '
  'master_decomposed_source + master_decomposition in the decompose turn and '
  'reassembled into master_gameplan.links at approve. Never drilled — a link is not '
  'a leaf and mints no fluency_nodes row. NULL for source-less / pre-#258 projects.';
