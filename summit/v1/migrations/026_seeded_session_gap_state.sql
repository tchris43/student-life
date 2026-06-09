-- =====================================================================
-- Migration 026 — Seeded session / paid-project: gap-state + provenance
-- Date: 2026-06-08
-- Author: Taylor (design — specs/seeded_session_spec.md) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   DDL scaffolding for the Seeded Session / Paid-Project feature
--   (plans/seeded_session_plan.md §2). This migration is SCHEMA ONLY —
--   the atomic seed_project_from_probe RPC lands in a later migration with
--   its endpoint so it's covered test-first.
--
--   Three changes:
--     1. project_gap_state — per-project open/closed gap tracking. Identity
--        is the row UUID (decoupled from display order, per the spec's gap-
--        identity decision); order_index drives display only.
--     2. projects.seeded_from_probe_session_id — provenance + the idempotency
--        guard (one seeded project per probe session → a double-seed call
--        finds-or-returns, never creates two).
--     3. sessions.target_gap_id — which gap a teaching session works (NULL on
--        probe/intake-only sessions).
--
-- Schema choice notes:
--   - project_gap_state.id uuid is the STABLE identity. Because session 1's
--     refine produces the authoritative gap set (carried free-probe gaps are
--     input-only), and gaps are addressed by id for close/reopen, identity
--     must NOT be a positional key like "g1/g2" — a reindex would retarget the
--     wrong gap. order_index (int) carries display order separately.
--   - project_id ON DELETE CASCADE — gap state is meaningless without its
--     project; delete the project, the gaps go with it.
--   - closed_by_session_id text REFERENCES sessions(session_id) ON DELETE SET
--     NULL — sessions.session_id is TEXT (migration 001). Deleting the session
--     that closed a gap must NOT delete the gap; the gap stays closed, the
--     provenance pointer just nulls.
--   - closed_by text — 'a3' | 'learner' | 'taste' (spec clause 9 / open item
--     O3: whether self-marked differs from A3-marked for memory/scoring).
--   - projects.seeded_from_probe_session_id text REFERENCES sessions(session_id)
--     ON DELETE SET NULL. The PARTIAL UNIQUE index (WHERE NOT NULL) is the
--     idempotency guard; NULL = a fresh (Entry B) project, of which a user may
--     have many, so the unique constraint must not apply to NULLs.
--   - sessions.target_gap_id uuid REFERENCES project_gap_state(id) ON DELETE
--     SET NULL — nullable; only teaching sessions (2+) carry one.
--
-- GRANTs:
--   service_role only + RLS enabled — mirrors the projects pattern (migration
--   012). The server is the sole reader/writer on behalf of the authenticated
--   user; ownership is enforced in the app layer (and, for seeding, in the RPC
--   that lands next). No anon/authenticated grants → no RLS policy work needed.
--   (New tables need an explicit GRANT or supabase-js returns 42501 — see the
--   project_supabase_data_api_grant_change note.)
-- =====================================================================


-- =====================================================
-- 1. project_gap_state — per-project gap tracking (UUID identity)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.project_gap_state (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- STABLE identity (NOT display order)
  project_id           uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title                text NOT NULL,
  detail               text,
  order_index          int  NOT NULL DEFAULT 0,                      -- display order only
  is_closed            boolean NOT NULL DEFAULT false,
  closed_at            timestamptz,
  closed_by_session_id text REFERENCES public.sessions(session_id) ON DELETE SET NULL,
  closed_by            text,                                         -- 'a3' | 'learner' | 'taste'
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_gap_state_project
  ON public.project_gap_state(project_id);


-- =====================================================
-- 2. projects.seeded_from_probe_session_id — provenance + idempotency guard
-- =====================================================
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS seeded_from_probe_session_id text
    REFERENCES public.sessions(session_id) ON DELETE SET NULL;

-- Partial UNIQUE: one seeded project per probe session (NULLs unconstrained —
-- a learner can have many fresh/Entry-B projects).
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_seeded_from
  ON public.projects(seeded_from_probe_session_id)
  WHERE seeded_from_probe_session_id IS NOT NULL;


-- =====================================================
-- 3. sessions.target_gap_id — which gap a teaching session works
-- =====================================================
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS target_gap_id uuid
    REFERENCES public.project_gap_state(id) ON DELETE SET NULL;


-- =====================================================
-- 4. RLS + GRANTs — service_role only (mirrors migration 012)
-- =====================================================
ALTER TABLE public.project_gap_state ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_gap_state TO service_role;


-- =====================================================
-- 5. Verification (run after applying)
-- =====================================================
-- (a) Table + columns exist:
--   SELECT column_name, data_type FROM information_schema.columns
--     WHERE table_name = 'project_gap_state' ORDER BY ordinal_position;
--
-- (b) New columns on existing tables:
--   SELECT column_name FROM information_schema.columns
--     WHERE table_name='projects' AND column_name='seeded_from_probe_session_id';
--   SELECT column_name FROM information_schema.columns
--     WHERE table_name='sessions' AND column_name='target_gap_id';
--
-- (c) Idempotency guard is a UNIQUE partial index:
--   SELECT indexname, indexdef FROM pg_indexes WHERE indexname='idx_projects_seeded_from';
--
-- (d) GRANT present (no 42501 from supabase-js):
--   SELECT grantee, privilege_type FROM information_schema.role_table_grants
--     WHERE table_name='project_gap_state';
-- =====================================================
