-- =====================================================================
-- Migration 013 — learner_memories (cross-session memory store)
-- Date: 2026-05-27
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Stores A4-curated memory blobs for cross-session continuity. Two
--   scopes coexist in one table (per B2 decision, Taylor 2026-05-27):
--
--   - project_id NOT NULL → memory belongs to a specific project
--     (per-session learner observations, framings that worked, gaps
--     surfaced, etc.). A2 reads these on subsequent sessions in the
--     same project to tailor the gameplan.
--
--   - project_id IS NULL → memory is global to the learner (background
--     landscape, verified analogical domain, anything that carries
--     across topics and projects). Written by the server (not A4) on
--     first-ever session close, extracted from A1's handoff JSON.
--     A1 reads these on all subsequent sessions and skips Op 1 + Op 2
--     re-elicitation.
--
-- Schema choice notes:
--   - Append-only history (no UNIQUE constraint on user_id+project_id):
--     each session writes a new row. A2 reads the N most recent for a
--     project on subsequent sessions. Storage is cheap; revising in
--     place would lose session-by-session evolution + introduce
--     concurrent-write race conditions.
--   - session_id is TEXT (matching public.sessions(session_id)) per
--     migration 001 schema-choice note.
--   - consent column captures session.consent at write time, mirrors
--     the scores table pattern from migration 009. Lets Scott's
--     research view filter on consented data without joining back to
--     sessions every time.
--   - memory_text is plain text for now; Scott will refine the
--     structure once real data exists. Server-side validation enforces
--     a 4000-char hard cap (target 500-1000 chars per A4 instructions).
--
-- GRANTs:
--   Service-role only. Memories contain learner-personal context
--   (background, framings, struggles) — same sensitivity tier as
--   scores. Do NOT grant to anon/authenticated.
-- =====================================================================


-- =====================================================
-- 1. learner_memories — A4-curated, append-only
-- =====================================================
CREATE TABLE IF NOT EXISTS public.learner_memories (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id   uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  session_id   text NOT NULL REFERENCES public.sessions(session_id) ON DELETE CASCADE,
  memory_text  text NOT NULL,
  consent      boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_learner_memories_user_project
  ON public.learner_memories(user_id, project_id);

CREATE INDEX IF NOT EXISTS idx_learner_memories_session_id
  ON public.learner_memories(session_id);


-- =====================================================
-- 2. RLS + GRANT — service_role only
-- =====================================================
ALTER TABLE public.learner_memories ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.learner_memories TO service_role;
