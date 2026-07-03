-- Migration 042: widen sessions_phase_check to allow the Curriculum Designer phase
-- ============================================================
-- Master Builder Phase 1 (spec: notes/specs/curriculum_designer_spec.md).
-- The design session is a normal `sessions` row carrying phase='design' — the
-- learner scopes + approves a curriculum before any teaching. Without widening
-- the CHECK, insertSessionStub/updateSession('design') throws:
--   "new row for relation \"sessions\" violates check constraint sessions_phase_check"
-- Mirrors migrations 024 + 028 (probe phases) — preserves ALL existing phases,
-- adds only 'design'.
--
-- Idempotent: DROP IF EXISTS then re-add. Safe to re-run.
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
    'design'::text,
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
