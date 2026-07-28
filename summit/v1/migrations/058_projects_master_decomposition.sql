-- =====================================================================
-- Migration 058 — projects.master_decomposition (#195 item 5)
-- Date: 2026-07-28
-- Author: Taylor (ruling: Option A) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   #195 item 5 — "one decomposition, one owner: the Decomposer." Under the
--   decompose-split (DECOMPOSE_SPLIT_ENABLED, #187) the DECOMPOSE turn already
--   writes the teaching prose (migration 053, master_decomposed_source). Option A
--   extends that turn to ALSO emit the structured `decomposition` (the unit graph:
--   unit_id/label/depends_on + the fluency canonical_branch/leaves), so the
--   Decomposer — not the Architect — is the sole author of the decomposition.
--
--   Stored HERE as jsonb (the decomposition is a structured object, not prose).
--   Written ATOMICALLY with master_decomposed_source in one UPDATE, so the
--   decompose gate's prose-presence check is a valid proxy for "decomposed" (both
--   columns land together or neither does). At approve time the stored
--   decomposition is reassembled into master_gameplan.decomposition — the SAME
--   shape writeCanonicalFluencyNodes + A3 already read (zero reader changes).
--
--   The Architect's propose_curriculum turn NO LONGER emits decomposition under
--   the flag (a NO_PROSE_NO_DECOMP tool schema); it sequences the Decomposer's
--   units into the curriculum, and dependency-completeness (curriculum units exist
--   in decomposition, no forward deps) is validated at approve on the merged whole.
--
--   ONE row per project (derived once from the static source). Nullable:
--   source-less / pre-#195 projects have no stored decomposition; flag-off is
--   unaffected (the Architect still emits decomposition inline).
--
-- GRANTs:
--   None needed — new COLUMN on the EXISTING `projects` table (inherits the
--   table's grants; the 2026-10-30 42501 rule is about new TABLES). No RLS change.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS master_decomposition jsonb;

COMMENT ON COLUMN public.projects.master_decomposition IS
  '#195 item 5: the Decomposer''s structured decomposition (unit graph + fluency '
  'canonical_branch/leaves), written atomically with master_decomposed_source in '
  'the decompose turn and reassembled into master_gameplan.decomposition at approve. '
  'NULL for source-less / pre-#195 / flag-off projects.';
