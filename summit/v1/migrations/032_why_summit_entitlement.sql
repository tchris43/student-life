-- =====================================================================
-- Migration 032 — Why Summit: free-taste entitlement + variant freeze
-- Date: 2026-06-17
-- Author: Taylor (design) / Claude (SQL drafting)
-- Spec: notes/specs/why_summit_spec.md · Plan: notes/plans/why_summit_plan.md
-- =====================================================================
-- Purpose:
--   Why Summit is THE one free taste of Summit, gated behind a completed
--   probe, running the agent{1,2,3}_why_summit variant pipeline. This
--   migration adds the two pieces of state that need a schema:
--
--   1. sessions.taste_variant — the variant FROZEN on the session row at
--      start. Every downstream read (A1 prompt select, A2 synth, A3 loop,
--      the paywall gate, the end-of-session consume) reads this column, so
--      the variant can never change mid-session and base/variant prompts can
--      never mix (spec A3/A4). NULL = a standard/legacy session.
--
--   2. The free-taste entitlement — REUSES the existing (and previously
--      UNWIRED) free_full_session_claims table from migration 028, whose
--      stated purpose ("one free full Summit session per user, ever") IS the
--      Why-Summit free taste post-A5 (paid sessions are standard, not the
--      variant). It is extended to a 3-state lifecycle:
--          (no row)      = available
--          'in_progress' = claimed at click-in; resumable; NOT yet consumed
--          'consumed'    = the learner completed the session (end_loop)
--      Consume-on-END (not on claim) + resumable is spec A14/A15; single
--      free taste + single-in-flight is the PK + the claim primitive (A16).
--
-- Schema-choice notes:
--   - No funding_source/credit_charged columns: Why Summit is free-only, so
--     taste_variant='why_summit' fully implies "free taste, no credit." Paid
--     sessions are standard (NULL variant) on the existing credit path.
--   - status default flips 'claimed' -> 'in_progress' so the existing
--     atomic_claim_free_session (which inserts using the column default)
--     stamps the new lifecycle value; the function is also REPLACED below to
--     set it explicitly for clarity.
--   - The defensive UPDATE migrates any pre-existing 'claimed' row to
--     'in_progress' BEFORE the CHECK is added. The table is currently empty
--     (unwired), so this is belt-and-suspenders.
--
-- GRANTs:
--   - sessions + free_full_session_claims already GRANTed to service_role
--     (migrations 001/028); the new column + altered table are covered.
--   - The new consume_free_session function needs an explicit EXECUTE grant.
--     CREATE OR REPLACE preserves the existing grant on atomic_claim_free_session,
--     but we re-grant it idempotently for safety.
--
-- Apply via Supabase Dashboard SQL Editor (MCP is read-only). The db.js
-- helpers (getWhySummitEntitlement / claimFreeSession / consumeFreeSession /
-- hasCompletedProbe) fail safe until this is applied.
-- =====================================================================

-- 1. sessions.taste_variant — the frozen variant marker.
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS taste_variant text;
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_taste_variant_check;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_taste_variant_check
  CHECK (taste_variant IS NULL OR taste_variant IN ('why_summit'));

-- 2. free_full_session_claims — extend to the 3-state lifecycle.
--    Defensive: migrate any legacy 'claimed' rows before tightening status.
UPDATE public.free_full_session_claims SET status = 'in_progress' WHERE status = 'claimed';

ALTER TABLE public.free_full_session_claims ALTER COLUMN status SET DEFAULT 'in_progress';
ALTER TABLE public.free_full_session_claims
  ADD COLUMN IF NOT EXISTS consumed_at timestamptz;
ALTER TABLE public.free_full_session_claims DROP CONSTRAINT IF EXISTS free_full_session_claims_status_check;
ALTER TABLE public.free_full_session_claims ADD CONSTRAINT free_full_session_claims_status_check
  CHECK (status IN ('in_progress', 'consumed'));

-- 3. atomic_claim_free_session — REPLACE to stamp status='in_progress'
--    explicitly. Still the race-safe single-claim primitive: INSERT ... ON
--    CONFLICT DO NOTHING; TRUE iff THIS call won the (one-per-user) claim.
CREATE OR REPLACE FUNCTION public.atomic_claim_free_session(p_user_id uuid, p_session_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claimed_rows int;
BEGIN
  INSERT INTO public.free_full_session_claims (user_id, session_id, status)
  VALUES (p_user_id, p_session_id, 'in_progress')
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS claimed_rows = ROW_COUNT;
  RETURN claimed_rows > 0;   -- TRUE = first claim; FALSE = already claimed/consumed
END;
$$;

-- 4. consume_free_session — flip in_progress -> consumed EXACTLY ONCE.
--    Idempotent: the status='in_progress' guard means a second/concurrent
--    completion flips zero rows -> FALSE (no double-consume). Spec A14/F5/F9.
CREATE OR REPLACE FUNCTION public.consume_free_session(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_rows int;
BEGIN
  UPDATE public.free_full_session_claims
  SET status = 'consumed', consumed_at = now()
  WHERE user_id = p_user_id AND status = 'in_progress';
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  RETURN updated_rows > 0;   -- TRUE = this call consumed; FALSE = already consumed / no claim
END;
$$;

-- 5. GRANTs (server uses the service_role key).
GRANT EXECUTE ON FUNCTION public.atomic_claim_free_session(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_free_session(uuid)            TO service_role;
