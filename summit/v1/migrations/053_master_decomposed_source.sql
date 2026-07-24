-- =====================================================================
-- Migration 053 — projects.master_decomposed_source (todo #158)
-- Date: 2026-07-23
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Structural fix for #158: the Master-Architect used to emit the whole
--   decomposed_source_material (the source re-written for teaching — big prose)
--   INLINE inside the propose_curriculum tool call, alongside the small
--   curriculum. On a large source that single tool JSON exceeds the output cap
--   and truncates → the proposal is never emitted. We split the prose out: the
--   architect writes it in its OWN streamed decompose turn and stores it HERE,
--   then proposes the small curriculum. At approve time the stored prose is
--   reassembled into projects.master_gameplan, so A3 and every downstream reader
--   see the exact same gameplan shape as before (zero reader changes).
--
--   ONE row per project (the decomposition is derived once from the project's
--   static source). Nullable: source-less projects and pre-#158 projects have no
--   stored prose; approve fails LOUD (409 promotion) rather than promoting a
--   master with an empty teaching text — A3 breaks on empty decomposed_source.
--
-- GRANTs:
--   None needed — this is a new COLUMN on the EXISTING `projects` table, which
--   already carries its column/table GRANTs (the 2026-10-30 rule is about new
--   TABLES returning 42501; a column inherits the table's grants). No RLS change.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS master_decomposed_source text;

COMMENT ON COLUMN public.projects.master_decomposed_source IS
  'Todo #158: the Master-Architect''s decomposed_source_material (teaching prose), '
  'written in its own decompose turn and reassembled into master_gameplan at approve. '
  'NULL for source-less / pre-#158 projects.';
