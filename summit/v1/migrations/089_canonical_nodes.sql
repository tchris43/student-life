-- =====================================================================
-- 089 — canonical_nodes: one word bank per course ITEM, not per learner
-- =====================================================================
-- IN ONE LINE: the professor's carved word bank stops being copied into every
-- enrolled student's rows and becomes a single shared record they all point at,
-- so correcting a card once corrects it for the whole class.
--
-- CONTEXT (shared-todo #128, Scott 2026-07-13 — its LAST open item). Scott's
-- Fluency pre-encoding brief specified TWO layers: a shared canonical layer
-- authored once per source material, and a per-learner layer that REFERENCES it.
-- Everything else in that row shipped. This half did not: fluency_nodes.user_id
-- is NOT NULL (migration 036:72), so the canonical columns added by 045/046/069/
-- 072 — label, canonical_text, canonical_reasoning, material_type, kind, is_input
-- — are materialized once PER LEARNER.
--
-- WHAT THAT COSTS. Thirty students on one professor's item get thirty byte-identical
-- copies of his carving. Scott spots a bad card, fixes it, and fixes exactly one
-- student's copy; the other twenty-nine keep the bad card and nothing reports it.
-- Invisible today because every project so far has had one learner.
--
-- =====================================================================
-- WHAT SHARES WITH WHAT — the identity key, and why it is not course_id
-- =====================================================================
-- Taylor ruled 2026-08-20: share by ENROLLMENT (a professor correcting for his
-- class), not by source checksum (two strangers who happened to upload the same
-- PDF). The right expression of that ruling is the course ITEM, not the course.
--
-- Migration 016 gives a course MANY items, each a `projects` row with
-- is_template=true, and each student a COPY carrying template_project_id back to
-- it. Two items in one course carve independently and both emit unit_ids like
-- 'u1' — so keying on (course_id, node_key) would collide across items and merge
-- two unrelated carvings into one row. Keying on the template project cannot.
--
--   professor's item (is_template=true) ─┐
--   student copy (template_project_id) ──┼─→ ONE canonical_nodes set
--   student copy (template_project_id) ──┘
--
-- course_id rides along as a plain denormalized column so "everything in this
-- course" is one query. It is NOT part of the identity, and it is nullable:
-- migration 016 sets projects.course_id to NULL when a course is deleted, and a
-- detached student copy must keep working against its word bank.
--
-- A PERSONAL project (no course, no template) writes NO canonical_nodes row and
-- keeps its columns exactly where they are today. That is every project that
-- exists right now — this migration changes nothing for any of them.
--
-- =====================================================================
-- COPY-WITH-A-MASTER, not reference — deliberate (Taylor 2026-08-20)
-- =====================================================================
-- fluency_nodes KEEPS its canonical columns. canonical_nodes is the authority;
-- each learner row holds a DERIVED copy, and a correction fans out to every
-- linked row in one UPDATE (db.propagateCanonicalCorrection).
--
-- WHY NOT make the learner row read through the link instead: fourteen read sites
-- in db.js query fluency_nodes directly, and moving all of them onto a resolving
-- view to fix a problem no live cohort has yet is the larger risk by a wide
-- margin. The link column lands either way, so switching reads to a view later is
-- a follow-on and not a redo.
--
--   ⚠ THE TRADE, STATED PLAINLY: copies can drift. Anything that writes
--   canonical_text onto a fluency_nodes row directly, bypassing the propagate
--   path, silently desynchronizes that learner from the master and nothing
--   detects it. Today the only writer of those columns is
--   db.writeCanonicalFluencyNodes, which this migration's commit routes through
--   the master. A future second writer is the thing to watch for.
--
-- =====================================================================
-- SCHEMA-CHOICE NOTES
-- =====================================================================
--   - Columns mirror the canonical half of fluency_nodes EXACTLY (same names,
--     same types, same nullability) so the fan-out is a straight column copy and
--     a reader cannot be confused about which spelling means what.
--   - Per-learner state (is_thin, is_partial, sharpen_due, ignored, is_canonical)
--     is deliberately ABSENT. It is the learner's, not the professor's.
--   - template_project_id CASCADEs: deleting the professor's item deletes its word
--     bank. Student copies survive with canonical_node_id nulled (SET NULL below)
--     and their own derived copies intact — they lose the master, not their cards.
--   - No CHECK on `type` / `kind`: fluency_nodes does not constrain them either,
--     and a second, stricter spelling of the same enum is how the two tables drift.
--   - GRANT is service_role only, matching fluency_nodes (036). Per the 2026-10-30
--     rule a NEW TABLE needs explicit grants or supabase-js returns 42501.
--
-- REVERSIBILITY — DROP the column then the table. Every learner row keeps its
-- derived canonical text, so the drill behaves exactly as it does today.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.canonical_nodes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  course_id           uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  node_key            text NOT NULL,
  parent_node_key     text,
  type                text,      -- 'trunk' | 'leaf', mirroring fluency_nodes.type
  label               text,
  canonical_text      text,
  canonical_reasoning text,
  material_type       text,
  kind                text,      -- leaf-level only: 'conceptual' | 'recall' (#251)
  is_input            boolean,   -- leaf-level only: the non-derivable given (#266)
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_project_id, node_key)
);

CREATE INDEX IF NOT EXISTS idx_canonical_nodes_course_id
  ON public.canonical_nodes(course_id) WHERE course_id IS NOT NULL;

-- The per-learner link. NULL = a personal project's node, owning its own canonical
-- columns exactly as before. ON DELETE SET NULL so losing the master never deletes
-- a learner's node or their attached traces.
ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS canonical_node_id uuid
    REFERENCES public.canonical_nodes(id) ON DELETE SET NULL;

-- The fan-out UPDATE keys on this: "every learner row derived from this master".
CREATE INDEX IF NOT EXISTS idx_fluency_nodes_canonical_node_id
  ON public.fluency_nodes(canonical_node_id) WHERE canonical_node_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.canonical_nodes TO service_role;

COMMENT ON TABLE public.canonical_nodes IS
  'The SHARED word bank for one course item (#128, migration 089). One row per node the '
  'professor''s carve authored, keyed (template_project_id, node_key). Every enrolled '
  'student''s fluency_nodes row points here via canonical_node_id and holds a DERIVED copy '
  'of these columns; db.propagateCanonicalCorrection is the only sanctioned way to change '
  'them, and it fans the change out to every linked learner. Holds nothing learner-specific.';

COMMENT ON COLUMN public.fluency_nodes.canonical_node_id IS
  'The shared master this node''s canonical columns were copied from (#128, migration 089). '
  'NULL = a personal (non-course) project, which owns its canonical columns outright — the '
  'pre-089 behavior, and still the case for every project not attached to a course item.';
