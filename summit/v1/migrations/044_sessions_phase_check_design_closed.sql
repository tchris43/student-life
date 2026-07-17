-- Migration 044: widen sessions_phase_check to allow the 'design_closed' phase
-- ============================================================
-- Master Builder Phase 1 — session-1-skip fix (shared-todo #133; spec AC6/AC6a).
-- When a design session is approved, the approve endpoint promotes the curriculum
-- and closes the design session. It previously closed to phase='closed', but the
-- design step taught NO curriculum rung. countClosedSessions (db.js) filters
-- phase='closed', so counting the design session there made the first teaching
-- session open at session_index 2 (session 1 skipped).
--
-- Fix: the design session now closes to a DISTINCT terminal phase 'design_closed'
-- (server.js approve endpoint), which the phase='closed' rung count skips. Without
-- widening the CHECK, that phase write throws:
--   "new row for relation \"sessions\" violates check constraint sessions_phase_check"
--
-- Mirrors migrations 042/043 — preserves ALL existing phases, adds only
-- 'design_closed'. Idempotent: DROP IF EXISTS then re-add. Safe to re-run.
-- ============================================================
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_phase_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_phase_check
  CHECK (phase = ANY (ARRAY[
    -- Full Summit
    'intake'::text,
    'loop'::text,
    'awaiting_close_response'::text,
    'closed'::text,
    -- Curriculum Designer (Master Builder Phase 1 — lib/curriculum-designer.js)
    'design'::text,             -- Master-Intake stage
    'design_architect'::text,   -- Master-Architect stage (added in 043)
    'design_closed'::text,      -- terminal phase for an approved design session (added in 044)
    -- Probe Mode v1 (lib/probe-chat.js)
    'probe_intake'::text,
    'probe_triage'::text,
    'probe_report'::text,
    'taste_loop'::text,
    'taste_closed'::text,
    'awaiting_conversion'::text,
    -- Probe Mode v2 (lib/probe-v2.js)
    'probe_v2_active'::text,
    'probe_v2_scoring'::text,
    'probe_v2_report'::text,
    'probe_v2_incomplete'::text
  ]));
