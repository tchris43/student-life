-- =====================================================================
-- Migration 060 — fluency_nodes.ignored (Card Mode item 1, plan:
-- notes/plans/fluency_card_mode_plan.md)
-- Date: 2026-07-29
-- Author: Taylor (design ruling) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Per-node learner "Ignore" for Fluency Mode (first live drill feedback,
--   2026-07-28): a node the learner marks as not worth drilling is permanently
--   excluded from ALL Fluency selection surfaces (card deck, drill context,
--   speed round, cross-project plan) and the session denominator shrinks.
--
--   SELECTION-ONLY exclusion: A5's encoding attach still sees ignored nodes
--   (ignore = "don't drill me", NOT "stop recording what I build") — the
--   attach read passes includeIgnored:true. Un-ignore has no UI in v1
--   (admin/DB flip only).
--
-- GRANTs:
--   None needed — new COLUMN on the EXISTING fluency_nodes table; a column
--   inherits the table's grants (the 2026-10-30 rule is about new TABLES).
--   No RLS change.
-- =====================================================================

ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS ignored boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.fluency_nodes.ignored IS
  'Card Mode (2026-07-29): learner marked this node not-worth-drilling. Excluded '
  'from all Fluency SELECTION reads (default filter in listFluencyNodes / '
  'listFluencyScopesForUser); encoding attach still sees it (includeIgnored:true).';
