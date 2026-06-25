-- =====================================================================
-- Migration 039 — Fluency rep + speed logs (Spec C slice 1, T7–T9 + T12)
-- Date: 2026-06-25
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   The two append-only logs the consolidation runtime drills against. Both
--   scores (retention + automaticity) DERIVE from these on read — there are
--   deliberately NO score columns on fluency_nodes (full-derive: the logs are
--   the source of truth per T8; config tuning re-applies for free; no
--   lost-update race; scales for the per-learner on-demand access pattern).
--
--   - fluency_reps: one row per generative drill rep. Retention = half-life
--     retrievability folded from these (assistance-graded h + Bjork bonus).
--   - fluency_speed_items: one row per speed-round item, SEPARATE from reps
--     (no assistance factors). Automaticity = recency-weighted accuracy +
--     latency over these.
--
--   Depth is intentionally NOT modeled here — it is handled upstream in the
--   Summit session (Taylor, after Scott 2026-06-25).
--
-- Schema choice notes:
--   - assistance_level / outcome are text: the enum levels + outcome shape are
--     Scott's pedagogy (the nudge taxonomy) — stored as whatever the prompt
--     emits; the strength config maps them to multipliers.
--   - drill_session_id / speed_round_id are nullable until the drill-runtime
--     slice (T13) creates those sessions.
--   - latency_ms integer (milliseconds).
--   - Append-only: no UPDATE/DELETE grant; history retained in full (T7).
--
-- GRANTs: service-role only (learner-personal practice data, same tier as
--   scores/memories). Per the 2026-10-30 rule, new tables need explicit GRANTs.
-- =====================================================================


-- =====================================================
-- 1. fluency_reps — generative drill reps (retention source)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.fluency_reps (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id          uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  drill_session_id text,                 -- nullable until the drill-runtime slice (T13)
  assistance_level text,                 -- enum values = Scott's nudge taxonomy
  latency_ms       integer,
  outcome          text,                 -- shape = Scott's
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fluency_reps_node_id
  ON public.fluency_reps(node_id);


-- =====================================================
-- 2. fluency_speed_items — speed-round items (automaticity source)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.fluency_speed_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id        uuid NOT NULL REFERENCES public.fluency_nodes(id) ON DELETE CASCADE,
  speed_round_id text,                   -- nullable until the speed-round slice
  latency_ms     integer,
  correct        boolean,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fluency_speed_items_node_id
  ON public.fluency_speed_items(node_id);


-- =====================================================
-- 3. RLS + GRANTs — service_role only, append-only
-- =====================================================
ALTER TABLE public.fluency_reps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fluency_speed_items ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.fluency_reps TO service_role;          -- append-only
GRANT SELECT, INSERT ON public.fluency_speed_items TO service_role;   -- append-only
