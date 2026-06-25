-- =====================================================================
-- Migration 040 — Probe on project material
-- Date: 2026-06-25
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Let a PROJECT carry its own probe, decomposed from the project's own
--   material, instead of requiring a professor-configured course material.
--   Spec: notes/specs/probe_on_project_spec.md; plan: notes/plans/probe_on_project_plan.md.
--
--   Reuses the existing probe_materials → prober/scorer pipeline (the session
--   reaches a payload via sessions.material_id). Two link points:
--     - probe_materials.project_id  — which project a material belongs to.
--       NULL = a course-wide / standalone professor material (unchanged).
--     - projects.probe_opt_in       — the creator's opt-in choice (spec AC1/AC2).
--       projects.probe_material_id  — the minted material. NULL = no probe /
--       opted out / a failed decompose the creator abandoned (spec failure 8).
--
-- Classifier (plan D2), keyed on existing columns — no new flag:
--   course_id IS NULL            → learner project   (auto-publish, no review)
--   course_id set + is_template  → professor template (review + publish)
--   course_id set + copy         → student copy       (inherits template's probe)
--
-- The circular FK (probe_materials.project_id ↔ projects.probe_material_id) is
-- safe: both sides are nullable, so rows insert independently.
--
-- Cascade choices:
--   probe_materials.project_id ON DELETE CASCADE  — dropping a project drops its
--     own probe material (the answer key has no life without the project).
--   projects.probe_material_id ON DELETE SET NULL — a dropped material nulls the
--     link, leaving the project intact (it simply has no probe).
--
-- Old projects: NOT migrated (spec failure 12). They default probe_opt_in=false
--   / probe_material_id=NULL and fall through to the legacy courseId probe fork.
--
-- GRANTs: none. Altering existing service-role-granted tables (projects from 012,
--   probe_materials from 028) — table-level GRANT covers new columns. anon /
--   authenticated still have no access (server-only writer). The 2026-10-30
--   new-table GRANT rule does not apply to ALTERs.
-- =====================================================================

ALTER TABLE public.probe_materials
  ADD COLUMN IF NOT EXISTS project_id uuid
    REFERENCES public.projects(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_probe_materials_project_id
  ON public.probe_materials (project_id) WHERE project_id IS NOT NULL;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS probe_opt_in boolean NOT NULL DEFAULT false;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS probe_material_id uuid
    REFERENCES public.probe_materials(material_id) ON DELETE SET NULL;
