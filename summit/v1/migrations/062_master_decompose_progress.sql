-- =====================================================================
-- Migration 062 — projects.master_decompose_progress (map-reduce decompose)
-- Date: 2026-07-29
-- Author: Taylor (design decisions) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   Staging area for a MULTI-CHUNK decompose run. The Master-Decomposer has to
--   emit a decomposition for everything it reads in ONE tool call; on a large
--   multi-chapter source that call exceeds the output cap, truncates mid-JSON,
--   and the design session hangs (Scott's Isaiah 36-66, ~200k chars / 31
--   chapters, frozen 7h38m in phase=design_architect). The fix is to decompose
--   one chunk at a time and reconcile at the end. This column holds the
--   in-flight accumulation between those turns.
--
-- Shape:
--   {
--     "plan":   [ {"start":0,"end":90000,"label":"# Chapter 36"}, ... ],
--     "chunks": { "0": {"units":[...], "prose":"..."},
--                 "1": {"units":[...], "prose":"..."} }
--   }
--
--   `chunks` is KEYED BY CHUNK INDEX, deliberately NOT an append-only array.
--   The accumulate step is a read-modify-write, so a retry or a double-fire
--   (two tabs, a refresh, a retry racing the original) would append the same
--   chunk twice under an array — yielding duplicate unit_ids, which the master
--   validator rejects, torching the whole run's paid model calls. Keyed writes
--   are idempotent: re-running chunk 1 overwrites chunk 1. Taylor ruled this
--   after asking "if a chunk has to retry would this mess up?" — it would have.
--
--   `plan` is computed ONCE on the first chunk and reused for every later turn.
--   Never recompute it mid-run: if the learner re-uploads source between chunks,
--   recomputed boundaries would shift underneath the units already collected.
--   The source-upload path clears this column instead, so a re-upload restarts
--   decomposition cleanly rather than stitching two different plans together.
--
-- WHY A SEPARATE COLUMN (the load-bearing invariant):
--   The finished artifacts — master_decomposed_source (migration 053) and
--   master_decomposition (migration 058) — are written ONCE, atomically, at
--   reconcile. Partial work must never live in them, because the decompose gate
--   and the approve promotion check treat "those columns are populated" as
--   "decompose is done." If half-finished chunks landed there, approve would
--   promote a master missing a third of its units: the arc would look fine and
--   simply never teach the last chapters. Silent and expensive. Keeping partial
--   state in a DIFFERENT column makes that state unrepresentable rather than
--   guarded — the existing checks keep working untouched.
--
--   NULL for every existing project and for any single-chunk source (a source at
--   or under the chunk cap plans to one chunk and takes the current one-shot
--   path unchanged — 62 of 63 prod sources as of 2026-07-29).
--
-- GRANTs:
--   None needed — new COLUMN on the EXISTING `projects` table, which already
--   carries its column/table GRANTs (the 2026-10-30 rule is about new TABLES
--   returning 42501; a column inherits the table's grants). No RLS change.
-- =====================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS master_decompose_progress jsonb;

COMMENT ON COLUMN public.projects.master_decompose_progress IS
  'Map-reduce decompose staging: {plan:[{start,end,label}], chunks:{"<index>":{units,prose}}}. '
  'Keyed by chunk index so a retry overwrites instead of duplicating. Cleared at reconcile '
  'and on source re-upload. NULL for single-chunk sources and every pre-2026-07-29 project. '
  'NEVER treat a non-null value here as a completed decomposition — completion is '
  'master_decomposed_source + master_decomposition being populated.';
