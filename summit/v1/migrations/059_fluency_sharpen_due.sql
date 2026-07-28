-- =====================================================================
-- Migration 059 — fluency_nodes.sharpen_due (#195 item 7, channel b)
-- Date: 2026-07-28
-- Author: Taylor (ruling: Option A — dedicated marker) / Claude (SQL drafting)
-- =====================================================================
-- Purpose:
--   #195 item 7 routes TERM / POLISH gaps (the learner holds the concept, only
--   the word or the wording is missing) to the Fluency drill queue instead of
--   session teaching depth — so Summit stops re-teaching a whole concept just to
--   fix a vocabulary word (Scott's "a fortiori ate three sessions").
--
--   This boolean is the "needs sharpening" marker for ONE node:
--     - SET true  by Agent 4's record_score.fluency_gaps routing
--       (server.js scoreSession → db.markFluencyNodesSharpenDue).
--     - READ by lib/fluency-queue.js buildQueue to RAISE the node's due-ness
--       (bump it to At-risk so it surfaces even if strength math would call it
--       Done / Not-yet-automatic). It never DEMOTES an already-top Unknown node.
--     - CLEARED (→ false) when the node is next drilled (db.appendFluencyRep),
--       after which the normal reps/decay strength math governs again.
--
--   A DEDICATED column (NOT the existing is_thin / is_partial) so that ONLY
--   routed term/polish gaps move in the queue — isolated blast radius. Taylor
--   2026-07-28 (Option A: dedicated marker over reusing an existing flag).
--
--   Backward-compatible: buildQueue treats a missing/false value as "no bump",
--   so existing queue callers that don't select this column are unaffected.
--
-- GRANTs:
--   None needed — a new COLUMN on the EXISTING `fluency_nodes` table inherits the
--   table's service_role grants (migration 036). The 2026-10-30 42501 rule is
--   about new TABLES. No RLS change.
-- =====================================================================

ALTER TABLE public.fluency_nodes
  ADD COLUMN IF NOT EXISTS sharpen_due boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.fluency_nodes.sharpen_due IS
  '#195 item 7: term/polish-gap "needs sharpening" marker. Set by Agent 4 '
  'record_score.fluency_gaps routing, read by lib/fluency-queue.js to raise '
  'due-ness (bump to At-risk), cleared on next drill (appendFluencyRep). '
  'Dedicated (not is_thin/is_partial) to isolate blast radius.';
