-- =====================================================================
-- 104 — ops_dismissals: what the operator has already dealt with
-- =====================================================================
-- IN ONE LINE: one row, holding the set of ops problems Taylor has clicked
-- "clear" on, so the page shows what is NEW since he last looked instead of
-- the same backlog forever.
--
-- CONTEXT (2026-09-18). /ops.html is a CURRENT-STATE read: a failed carve stays
-- failed, a stranded session stays stranded. There is no "resolved" column on
-- any of them, and there should not be — those rows are the evidence. But
-- without a way to set them aside, the page permanently shows every problem
-- that has ever happened, and a page that is always red is a page nobody reads.
-- Pilot week is exactly when that matters.
--
-- WHY THIS IS SEPARATE FROM ops_alert_watermark (migration 102)
--   They look identical and they are not. The watermark is the ALERTER's memory
--   of what it has emailed about. This is the OPERATOR's memory of what he has
--   handled. Collapsing them means clearing a row on the page also suppresses
--   the alert email for it — so a problem Taylor glanced at and dismissed goes
--   silent forever, including when it recurs during a class. Two memories,
--   because two different things are being remembered.
--
-- WHY DISMISSING NEVER DELETES
--   Nothing here touches the underlying rows. A dismissal is a note that says
--   "I have seen this one"; the failed carve, the stranded session and the
--   degraded score stay exactly where they are, because they are what a
--   post-mortem reads. This is also why there is no "delete" on the page: the
--   button says CLEAR and it means clear from view.
--
-- WHY IT COMES BACK
--   Keys are per-item and carry the thing's identity (e.g. 'carves:<id>',
--   'stranded:<session_id>'). A NEW failure has a new key and is therefore never
--   hidden by an old dismissal. The same session going stranded a second time
--   after being fixed keeps its id, which is the one case a dismissal could mask
--   a real recurrence — accepted deliberately, and the reason the page shows a
--   "N cleared" count with an undo rather than hiding the fact that anything was
--   cleared at all.
--
-- WHY ONE ROW WITH A JSONB SET
--   Same reasoning as 102, which has held up: the set is small and bounded (the
--   snapshot's own reads cap at 50 rows per section), it is always read and
--   written whole, and a row-per-dismissal table buys nothing but joins. The
--   difference from 102 is that this set needs PRUNING — see below.
--
-- AUDIT: the set is pruned on write against the keys currently in the snapshot.
--   Without that it grows forever, since a dismissed item's key lives on long
--   after the item has aged out of the 24-hour and 50-row windows the snapshot
--   reads. Pruning also makes recurrence work correctly: an item that leaves the
--   snapshot and comes back is un-dismissed, because its key was dropped while
--   it was gone.
--
-- AUDIT: last-write-wins, single instance, exactly as 102. Two operators
--   clearing different sections in the same second could lose one of the two
--   dismissals. The cost is a row reappearing once; the fix if it ever matters
--   is a conditional update on updated_at, not a redesign.

CREATE TABLE IF NOT EXISTS public.ops_dismissals (
  -- Single-row table, same shape as ops_alert_watermark. The CHECK is the
  -- enforcement: no second row to read by accident.
  id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- { cleared: string[] }. Keys are the ops page's own identity strings, opaque
  -- to SQL on purpose.
  --
  -- NO LEARNER CONTENT, ever. Keys are ids, statuses and error class names —
  -- the same rule 102 carries, for the same reason.
  state      jsonb NOT NULL DEFAULT '{"cleared":[]}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): a NEW
-- table on this project needs explicit grants or supabase-js returns 42501.
GRANT SELECT, INSERT, UPDATE ON public.ops_dismissals TO service_role;

-- No SELECT for the research roles. Operator bookkeeping, and the keys carry
-- session ids that are not consent-filtered.

COMMENT ON TABLE public.ops_dismissals IS
  'One row. The set of ops problems the operator has cleared from view on /ops.html. '
  'Never deletes the underlying rows, and is pruned against the live snapshot on every '
  'write so an item that recurs is shown again. Separate from ops_alert_watermark on '
  'purpose: that one is what the ALERTER has emailed about, this is what a HUMAN has '
  'handled, and clearing the page must never silence an alert.';
