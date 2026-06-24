-- =====================================================================
-- Migration 038 — Fluency scope/unlock state model (Spec B, T3–T5)
-- Date: 2026-06-24
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Collapse the fluency_nodes state model to the two orthogonal flags Spec B
--   settled on (Taylor 2026-06-24):
--     - DROP is_unlocked        — always true. A node only enters the record
--       when it was built at a clean close (Spec A / A5), so a recorded node
--       is by definition unlocked. The "can't drill un-built structure"
--       boundary is enforced by WHICH nodes exist, not by a lock flag.
--     - DROP consolidation_state — the consolidation LEVEL / strength is
--       DERIVED from rep history (T8), never stored; a stored field misleads.
--     - ADD  is_partial         — structural-completeness flag (a leaf Fluency
--       could only take so far because structure beneath it wasn't built).
--       Orthogonal to is_thin. Default false; the set/clear (upgrade) logic is
--       deferred to Scott's prompt + A2 structure (Spec B §4) — this migration
--       only lands the column.
--
-- Safe to drop columns: fluency_nodes is EMPTY (the encoding feature ships
-- behind FLUENCY_ENCODING_ENABLED, off — no rows written yet). No backfill.
--
-- GRANTs: none. Altering an existing service-role-granted table (036), not
-- creating a new one — the 2026-10-30 new-table GRANT rule does not apply.
-- =====================================================================

ALTER TABLE public.fluency_nodes DROP COLUMN IF EXISTS is_unlocked;
ALTER TABLE public.fluency_nodes DROP COLUMN IF EXISTS consolidation_state;
ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS is_partial boolean NOT NULL DEFAULT false;
