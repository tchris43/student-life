-- =====================================================================
-- Migration 014 — Standalone-in-project sessions
-- Date: 2026-05-27
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds a flag for sessions that belong to a project (so memories
--   accumulate) but bypass the project's curriculum + decomposed source
--   material when A2 builds the gameplan. Result: a learner can run an
--   ad-hoc session inside a project (off-curriculum topic) while still
--   having their prior project memories carry forward.
--
-- Schema change:
--   sessions.bypass_project_curriculum boolean NOT NULL DEFAULT false
--
-- How it's used:
--   - Frontend: project.html "+ Start standalone session in this project"
--     button → /?projectId=X&standalone=1
--   - Chat page: reads ?standalone=1, passes bypassCurriculum=true in
--     first /api/chat body
--   - Server: insertSessionStub writes the flag to this column on row
--     creation; getSessionMeta exposes it as `bypassProjectCurriculum`
--   - buildA2ProjectContextBlock: when flag is true, returns just
--     prior_session_summaries + scope_description (no master_gameplan,
--     no curriculum, no decomposed_source_material). A2 produces a
--     fresh topic-driven gameplan with the learner-context carryover.
-- =====================================================================

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS bypass_project_curriculum boolean NOT NULL DEFAULT false;
