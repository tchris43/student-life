-- =====================================================================
-- Migration 010 — Session close phases
-- Date: 2026-05-27
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Extends sessions.phase enum (CHECK constraint) to support A3's end_loop
--   tool transitions. Original constraint allowed only 'intake' and 'loop'.
--   end_loop introduces two new phases:
--
--     - 'awaiting_close_response' (Slice D, code-only after this migration)
--         Set after A3 calls end_loop with close_type='transfer_problem'.
--         The next /api/chat user message IS the unaided application response;
--         backend captures it and fires A4 directly (skipping A3).
--
--     - 'closed' (Slice C, used immediately)
--         Set after A4 has scored the session. Frontend will lock input on
--         this phase (Slice E). Next /api/chat call returns a session_closed
--         signal suggesting "start a new session".
--
-- Why both at once:
--   Adding 'awaiting_close_response' here means Slice D becomes code-only —
--   no follow-up migration needed. The constraint is a single DROP + ADD;
--   may as well extend the full enum in one pass.
--
-- Backwards compatibility:
--   Existing rows have phase IN ('intake', 'loop') — both still allowed.
--   No data migration needed.
--
-- Origin: Taylor 2026-05-27 — Slice C smoke test hit the constraint when
-- attempting to transition phase to 'closed' after a clean end_loop call.
-- =====================================================================


ALTER TABLE public.sessions
  DROP CONSTRAINT IF EXISTS sessions_phase_check;

ALTER TABLE public.sessions
  ADD CONSTRAINT sessions_phase_check
  CHECK (phase = ANY (ARRAY[
    'intake'::text,
    'loop'::text,
    'awaiting_close_response'::text,
    'closed'::text
  ]));
