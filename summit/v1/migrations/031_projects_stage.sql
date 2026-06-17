-- =====================================================================
-- Migration 031 — projects.stage (first-session probe gating)
-- Date: 2026-06-15
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds a project-level lifecycle stage so the first session of a project
--   whose course has a PUBLISHED probe material can run intake → probe
--   (instead of intake → A2). The stage flips 'first_session' → 'normal'
--   once that probe ends (server-side, Mechanism B in
--   notes/plans/first_session_probe_plan.md). After that, the project runs
--   as normal Summit and A2 reads the probe findings via learner_memories.
--
-- Schema choice notes:
--   - stage is project-level (Taylor 2026-06-15) — NOT session.phase, which
--     resets per session and can't express "which stage of the project."
--   - DEFAULT 'first_session': brand-new projects start in the probe-eligible
--     stage. The end_intake fork ALSO requires a published course probe
--     material, so a project without one simply never diverts and harmlessly
--     stays 'first_session'.
--   - CHECK constraint pins the two legal values; a typo'd stage write fails
--     loudly instead of silently disabling the fork.
--
-- BACKFILL (Guard 2): existing/progressed projects are set to 'normal' so the
--   new default does NOT retroactively divert in-flight projects into the
--   probe. "Progressed" = has a master gameplan OR any session already exists.
--
-- GRANTs:
--   None needed. The table-level GRANT to service_role (migration 012) covers
--   new columns. anon/authenticated still have no access (server-only writer).
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'first_session'
    CHECK (stage IN ('first_session', 'normal'));

-- Guard 2 — do not re-probe projects that already started.
UPDATE public.projects p
   SET stage = 'normal'
 WHERE p.stage = 'first_session'
   AND (
        p.master_gameplan IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.sessions s WHERE s.project_id = p.id)
   );
