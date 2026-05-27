-- =====================================================================
-- Migration 011 — Pending close state for end_loop transfer_problem
-- Date: 2026-05-27
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds a JSONB column to sessions to hold the in-flight close state when
--   A3 calls end_loop with close_type='transfer_problem'. Slice D's flow:
--
--     1. A3 calls end_loop with transfer_problem + application_problem
--     2. Backend writes pending_close = {application_problem, tier, brief_summary}
--        AND transitions phase to 'awaiting_close_response'
--     3. User's NEXT message is the unaided application response
--     4. /api/chat reads pending_close, fires scoreSession with both inputs,
--        clears pending_close (NULL), transitions phase to 'closed'
--
-- Schema choice:
--   - Single JSONB column rather than three scalar columns. Reasons:
--     (a) the structure mirrors what A3 emits in the tool call (clean
--     round-trip), (b) Scott may extend the close protocol with more
--     pedagogy fields later (e.g. "principles_built", "gap_signals") without
--     a schema migration, (c) NULL is a clean "no pending close" signal —
--     scattered scalar NULLs are harder to reason about.
--
-- Backwards compatibility:
--   Existing rows get NULL — no pending close. New writes set it explicitly
--   on the transfer_problem path; the awaiting_close_response → closed
--   transition writes NULL back to clear it.
--
-- Origin: Taylor 2026-05-27 — Slice D of the end_loop wiring.
-- =====================================================================


ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS pending_close jsonb;
