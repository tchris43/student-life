-- 096: account de-identification (the auth-schema half of account deletion)
--
-- IN ONE LINE: scrubs every identifier off an auth user and kills its logins,
-- WITHOUT deleting the row, so payment references that point at it survive.
--
-- WHY NOT JUST DELETE THE AUTH USER
--   The published privacy policy (§8) promises "delete or de-identify", and (§4 of
--   the compliance packet) retains payment references for 7 years. Those two pull
--   opposite ways: `credit_grants.user_id` and `code_redemptions.user_id` are
--   ON DELETE CASCADE, so deleting the auth row would destroy the Stripe
--   `payment_intent_id` audit trail — the one outcome accounting law forbids.
--   Taylor ruled 2026-08-28: take the DE-IDENTIFY branch. The row stays as an
--   opaque key; everything that identifies a person comes off it.
--
-- WHY SECURITY DEFINER
--   supabase-js cannot reach the `auth` schema at all, and `auth.identities`
--   carries the email TWICE (a real column plus `identity_data->>'email'`).
--   A JS-only scrub via auth.admin.updateUserById would miss both. This runs as
--   the definer so db.js can call it over rpc().
--
-- WHAT IT DOES NOT DO
--   It touches NOTHING in `public`. All learner content is deleted by
--   db.deleteAccount() BEFORE this is called. This is the last step, not the
--   whole job.

CREATE OR REPLACE FUNCTION public.deidentify_auth_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_existed    boolean;
  v_identities integer;
  v_sessions   integer;
  v_email      text;
BEGIN
  SELECT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) INTO v_existed;
  -- Captured BEFORE the scrub: auth.audit_log_entries can only be found by email.
  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
  IF NOT v_existed THEN
    RETURN jsonb_build_object('deidentified', false, 'reason', 'no such user');
  END IF;

  -- IDENTITIES FIRST. This is where the email actually lives for an email/password
  -- signup, and deleting the row is cleaner than scrubbing the JSON: it also makes
  -- the account permanently unable to authenticate, which is the point.
  DELETE FROM auth.identities WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_identities = ROW_COUNT;

  -- Kill live logins. Without this the user stays signed in on any open tab and
  -- keeps a valid JWT until it expires, which would let them act as a deleted user.
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  GET DIAGNOSTICS v_sessions = ROW_COUNT;
  -- AUDIT: auth.refresh_tokens.user_id is `character varying`, NOT uuid — the one
  -- table in the auth schema that differs. Without the ::text cast this raises
  -- "operator does not exist: character varying = uuid" and aborts the whole
  -- function, so the de-identification would fail entirely on first real use.
  -- Verified against the live schema 2026-08-28.
  DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id::text;
  DELETE FROM auth.mfa_factors    WHERE user_id = p_user_id;  -- carries phone + secret
  DELETE FROM auth.one_time_tokens WHERE user_id = p_user_id;

  -- flow_state carries the user id alongside provider access/refresh tokens.
  DELETE FROM auth.flow_state WHERE user_id = p_user_id;

  -- AUDIT: audit_log_entries has NO user_id column — the only handle on it is the
  -- email inside `payload`, plus the IP address of every login, signup and recovery
  -- event. So it MUST be purged here, while the email is still readable; once the
  -- UPDATE below lands there is no way left to find these rows at all.
  -- Caught by the 2026-08-28 intent-check. Verified against the live auth schema:
  -- payload is json (not jsonb), hence the ->> on a cast.
  DELETE FROM auth.audit_log_entries
   WHERE payload::jsonb->>'actor_id' = p_user_id::text
      OR lower(payload::jsonb->>'actor_username') = lower(v_email);

  -- Now the user row. The email becomes a non-routable placeholder on the
  -- .invalid reserved TLD (RFC 2606) so it can never reach a real inbox, and it
  -- stays UNIQUE because it embeds the uuid.
  --
  -- AUDIT: banned_until is set far out rather than using deleted_at, because
  -- Supabase treats deleted_at as soft-delete state it may reconcile itself.
  -- The ban is what actually refuses a token mint.
  UPDATE auth.users SET
    email                     = 'deleted-' || p_user_id::text || '@deleted.invalid',
    encrypted_password        = NULL,
    email_change              = '',
    email_change_token_new    = '',
    email_change_token_current= '',
    confirmation_token        = '',
    recovery_token            = '',
    reauthentication_token    = '',
    phone                     = NULL,
    phone_change              = '',
    phone_change_token        = '',
    raw_user_meta_data        = '{}'::jsonb,
    raw_app_meta_data         = jsonb_build_object('deleted_at', now()),
    banned_until              = now() + interval '100 years',
    updated_at                = now()
  WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'deidentified',      true,
    'identities_removed', v_identities,
    'sessions_revoked',   v_sessions
  );
END;
$$;

-- Server-only. Never reachable from a browser: the anon/authenticated roles are
-- deliberately not granted, so a learner cannot de-identify anybody, themselves
-- included. The request arrives at support@ and a human runs the procedure.
REVOKE ALL ON FUNCTION public.deidentify_auth_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deidentify_auth_user(uuid) TO service_role;

COMMENT ON FUNCTION public.deidentify_auth_user(uuid) IS
  'Account deletion, auth half. Scrubs identifiers + kills logins WITHOUT deleting '
  'the auth row, so credit_grants payment references survive their 7-year retention. '
  'Call only AFTER db.deleteAccount() has removed the public-schema content.';
