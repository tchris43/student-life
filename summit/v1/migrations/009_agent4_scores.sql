-- =====================================================================
-- Migration 009 — Agent 4 scoring output storage
-- Date: 2026-05-22
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds the scores table that captures Agent 4's holistic scoring output
--   (score, starting_point, reasoning, gaps) per session. Append-only
--   history: every scoring run inserts a new row. Frontend renders the
--   latest; admin can diff revisions to debug rubric drift as Scott iterates
--   the Agent 4 prompt.
--
-- Schema choice notes:
--   - session_id is TEXT (not uuid), matching public.sessions(session_id)
--     per migration 001 schema-choice note. All FKs to sessions use text.
--   - score column is jsonb (the full {score, starting_point, reasoning, gaps}
--     object) rather than four scalar columns. Reasons: (a) Scott's prompt
--     may evolve to include more fields without schema migration, (b) keeps
--     the storage format aligned with the wire format Agent 4 produces.
--   - rubric_version is a free-text version string, bumped manually in
--     server.js when Scott's prompt encodes a materially different rubric
--     (curve shift, new dimensions, etc.).
--   - consent flag captures session.consent at insert time. Mirrors the
--     db.recordChatExchange pattern. Lets us audit research-data usage later
--     without joining back to sessions.
--
-- GRANTs:
--   Service-role only. Scores contain pedagogy gaps (sensitive per the pilot
--   risk register's privacy tier). Do NOT grant to anon/authenticated.
-- =====================================================================


-- =====================================================
-- 1. scores — Agent 4 output, append-only history
-- =====================================================
CREATE TABLE IF NOT EXISTS public.scores (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      text NOT NULL REFERENCES public.sessions(session_id) ON DELETE CASCADE,
  score           jsonb NOT NULL,
  rubric_version  text NOT NULL,
  consent         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scores_session_id ON public.scores(session_id);
CREATE INDEX IF NOT EXISTS idx_scores_created_at ON public.scores(created_at DESC);


-- =====================================================
-- 2. RLS + GRANTs — service_role only
-- =====================================================
ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.scores TO service_role;
