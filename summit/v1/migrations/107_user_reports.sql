-- =====================================================================
-- 107 — user_reports: the "report a bug or idea" button's inbox
-- =====================================================================
-- IN ONE LINE: one row per thing a user typed into the feedback box in the
-- account menu, kept so a report survives an email that never arrives.
--
-- CONTEXT (2026-09-19, Taylor). There was no in-product way to tell us anything.
-- A pilot learner who hits a bug has to find Taylor. This is the smallest thing
-- that fixes that: a menu item, a box, a send button.
--
-- WHY A TABLE AND NOT JUST THE EMAIL
--   The email (Resend, same path as signup alerts) is how Taylor FINDS OUT. The
--   row is how the report SURVIVES — RESEND_API_KEY unset in an environment, a
--   5xx from Resend, a mail rule that files it away. The write happens first and
--   the email is fire-and-forget after it, so a mail failure never costs the
--   report and never fails the user's submit.
--
-- WHAT IS STORED, AND WHY EACH FIELD
--   message    — what they typed. User content, capped at 4000 chars server-side.
--   kind       — 'bug' | 'idea', from the two radio buttons. Triage only.
--   page       — the path they were on when they opened the box. A bug report
--                without a page is most of a bug report.
--   user_id    — null for a signed-out reporter. NOT a foreign key on purpose:
--                deleting an account (project_summit_account_deletion) walks a
--                table list by name, and a hard FK here would either block that
--                delete or silently take the report with it.
--   email      — the reporter's address IF they are signed in, copied at write
--                time so a reply is possible after the account is gone. A
--                signed-out reporter is not asked for one; anonymous feedback is
--                better than no feedback.
--
-- AUDIT — PII. message + email are user content and go to Resend, an external
--   service, exactly as the signup alert already does. This table is therefore
--   NOT readable by the research roles; it is operator-only. Do not add it to a
--   consent-filtered view: consent covers learning transcripts, and a person
--   typing "this button is broken" has not consented to anything.
--
-- AUDIT: no dedupe and no rate column. The rate limit lives on the endpoint
--   (5 per 10 min per IP). A double-click writes two rows; two rows is cheap and
--   a dropped report is not.

CREATE TABLE IF NOT EXISTS public.user_reports (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind       text NOT NULL DEFAULT 'bug' CHECK (kind IN ('bug', 'idea')),
  message    text NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
  page       text,
  user_id    uuid,
  email      text,
  user_agent text
);

-- Newest first is the only read this table has.
CREATE INDEX IF NOT EXISTS idx_user_reports_created_at
  ON public.user_reports (created_at DESC);

-- RLS ON with NO policies: anon and authenticated hold the project-wide default
-- grants on every new table here, so without this an anon key could read the whole
-- inbox through PostgREST. service_role bypasses RLS, which is how the server writes.
ALTER TABLE public.user_reports ENABLE ROW LEVEL SECURITY;

-- Migration 076-era GRANT rule (project_supabase_data_api_grant_change): a NEW
-- table on this project needs explicit grants or supabase-js returns 42501.
GRANT SELECT, INSERT, UPDATE ON public.user_reports TO service_role;
-- UPDATE because account deletion DE-IDENTIFIES these rows (nulls user_id and
-- email) rather than deleting them. See the block in db.js deleteAccount.

-- No SELECT for the research roles. See the PII note above.

COMMENT ON TABLE public.user_reports IS
  'One row per submission from the "Report a bug or idea" item in the account menu. '
  'Operator-only: contains user-typed content and, for signed-in reporters, their email. '
  'Never expose through a research view. The row is written before the alert email is '
  'sent, so a mail failure loses the notification and never the report.';
