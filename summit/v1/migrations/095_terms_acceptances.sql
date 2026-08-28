-- =====================================================================
-- 095 — terms_acceptances: a record that the user actually agreed
-- =====================================================================
-- IN ONE LINE: signup asks the user to tick "I accept the Terms of Service and
-- Privacy Policy" and, until now, that tick lived only in the browser — this
-- table is the first place the agreement is written down.
--
-- CONTEXT (Taylor 2026-08-28). The signup page gained a real acceptance
-- checkbox the same day (public/onboarding/signup.html), replacing a green line
-- that ASSERTED agreement from a sessionStorage flag. The AUDIT comment left on
-- that change named the remaining hole: there was no terms_accepted_at anywhere,
-- and no record of WHICH version was accepted. If a dispute ever turned on "did
-- they agree, and to what", the answer existed in the UI and nowhere else.
--
-- =====================================================================
-- APPEND-ONLY, NOT A COLUMN ON profiles — deliberate
-- =====================================================================
-- A `profiles.terms_accepted_at` column answers "have they agreed" and loses the
-- history the moment the Terms change and the user re-accepts: the original
-- acceptance date is overwritten by the new one. For a legal record that is the
-- wrong trade. One row per acceptance keeps every agreement the user ever made,
-- and "have they accepted the current version" is still one indexed query.
--
-- VERSIONING is the document's effective date, the string printed at the top of
-- the page the user actually read ('2026-08-28' today, on both documents). Terms
-- and Privacy are versioned SEPARATELY because they can move independently, even
-- though today they move together.
--
--   ⚠ THE VERSION IS CLIENT-REPORTED. The browser sends the version string its
--   own copy of the page displayed, because that — not the server's current
--   value — is what the human saw, and a cached page showing older text should
--   not be recorded as acceptance of newer terms. accepted_at is stamped
--   server-side and cannot be forged. A user who tampers with the version string
--   only corrupts their own record.
--
-- UNIQUE (user_id, terms_version, privacy_version) + ON CONFLICT DO NOTHING:
-- the write is best-effort and fires on a path that can retry, so re-accepting
-- the same pair of documents must not accumulate duplicate rows. Accepting a NEW
-- version writes a new row, which is the case we care about keeping.
--
-- DELIBERATELY NOT COLLECTED: IP address and user-agent. A commercial signup
-- record often carries both. Summit's privacy position is to collect the
-- narrowest thing that does the job, and widening it is a ruling Taylor makes,
-- not a default this migration takes. Revisit if counsel asks for it.
--
-- ON DELETE CASCADE: the acceptance dies with the account, matching every other
-- profile-scoped record here. It is a record of a consent, not an obligation
-- that outlives the person who gave it.
--
-- GRANT is service_role only — the row is written by the server on the user's
-- behalf and never touched by the browser directly. Per the 2026-10-30 Data API
-- grant change, a new table gets no grants unless this file says so.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.terms_acceptances (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version    text NOT NULL,
  privacy_version  text NOT NULL,
  source           text NOT NULL DEFAULT 'signup',  -- where the tick happened
  accepted_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, terms_version, privacy_version)
);

CREATE INDEX IF NOT EXISTS idx_terms_acceptances_user_id
  ON public.terms_acceptances(user_id);

GRANT SELECT, INSERT ON public.terms_acceptances TO service_role;

COMMENT ON TABLE public.terms_acceptances IS
  'Append-only record that a user ticked the acceptance box for the Terms of Service '
  'and Privacy Policy (migration 095, 2026-08-28). One row per (user, terms version, '
  'privacy version); re-accepting the same pair is a no-op, accepting a new version '
  'adds a row. Versions are the documents'' effective dates as DISPLAYED to the user '
  '(client-reported on purpose); accepted_at is stamped server-side.';
