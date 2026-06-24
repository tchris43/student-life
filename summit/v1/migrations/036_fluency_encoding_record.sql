-- =====================================================================
-- Migration 036 — Fluency Mode encoding record (Spec A / "Step Zero")
-- Date: 2026-06-23
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   The per-node encoding record captured at session Close — the substrate
--   Fluency Mode drills against. Captured after EVERY session (project AND
--   standalone — Taylor 2026-06-23). Two tables + one session column:
--
--   - fluency_nodes: one row per stable node (current state). Identity is
--     (scope_id, node_key). scope_id is the cross-session anchor:
--       * project session  → scope_id = project_id  (nodes accumulate +
--         version across the project's session series; node_key = the
--         master-gameplan principle id, stable across sessions — D2)
--       * standalone session → scope_id = session_id (no project/master to
--         accumulate into, so a standalone session's nodes are their own
--         per-session pool; match-or-create only dedups within that
--         session's own re-runs)
--     Powers the AC2 UPSERT dedup either way.
--   - fluency_node_traces: append-only versioned trace. Each rewrite
--     (repair-then-drill regenerates a node's reasoning) appends a new
--     version; history is retained (Spec A AC7). Holds the verbatim
--     learner snippet — the thing that lets a drill quote the learner back
--     to themselves (the move no flashcard system can make).
--   - sessions.encoding_status: drives the post-Close loading bar and the
--     record-pending retry (Spec A AC11/AC12).
--
-- Schema choice notes:
--   - scope_id is text: holds a project uuid (as text) OR a session_id token
--     interchangeably. The two id formats never collide. It is the upsert /
--     dedup target — a real column (not a functional index) so supabase-js
--     onConflict can name it.
--   - project_id is a nullable FK kept ALONGSIDE scope_id purely for
--     referential cascade + project-scoped queries. CHECK enforces exactly
--     one scope: project_id set XOR standalone.
--     AUDIT: standalone nodes (project_id NULL) cascade on USER delete via
--     user_id, but NOT on a hard session delete (scope_id is text, not an
--     FK). Sessions are retained in practice; if per-session standalone
--     cleanup ever matters, add an origin_session_id FK then.
--   - node_key is text (master principle ids are 'p1'...; minted keys for
--     leaves Fluency originates later). Unique only within a scope_id.
--   - type ('trunk'|'leaf') is nullable: who populates it (A2 vs A5) is a
--     Scott-pending decision (handoff Q2). The COLUMN lands now regardless.
--   - encoding_metadata is jsonb + nullable: its field shape is
--     Scott-pending (handoff Q3). jsonb absorbs whatever Q3 settles on.
--   - consolidation_state / is_unlocked are set on first insert then OWNED
--     downstream (Spec B owns unlock semantics; Spec C owns consolidation
--     transitions). The UPSERT-on-conflict payload intentionally OMITS them
--     so a re-run / later session preserves them.
--   - traces are append-only (UNIQUE(node_id, version_index), no UPDATE
--     grant) — a double-run or concurrent write appends a version or fails
--     loudly on the constraint rather than clobbering history (AC15).
--   - source_session_id is text REFERENCES sessions(session_id) per the
--     migration 001 schema-choice note (sessions.session_id is TEXT).
--
-- GRANTs:
--   Service-role only, matching migrations 012/013. The encoding record is
--   learner-personal (their reasoning + their own words) — same sensitivity
--   tier as scores + memories. Per the 2026-10-30 rule, new tables need
--   explicit GRANTs or supabase-js returns 42501. Do NOT grant to
--   anon/authenticated — the server is the only reader/writer on the
--   authenticated user's behalf.
-- =====================================================================


-- =====================================================
-- 1. fluency_nodes — one row per stable node (current state)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.fluency_nodes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id          uuid REFERENCES public.projects(id) ON DELETE CASCADE,  -- NULL for standalone
  scope_id            text NOT NULL,        -- project_id::text (project) OR session_id (standalone)
  node_key            text NOT NULL,
  parent_node_key     text,
  type                text,                 -- 'trunk' | 'leaf'  (Scott-pending: who populates)
  consolidation_state text NOT NULL DEFAULT 'built_not_consolidated',
  is_unlocked         boolean NOT NULL DEFAULT true,   -- field only; semantics → Spec B
  is_thin             boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  -- exactly one scope: a project node has project_id; a standalone node does not
  CONSTRAINT fluency_nodes_one_scope CHECK (
    (project_id IS NOT NULL AND scope_id = project_id::text)
    OR (project_id IS NULL)
  ),
  UNIQUE (scope_id, node_key)               -- cross-session identity (D2); powers UPSERT dedup (AC2)
);

CREATE INDEX IF NOT EXISTS idx_fluency_nodes_scope_id
  ON public.fluency_nodes(scope_id);
CREATE INDEX IF NOT EXISTS idx_fluency_nodes_project_id
  ON public.fluency_nodes(project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fluency_nodes_user_id
  ON public.fluency_nodes(user_id);


-- =====================================================
-- 2. fluency_node_traces — append-only versioned trace
-- =====================================================
CREATE TABLE IF NOT EXISTS public.fluency_node_traces (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id           uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  version_index     integer NOT NULL,       -- 1 on first write, +1 per rewrite (AC7/AC15)
  verbatim_snippet  text,                    -- the single most important; learner's exact words (AC4)
  reasoning_trace   text,                    -- built/regenerated reasoning (repair writes new versions)
  encoding_metadata jsonb,                   -- Scott-pending Q3: analogy-landed / struggle / corrections
  source_session_id text NOT NULL REFERENCES public.sessions(session_id) ON DELETE CASCADE,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (node_id, version_index)            -- append-only; no in-place edits (AC7 history retained)
);

CREATE INDEX IF NOT EXISTS idx_fluency_node_traces_node_id
  ON public.fluency_node_traces(node_id);


-- =====================================================
-- 3. sessions.encoding_status — loading bar + record-pending retry
-- =====================================================
-- null = not applicable (not closed / pre-feature) · 'pending' · 'complete' · 'failed'
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS encoding_status text;


-- =====================================================
-- 4. RLS + GRANTs — service_role only
-- =====================================================
ALTER TABLE public.fluency_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fluency_node_traces ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.fluency_nodes TO service_role;
GRANT SELECT, INSERT ON public.fluency_node_traces TO service_role;   -- append-only: no UPDATE/DELETE
