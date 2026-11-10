-- 117 — user_reports.session_id: which scan a piece of feedback is about
-- =====================================================================
-- IN ONE LINE: the probe and report pages' feedback boxes send the scan's session
-- id with what the student typed, so "the second gap is wrong" can be read against
-- that exact report.
--
-- NULLABLE ON PURPOSE. The account-menu box (migration 107) has no session, and
-- neither does a signed-out visitor. Plain text, matching sessions.session_id; no
-- foreign key, so deleting a session (account deletion) never fails on feedback.
--
-- APPLY TO BOTH staging and prod. Until it is applied, the server's insert for a
-- box that sends a session id fails (logged '[db] addUserReport insert failed') and
-- the feedback survives only as the alert email. The account-menu box is unaffected:
-- it never sends session_id.

ALTER TABLE public.user_reports ADD COLUMN IF NOT EXISTS session_id text;

CREATE INDEX IF NOT EXISTS idx_user_reports_session_id
  ON public.user_reports (session_id) WHERE session_id IS NOT NULL;
