-- =====================================================================
-- Migration 050 — rename master_gameplan JSON key `bridging_world` -> `spine`
-- Date: 2026-07-17
-- Author: Taylor (decision) / Claude (SQL drafting)
-- =====================================================================
-- Why:
--   Todo #121 W2. The immersive world Agent 2 captures for a project was stored
--   under the key `bridging_world`, but the spec and every live A1/A2/A3 prompt
--   (updated 2026-07-08/07-17) call it `spine`. That name split is how the world
--   "stayed invisible for two months" — A3 looks for `spine`, the data had
--   `bridging_world`, so returning sessions found no world and improvised one.
--
--   The schema (schemas/gameplan.json + schemas/master_gameplan.json) is being
--   renamed to `spine` in the same change. This migration moves the EXISTING
--   rows so those projects' A3 finds their world under the new key. Verified at
--   authoring time: exactly 4 live projects carry a top-level `bridging_world`
--   object in master_gameplan and NONE carry `spine`:
--     Physics (757ede28), Econ (ccb08d5e), Week 2/The Motion (a290ee63),
--     ECONOMICS CH 34-35 (2171ad37).
--
-- Fix:
--   For every project whose master_gameplan has a top-level `bridging_world`
--   key, copy that value to `spine` and drop `bridging_world`. `mastery_archetype`
--   is NOT backfilled here (Scott's call, per the wiring doc).
--
-- Safety: idempotent / re-runnable — the WHERE clause only touches rows that
--   still have `bridging_world`, and `- 'bridging_world'` after the copy makes a
--   second run a no-op. Only rewrites rows that actually have the key. No schema
--   (DDL) change — this is a data move on the jsonb column. Old stored gameplans
--   are not re-validated on read, so no validator interaction.
--
--   NOTE: this renames only the TOP-LEVEL key on the master_gameplan object.
--   Per-session gameplans (stored elsewhere / ephemeral) are not migrated —
--   they are regenerated per session and the schema rename covers new writes.
--
-- Apply via Supabase Dashboard SQL Editor (or MCP apply_migration where write
-- access is available).
-- =====================================================================

UPDATE public.projects
SET master_gameplan =
      (master_gameplan - 'bridging_world')
      || jsonb_build_object('spine', master_gameplan -> 'bridging_world')
WHERE master_gameplan ? 'bridging_world';
