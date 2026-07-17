-- =====================================================================
-- Migration 048 — read-only RPC exposing messages_agent_check's definition
-- Date: 2026-07-17
-- Author: Taylor (decision) / Claude (SQL drafting)
-- =====================================================================
-- Why:
--   This is the DB half of the boot-time schema-drift tripwire (Gap 2 fix).
--   The app's supabase-js client can only read tables/views in exposed
--   schemas (public via PostgREST) — it CANNOT read pg_catalog, so it cannot
--   see the messages_agent_check CHECK definition to compare against the
--   labels the code writes. This function exposes just that one constraint's
--   definition as a read-only SECURITY DEFINER RPC the service role can call.
--
--   At boot, db.checkAgentLabelDrift() calls this, parses the allowed labels
--   out of the returned text, and shouts [SCHEMA-DRIFT] if the code's
--   PERSIST_AGENT_LABELS (db.js) contains any label the constraint rejects —
--   turning the 3x-recurring silent transcript loss (migrations 033, 047)
--   into a loud, deploy-time signal instead of weeks of swallowed
--   [PERSIST-FAILURE] logs nobody greps.
--
-- Safety: read-only (SELECT of pg_get_constraintdef); no data touched.
--   SECURITY DEFINER so the service role can read pg_catalog via this narrow
--   window without broad catalog grants. search_path pinned to avoid
--   function-hijack. Idempotent (CREATE OR REPLACE). Returns NULL if the
--   constraint is somehow absent — the caller treats a NULL/empty def as
--   "could not verify" and fail-softs (never bricks boot).
--
-- Apply via Supabase Dashboard SQL Editor (or MCP apply_migration).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.messages_agent_check_def()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT pg_get_constraintdef(oid)
  FROM pg_constraint
  WHERE conname = 'messages_agent_check'
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.messages_agent_check_def() TO service_role;
