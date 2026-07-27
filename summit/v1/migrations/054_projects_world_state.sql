-- =====================================================================
-- Migration 054 — projects.world_state (todo #121 W3)
-- Date: 2026-07-25
-- Author: Taylor (design) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   The "current world state" slot for the world-carries-forward wiring (W3).
--   Every session lives inside a committed world (the `spine`); this column holds
--   that world's CURRENT state — a single free-form note, overwritten at each
--   session close (end_loop.world_state) and delivered to Agent 2's next-session
--   synthesis so the episode opens WHERE THE WORLD STOOD instead of restarting.
--   AGNOSTIC: the code never interprets it or branches on the mastery mode; the
--   prompts own the contents.
--
--   ONE value per project (overwrite, not append). Nullable: pre-W3 projects, and
--   any session where the tutor emits no note, have it NULL — the next synthesis
--   just opens the world fresh (fail-soft, byte-identical to today's behavior).
--
-- GRANTs:
--   None needed — new COLUMN on the EXISTING `projects` table (inherits its
--   column/table grants; the 2026-10-30 rule is about new TABLES returning 42501).
--   No RLS change.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS world_state text;

COMMENT ON COLUMN public.projects.world_state IS
  'Todo #121 W3: the project world''s CURRENT state — a free-form note written by '
  'the tutor at session close (end_loop.world_state) and delivered to Agent 2 next '
  'synthesis so the episode continues instead of restarting. Agnostic; overwritten '
  'each session; NULL when no note emitted (opens fresh, fail-soft).';
