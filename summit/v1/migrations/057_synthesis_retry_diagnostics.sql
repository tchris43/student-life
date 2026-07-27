-- =====================================================================
-- Migration 057 — synthesis_retry_diagnostics (#193)
-- Date: 2026-07-27
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- Refs: shared-todo #193 (double-synthesis telemetry, split from #121 W6).
-- =====================================================================
-- Durable forensics for A2 synthesis VALIDATION FAILURES — the ~10% of
-- sessions where A2's first produce_gameplan output is invalid (no tool_use, or
-- fails the strict Ajv gameplan schema) and synthesizeAndStore silently discards
-- it and regenerates. Those failures were previously only console.error'd, so
-- the retry RATE and (critically) the SPECIFIC failing schema rule were
-- invisible in prod. Each row = ONE failed attempt, so the root cause becomes
-- data-driven (which Ajv keyword/path A2 trips) instead of a static guess.
--
-- Diagnosis (2026-07-27): the double synthesis is NOT a bug — it's the designed
-- retry (single DB write of the final valid gameplan; cost/latency only, no
-- state corruption). max_tokens truncation (the old documented cause) is already
-- mitigated by the 8192 cap; the remaining failures are SEMANTIC. This table
-- exists to reveal WHICH constraint, so a later fix is targeted, not blind.
--
-- Schema choice notes:
--   - session_id is PLAIN TEXT with NO FK to public.sessions — DELIBERATE.
--     A hard FK (as migration 052 empty_turn_diagnostics used) drops a
--     fire-and-forget diagnostic if the session row isn't present at write time,
--     losing the exact anomalous record the table exists to capture (golden
--     intent-check Case 1). Reliability of the forensic write > referential
--     purity. Analytics can still LEFT JOIN sessions on session_id.
--   - APPEND-ONLY: SELECT + INSERT grant only (no UPDATE/DELETE), mirroring
--     migration 052. Each failed attempt is an immutable event.
--   - ajv_errors jsonb holds the Ajv error array (keyword + instancePath +
--     params) so the failing rule is queryable; NULL for a no_tool_use failure.
--   - output_tokens + model let us separate a truncation-shaped failure (output
--     near the max_tokens cap) from a semantic one at a glance.
--
-- GRANTs:
--   Service-role only (matches 052/013). Per the 2026-10-30 rule a NEW table
--   needs explicit GRANTs or supabase-js returns 42501. Not learner-personal
--   (operational diagnostics), but service-role-only is the safe default; the
--   server is the only writer and reads are manual analytics.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.synthesis_retry_diagnostics (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     text,                       -- NO FK (Case 1): never drop a diagnostic on FK violation
  attempt_number integer NOT NULL,           -- 1-based: which synthesizeAndStore attempt failed
  failure_type   text NOT NULL,              -- 'no_tool_use' | 'ajv_invalid'
  ajv_errors     jsonb,                      -- Ajv error array (keyword/instancePath/params); NULL for no_tool_use
  output_tokens  integer,                    -- to spot truncation-shaped fails (near the max_tokens cap)
  model          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Hot read path: recent failures, most-recent-first.
CREATE INDEX IF NOT EXISTS idx_synthesis_retry_diag_created
  ON public.synthesis_retry_diagnostics(created_at);

ALTER TABLE public.synthesis_retry_diagnostics ENABLE ROW LEVEL SECURITY;

-- Append-only: no UPDATE/DELETE grant (each failed attempt is an immutable event).
GRANT SELECT, INSERT ON public.synthesis_retry_diagnostics TO service_role;
