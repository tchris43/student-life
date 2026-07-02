-- =====================================================================
-- Migration 043 — Fluency sentence bank (drill runtime TD3)
-- Date: 2026-07-02
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   The per-learner "sentence bank" (TD3, from the drill prompt's P14.5
--   sharpening mechanic). As the learner drills, the agent pressure-tests and
--   polishes each load-bearing link toward the learner's OWN sharpest phrasing
--   — never authored by the AI. Those sharpened sentences are stored here so:
--     (a) the speed round checks the learner's timed production against their
--         own stored sharp link (TD4 — deterministic near-match, no LLM), and
--     (b) they seed the own-words nudge (P9).
--
--   This is a natural extension of the versioned, rewritable encoding trace
--   (T1/T2) — stored encoding, not new machinery — kept in its own table
--   because it is per-LINK (a node/chain has multiple load-bearing links),
--   whereas fluency_node_traces is per-node.
--
-- Schema choice notes:
--   - link_key: the agent-supplied name for a load-bearing link within the
--     node (the prompt rotates which link it asks; each is scored against its
--     own stored sharp form). A node with a single link still uses a link_key.
--   - VERSIONED, append-only (consistent with T2 / fluency_node_traces): when
--     the learner later produces a tighter version of their own link, a new
--     row is appended; the latest version_index is "current." History retained.
--   - More than one accepted crystallization per link is allowed for the rare
--     learner with two equally-consolidated forms — they are simply the most
--     recent versions across (node_id, link_key) rows; the match checker (TD4)
--     accepts a production matching ANY current sharp form for the link.
--   - Per-learner by construction: node_id already scopes to one learner's
--     node (via fluency_nodes). Never a shared canonical key.
--   - source_drill_session_id: provenance (which drill produced it); nullable,
--     text, matching fluency_reps.drill_session_id.
--
-- GRANTs:
--   Service-role only (append-only: SELECT, INSERT), matching the other
--   fluency log tables (039). Per the 2026-10-30 new-table GRANT rule.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.fluency_sentence_bank (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id                uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  link_key               text NOT NULL,        -- agent-named load-bearing link within the node
  sharp_sentence         text NOT NULL,        -- the learner's OWN sharpest phrasing (never AI-authored)
  version_index          integer NOT NULL,     -- 1 on first, +1 per re-sharpen; latest = current
  source_drill_session_id text,                -- provenance; nullable
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (node_id, link_key, version_index)    -- append-only; no in-place edits (history retained)
);

CREATE INDEX IF NOT EXISTS idx_fluency_sentence_bank_node_link
  ON public.fluency_sentence_bank(node_id, link_key);

ALTER TABLE public.fluency_sentence_bank ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.fluency_sentence_bank TO service_role;   -- append-only
