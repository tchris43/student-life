-- Migration 043: widen sessions_phase_check to allow the Master-Architect phase
-- ============================================================
-- Master Builder Phase 1 — the design session is split into two model calls
-- (spec: notes/specs/curriculum_designer_spec.md; plan: notes/plans/curriculum_designer_plan.md).
--   phase='design'            → Master-Intake  (elicitation; calls intake_complete)
--   phase='design_architect'  → Master-Architect (proposes the curriculum; NEW)
-- On intake_complete the engine flips the design session from 'design' to
-- 'design_architect'; the draft curriculum + approve/edit now live on the
-- architect-phase row. Without widening the CHECK, that phase flip throws:
--   "new row for relation \"sessions\" violates check constraint sessions_phase_check"
-- Mirrors migration 042 — preserves ALL existing phases, adds only 'design_architect'.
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
    'design'::text,             -- Master-Intake stage
    'design_architect'::text,   -- Master-Architect stage (added in 043)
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
