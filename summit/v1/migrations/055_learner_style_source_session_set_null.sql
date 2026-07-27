-- =====================================================================
-- Migration 055 — learner_style_nodes.source_session_id: durability fix
-- Date: 2026-07-25
-- Author: Taylor (ruling) / Claude (SQL drafting)
-- Refs: bug #91 / shared-todo #163; intent-check finding 2026-07-25.
-- (Renumbered 054→055: the concurrent #121 W3 world-state work took 054.)
-- =====================================================================
-- Problem (intent-check catch on committed f8fafa8):
--   migration 051 declared
--     source_session_id text NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE
--   The column's own comment calls it mere "provenance" (the session that LAST
--   wrote the node), yet ON DELETE CASCADE tied each DURABLE cross-project style
--   trait's life to that one transient session. Prune/expire the session and the
--   "durable" trait — the whole point of the table — silently vaporizes, so a
--   later project's A1/A2 loses a style it was relying on with no signal.
--   Verified live 2026-07-25: constraint learner_style_nodes_source_session_id_fkey
--   is currently ON DELETE CASCADE (confdeltype='c'); table exists (051 applied).
--
-- Fix:
--   Make source_session_id NULLABLE and switch the FK to ON DELETE SET NULL.
--   The trait now OUTLIVES its source session (provenance just goes null on a
--   session delete). db.applyStyleNodeOps still writes source_session_id non-null
--   on every add/update op, so live provenance is unchanged; only a session
--   deletion is affected — it nulls the pointer instead of deleting the trait.
--   (user_id's FK stays ON DELETE CASCADE — a node SHOULD die with its user.)
--
-- Safety: table is dormant (A4 #178 prompt not yet emitting ops in prod), so
--   there are ~0 rows; DROP NOT NULL never violates existing data. Idempotent.
-- =====================================================================

ALTER TABLE public.learner_style_nodes
  ALTER COLUMN source_session_id DROP NOT NULL;

ALTER TABLE public.learner_style_nodes
  DROP CONSTRAINT IF EXISTS learner_style_nodes_source_session_id_fkey;

ALTER TABLE public.learner_style_nodes
  ADD CONSTRAINT learner_style_nodes_source_session_id_fkey
  FOREIGN KEY (source_session_id)
  REFERENCES public.sessions(session_id)
  ON DELETE SET NULL;
