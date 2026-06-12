-- Migration 030 — Probe v2 professor-facing reports
-- ============================================================
-- Spec: notes/specs/probe_prof_read_spec.md · Plan: notes/plans/probe_prof_read_plan.md
--
-- Adds the prof's chosen report level (per material), the disclosure level LOCKED
-- on each session at probe start (the privacy invariant — written once, never
-- updated, so a later level change can't retroactively expose undisclosed gaps),
-- and the structured per-concept gap result the Scorer emits (feeds the class gap map).
--
-- Additive + backward-compatible. Apply via Supabase Dashboard SQL Editor (MCP read-only).

-- 1. probe_materials: the prof's report level. DEFAULT 'none' is the intentional
--    privacy-safe default (an absent reportMode at configure = no reports).
ALTER TABLE public.probe_materials
  ADD COLUMN IF NOT EXISTS report_mode text NOT NULL DEFAULT 'none'
    CHECK (report_mode IN ('none', 'completion', 'aggregate_gaps', 'named_gaps'));

-- 2. sessions: the disclosure LOCKED at probe start + the structured gap result.
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS disclosed_mode       text,   -- locked at mint; NULL = non-probe-v2
  ADD COLUMN IF NOT EXISTS probe_principle_gaps jsonb;  -- [{principle_id, status}] from the Scorer

ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_disclosed_mode_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_disclosed_mode_check
  CHECK (disclosed_mode IS NULL OR disclosed_mode IN ('none', 'completion', 'aggregate_gaps', 'named_gaps'));

-- Existing service_role GRANTs on probe_materials + sessions cover the new columns.
