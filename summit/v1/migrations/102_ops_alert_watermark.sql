-- =====================================================================
-- 102 — ops_alert_watermark: what we have already told someone about
-- =====================================================================
-- IN ONE LINE: one row, holding the set of ops problems an alert email has
-- already gone out for, so the alerter reports NEW trouble instead of
-- re-reading the whole backlog every time it wakes up.
--
-- CONTEXT (2026-09-15, branch `ops-alerts`). The ops page (/ops.html) answers
-- "is anything wrong right now", but only when a human looks at it. During a
-- live class nobody is looking, which is the entire point of pilot week. The
-- alerter (lib/ops-alerts.js) re-reads db.getOpsSnapshot() on an interval and
-- emails when something new shows up.
--
-- WHY THIS TABLE EXISTS AT ALL
--   The snapshot is a CURRENT-STATE read, not an event stream. A failed carve
--   stays failed; a stranded session stays stranded. Without a memory of what
--   has already been reported, every single run re-sends the same list, and
--   the first run after any deploy re-sends the entire world. That is the fast
--   way to teach the only person receiving these to filter them to trash.
--
-- WHY A DATABASE ROW AND NOT PROCESS MEMORY
--   Render restarts the process on every deploy, on every crash, and on its own
--   schedule. An in-memory watermark resets to empty each time, and an empty
--   watermark means "nothing has been reported yet" — i.e. exactly the re-send
--   storm above, triggered by the most routine event in the system. The
--   filesystem is no better: Render's disk is ephemeral too.
--
-- WHY ONE ROW WITH A JSONB SET, RATHER THAN A ROW PER ALERTED ITEM
--   The set is small and bounded — the snapshot's own reads cap at 50 rows per
--   section, so it holds at most ~150 short strings — and the alerter always
--   needs the WHOLE set at once to answer "is this one new". One row makes that
--   a single read and a single write, and makes the module trivially fakeable in
--   tests. A row-per-item table would buy per-item queries nothing ever asks for.
--
-- WHY A KEY SET AND NOT A TIMESTAMP
--   A timestamp watermark cannot express these signals. A session becomes
--   STRANDED ten minutes after `probe_scoring_started_at`, so by the time it is
--   worth alerting on, its own timestamp is already older than any watermark a
--   previous run would have written — it would be filtered out and never
--   reported. Same for a hung carve, whose age is the very thing that makes it
--   hung. Identity, not recency, is what distinguishes new trouble here.
--
-- AUDIT: last-write-wins with no locking. Safe because exactly one caller
-- exists (a single boot-time interval in server.js) and Summit runs one Render
-- instance. If a second instance is ever added, two alerters could each see the
-- same item as new and send it twice — annoying, not dangerous, and the fix at
-- that point is a conditional update on `updated_at`, not a redesign.

CREATE TABLE IF NOT EXISTS public.ops_alert_watermark (
  -- Single-row table. The CHECK is the enforcement: there is no second row to
  -- accidentally read instead, and no "which row is current" question.
  id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- { seen: string[], lastSentAt: string|null }. Keys are the alerter's own
  -- identity strings (e.g. 'stranded:<session_id>'), opaque to SQL on purpose —
  -- the shape belongs to lib/ops-alerts.js, which is where it is tested.
  --
  -- NO LEARNER CONTENT, ever. Keys are ids, statuses and error class names.
  state      jsonb NOT NULL DEFAULT '{"seen":[],"lastSentAt":null}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): a NEW
-- table on this project needs explicit grants or supabase-js returns 42501.
GRANT SELECT, INSERT, UPDATE ON public.ops_alert_watermark TO service_role;

-- No SELECT for the research roles. This is operator bookkeeping, and the row
-- carries session ids that are not consent-filtered.

COMMENT ON TABLE public.ops_alert_watermark IS
  'One row. The set of ops problems an alert email has already been sent for, plus when the '
  'last email went out (migration 102, branch ops-alerts 2026-09-15). Read and written only by '
  'lib/ops-alerts.js. A key SET rather than a timestamp because a stranded session or a hung '
  'carve is defined by being OLD, so its own timestamp always predates any prior watermark.';
