-- =====================================================================
-- Migration 012 — Projects + source files + sessions.project_id FK
-- Date: 2026-05-27
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds the projects feature — learner-defined containers that group
--   sessions, hold a multi-session master gameplan, and own a set of
--   parsed source files. Sessions can belong to a project (project_id
--   set) or remain standalone (project_id NULL).
--
-- Schema choice notes:
--   - user_id uuid REFERENCES auth.users(id) — Supabase auth schema,
--     matching the convention from migration 001.
--   - project_id on projects/project_source_files/sessions is uuid;
--     contrast with sessions.session_id which is TEXT per the migration
--     001 schema-choice note.
--   - scope_description nullable — projects can be source-only (no
--     description) or description-only (no source) or hybrid (both).
--     Scope is inferred from presence/absence of source files +
--     description; no scope_type enum (Taylor 2026-05-27).
--   - master_gameplan is jsonb, populated by A2 on session 1 of a
--     project. NULL until session 1's A2 call completes. Same Gameplan
--     schema (2.1.0) used for sessions.gameplan; master differs only in
--     which fields are populated (curriculum + decomposed_source_material
--     present on master, prior_session_summaries empty).
--   - project_source_files stores parsed_text only. Raw bytes discarded
--     after parsing (Taylor 2026-05-27 decision: simpler, smaller
--     attack surface, source files are usually small + user can re-upload
--     if a parse was bad).
--   - sessions.project_id uses ON DELETE SET NULL — deleting a project
--     should NOT nuke the learner's scoring history. Sessions detach;
--     their score rows + transcripts remain queryable.
--   - project_source_files uses ON DELETE CASCADE — when a project is
--     deleted, its sources go with it (the parsed text was only useful
--     in the context of that project's master gameplan).
--
-- GRANTs:
--   Service-role only. Projects + their sources contain learner-supplied
--   material (potentially copyrighted, potentially sensitive) and the
--   server is the only writer/reader on behalf of the authenticated
--   user. Do NOT grant to anon/authenticated — RLS would have to do
--   real work to enforce ownership, and the server already does that.
-- =====================================================================


-- =====================================================
-- 1. projects — learner-defined project containers
-- =====================================================
CREATE TABLE IF NOT EXISTS public.projects (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name              text NOT NULL,
  scope_description text,
  master_gameplan   jsonb,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_projects_user_id
  ON public.projects(user_id);


-- =====================================================
-- 2. project_source_files — parsed text only, raw bytes discarded
-- =====================================================
CREATE TABLE IF NOT EXISTS public.project_source_files (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  filename     text NOT NULL,
  mime_type    text NOT NULL,
  parsed_text  text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_source_files_project_id
  ON public.project_source_files(project_id);


-- =====================================================
-- 3. sessions — add project_id FK (nullable for standalone sessions)
-- =====================================================
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS project_id uuid
    REFERENCES public.projects(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_project_id
  ON public.sessions(project_id) WHERE project_id IS NOT NULL;


-- =====================================================
-- 4. RLS + GRANTs — service_role only
-- =====================================================
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_source_files ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.projects TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_source_files TO service_role;
