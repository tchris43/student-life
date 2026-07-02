-- Migration 042 — Probe v2 numeric scoring (master-spec AC7)
-- ============================================================
-- Spec: notes/specs/probe_master_spec.md (AC7) · Plan: notes/plans/probe_master_plan.md §2.2
--
-- The Scorer now emits a 0-100 SCORE per PROBED principle (replacing the categorical
-- solid/gap/not_probed) plus an overall lecture_score rollup. This migration adds the
-- lecture-score column. The per-principle scores keep reusing the existing
-- sessions.probe_principle_gaps jsonb column (migration 030); only its CONTENT reshapes
-- from [{principle_id, status}] to [{principle_id, score}] — no DDL for a jsonb reshape.
--
-- Additive + backward-compatible. Pre-migration rows keep their old {status} shape;
-- shapeProfReport's mean aggregate skips entries that have no numeric score, so a mixed
-- old/new cohort never breaks. Apply via Supabase Dashboard SQL Editor (MCP read-only).

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS probe_lecture_score int
    CHECK (probe_lecture_score IS NULL OR (probe_lecture_score BETWEEN 0 AND 100));

-- Existing service_role GRANT on public.sessions covers the new column.
