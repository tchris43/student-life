-- =====================================================================
-- Migration 051 — learner_style_nodes (durable cross-project learner style)
-- Date: 2026-07-23
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   The durable, user-global home for "how this learner likes to learn"
--   (bug #91 / shared-todo #163). A4 already writes a per-session "how this
--   learner learns" note into project-scoped learner_memories, but that
--   mixes durable traits with session-specific state and never promotes to
--   a global home — so every NEW project re-derives the style cold and the
--   learner (e.g. Scott) re-asserts it each session.
--
--   Scott's pedagogy ruling (#148): A4 emits a SEPARATE durable learner_style
--   field, refined over time. Taylor's refinement (#178): the style is a
--   TABLE of discrete style NODES per learner, mutated by explicit A4 ops:
--     - APPEND — a genuinely new trait  ("likes examples as numbers/data")
--     - UPDATE — refine an existing node ("story-format" -> "research-data")
--     - DELETE — a trait the learner drops ("don't care about stories")
--   A1 surfaces these as a prior-to-confirm on a returning/new-project
--   learner ("last time you went verse by verse — same today?"), never a
--   silent lock (style may be domain-dependent — #148 Q2).
--
-- Schema choice notes (all four locked by Taylor 2026-07-23):
--   - USER-GLOBAL identity: UNIQUE (user_id, node_key). Style is one pool
--     per learner (NOT project- or domain-scoped) — A1 confirms per project
--     rather than the store branching by domain. A nullable `domain` tag can
--     be added later if that proves too coarse; cheap additive migration.
--   - node_key is text: the stable id an UPDATE/DELETE op targets. Who mints
--     it (A4-assigned slug vs server-assigned) is Scott-pending (#178); the
--     COLUMN is text either way, so the table survives both answers. The
--     (user_id, node_key) UNIQUE powers the op UPSERT (append = insert,
--     refine = update on conflict).
--   - SOFT-DELETE via is_active: A4 is an LLM emitting delete ops, so a wrong
--     delete must be recoverable + auditable, not vaporize a real trait. The
--     retrieve path filters is_active = true; a DELETE op flips the flag.
--     No DELETE grant is issued — the row is never hard-removed by the app.
--   - source_session_id + consent kept, mirroring learner_memories/scores
--     sensitivity tier (learner-personal). source_session_id records the
--     session that LAST wrote the node (updated on each op), for provenance.
--   - NO per-node history: an UPDATE overwrites style_text in place;
--     updated_at + is_active are enough. (Contrast fluency_node_traces, which
--     is append-only because drill history is load-bearing there; style
--     history is not.)
--   - style_text length is capped server-side (short trait sentences, target
--     <500 chars), NOT via a DB CHECK — mirrors migration 013's choice so an
--     over-long A4 emission is skipped/trimmed in code rather than hard-
--     failing the write on a constraint.
--
-- GRANTs:
--   Service-role only, matching migrations 013/036. Learner-personal style is
--   the same sensitivity tier as memories + scores. Per the 2026-10-30 rule,
--   new tables need explicit GRANTs or supabase-js returns 42501. Do NOT
--   grant to anon/authenticated — the server is the only reader/writer on the
--   authenticated user's behalf. No DELETE grant (soft-delete only).
-- =====================================================================


-- =====================================================
-- 1. learner_style_nodes — one row per durable style node
-- =====================================================
CREATE TABLE IF NOT EXISTS public.learner_style_nodes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  node_key          text NOT NULL,             -- stable id for update/delete (minter TBD — #178)
  style_text        text NOT NULL,             -- durable trait, e.g. "examples from research data, not stories"
  is_active         boolean NOT NULL DEFAULT true,   -- soft-delete: a DELETE op flips this to false
  source_session_id text NOT NULL REFERENCES public.sessions(session_id) ON DELETE CASCADE,  -- last session to write this node
  consent           boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, node_key)                    -- user-global identity; powers the op UPSERT
);

-- Hot read path: the retrieve block pulls one user's active nodes.
CREATE INDEX IF NOT EXISTS idx_learner_style_nodes_user_active
  ON public.learner_style_nodes(user_id) WHERE is_active;


-- =====================================================
-- 2. RLS + GRANT — service_role only (no DELETE: soft-delete)
-- =====================================================
ALTER TABLE public.learner_style_nodes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.learner_style_nodes TO service_role;
