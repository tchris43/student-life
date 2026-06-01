-- =====================================================================
-- Migration 016 — Courses + enrollments + project course-extension
-- Date: 2026-05-28
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Adds the courses feature (Reynolds Demo 2 — "course configuration").
--   A course is a prof-owned collection of preconfigured learning items
--   (multi-session projects + single-session "standalone" items) that
--   students join with a code and work through. This builds DIRECTLY on
--   the projects feature (migration 012): a course's configured items
--   ARE `projects` rows (is_template=true, course_id set), and each
--   student gets their own instantiated COPY of each item on first
--   access. The copy behaves identically to a normal personal project,
--   so project.html + /api/projects logic is reused with no rewrite.
--
-- Three kinds of `projects` row coexist after this migration:
--   1. Personal project   → course_id NULL,    is_template false  (pre-015 behavior)
--   2. Course template     → course_id SET,      is_template true   (prof-authored item)
--   3. Student copy        → course_id SET,      is_template false, template_project_id SET
--
--   ⚠ FILTERING IS LOAD-BEARING. The personal "Your projects" dashboard
--   MUST query `course_id IS NULL AND is_template = false` or course rows
--   leak into it. Existing rows are safe: the column DEFAULTs below
--   (course_id NULL, is_template false, item_type 'project') reproduce
--   exactly the pre-015 "personal project" shape, so no backfill needed.
--
-- Schema choice notes:
--   - courses.owner_id → auth.users(id), matching migrations 001/012/013.
--   - courses.join_code UNIQUE but nullable: Postgres allows multiple
--     NULLs under a UNIQUE constraint, so a course can exist before a
--     code is generated. A non-null code is globally unique (enforced
--     here, not just in app code).
--   - course_enrollments: a prof who previews their own course as a
--     student gets BOTH an ownership relationship (courses.owner_id) AND
--     a role='student' enrollment row. role is CHECK-constrained.
--     UNIQUE(course_id, user_id) blocks double-enrollment.
--   - projects.course_id uses ON DELETE SET NULL (NOT cascade). Deleting
--     a course must NEVER nuke a student's instantiated work + scoring
--     history (same philosophy as migration 012's sessions.project_id
--     SET NULL). Template rows that get detached this way are cleaned up
--     by the delete-course APPLICATION handler (it removes is_template
--     rows for the course explicitly). Student copies survive as detached
--     personal projects.
--   - projects.template_project_id → projects(id) ON DELETE SET NULL: if
--     a prof deletes a template, student copies survive (just lose the
--     back-pointer), they don't get cascade-deleted.
--   - projects.unlock_at: templates only. NULL = always unlocked. The
--     unlock gate is enforced in app code (the project owner / course
--     manager can always preview regardless).
--   - projects.item_type: 'standalone' = "a project with only one
--     session" (Taylor's framing). Multi-session items are 'project'.
--     CHECK-constrained; defaults to 'project' so existing rows are valid.
--
-- Source files: NOT handled here. Course-item source files live in
--   project_source_files (migration 012) keyed to the TEMPLATE project.
--   On student instantiation, the app COPIES parsed_text rows to the
--   student's copy (Taylor 2026-05-28: copy, never reference — each
--   student instance must be self-contained). No schema change needed.
--
-- Template drift (KNOWN, deferred — Taylor 2026-05-28): student copies
--   are snapshots at first-access. If a prof edits a template after a
--   student instantiates, the copy does NOT auto-update. A later "re-sync
--   copies with zero sessions" pass is planned. Tracked, not built.
--
-- GRANTs:
--   Service-role only, matching migrations 012/013. Courses + enrollments
--   reference learner identities and prof-authored material; the server
--   is the only reader/writer on behalf of the authenticated user, and it
--   enforces ownership in app code. Do NOT grant to anon/authenticated.
-- =====================================================================


-- =====================================================
-- 1. courses — prof-owned course containers
-- =====================================================
CREATE TABLE IF NOT EXISTS public.courses (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title        text NOT NULL,
  description  text,
  join_code    text UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_courses_owner_id
  ON public.courses(owner_id);


-- =====================================================
-- 2. course_enrollments — who is in a course, and as what
-- =====================================================
CREATE TABLE IF NOT EXISTS public.course_enrollments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        text NOT NULL DEFAULT 'student'
                CHECK (role IN ('manager', 'student')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, user_id)
);

-- "courses I'm enrolled in" lookup (dashboard) keys on user_id.
-- Roster lookup by course_id is already served by the leading column of
-- the UNIQUE(course_id, user_id) index, so no separate course_id index
-- (a standalone one would be redundant write/space overhead).
CREATE INDEX IF NOT EXISTS idx_course_enrollments_user_id
  ON public.course_enrollments(user_id);


-- =====================================================
-- 3. projects — course-extension columns
-- =====================================================
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS course_id uuid
    REFERENCES public.courses(id) ON DELETE SET NULL;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS is_template boolean NOT NULL DEFAULT false;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS template_project_id uuid
    REFERENCES public.projects(id) ON DELETE SET NULL;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS unlock_at timestamptz;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT 'project'
    CHECK (item_type IN ('project', 'standalone'));

-- Course-item lookups (course page lists templates for a course).
CREATE INDEX IF NOT EXISTS idx_projects_course_id
  ON public.projects(course_id) WHERE course_id IS NOT NULL;

-- get-or-create student copy: WHERE template_project_id = ? AND user_id = ?
CREATE INDEX IF NOT EXISTS idx_projects_template_user
  ON public.projects(template_project_id, user_id)
  WHERE template_project_id IS NOT NULL;


-- =====================================================
-- 4. RLS + GRANTs — service_role only
-- =====================================================
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_enrollments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_enrollments TO service_role;
