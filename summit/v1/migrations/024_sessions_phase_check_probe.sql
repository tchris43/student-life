-- Migration 024: widen sessions_phase_check to allow Probe Mode phases
--
-- Migration 019 introduced the Probe state machine in code (lib/probe-chat.js
-- PHASES) but never updated the sessions.phase CHECK constraint, which still
-- only allowed the Full-Summit phases. Result: the first probe phase write
-- (updateSessionPhase → 'probe_intake') throws
--   "new row for relation \"sessions\" violates check constraint sessions_phase_check"
-- which fails the turn-1 stub/phase-set, wedges the session at phase='intake',
-- and cascades into the Full-Summit credit gate (the "Out of session credits"
-- symptom). Diagnosed 2026-06-04 during the Probe smoke.
--
-- Adds the six Probe phases. Existing Full-Summit phases are preserved, so no
-- existing row violates the new constraint.
--
-- Origin: Taylor 2026-06-04, demo-sprint Day 1 smoke.

ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_phase_check;

ALTER TABLE public.sessions ADD CONSTRAINT sessions_phase_check
  CHECK (phase = ANY (ARRAY[
    -- Full Summit
    'intake'::text,
    'loop'::text,
    'awaiting_close_response'::text,
    'closed'::text,
    -- Probe Mode (lib/probe-chat.js PHASES)
    'probe_intake'::text,
    'probe_triage'::text,
    'probe_report'::text,
    'taste_loop'::text,
    'taste_closed'::text,
    'awaiting_conversion'::text
  ]));
