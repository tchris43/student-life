-- =====================================================
-- 091 — Discord signup alert moves from Render into the database
-- =====================================================
--
-- IN ONE LINE: a trigger on interest_signups posts the Discord alert itself,
-- because Render's outbound IP is throttled by Discord's edge and cannot.
--
-- WHY
-- Demo signups alerted Discord from server.js (notifyDiscordSignup). On
-- 2026-08-25 that stopped working: HTTP 429 on every attempt. Proven at the
-- network layer, not guessed -- the same webhook URL posting to the same
-- channel succeeds from a laptop and fails from Render, so the webhook, the
-- URL, and the channel are all fine. Discord's edge is rate-limiting Render's
-- SHARED outbound IP, which Summit does not control and cannot fix in code.
-- Retry/backoff does not help; these blocks last hours.
--
-- Two prof signups were affected. Both rows are safely in the table -- the
-- alert was always fire-and-forget, so nothing was lost except the ping.
--
-- WHAT THIS CHANGES
-- The alert now fires from Postgres over pg_net, which leaves Supabase's
-- network rather than Render's. Second benefit, independent of the outage:
-- the ping is bound to the INSERT, so it can no longer be skipped by a code
-- path that forgets to call it or swallows its own failure.
--
-- THE WEBHOOK URL IS NEVER IN THIS FILE
-- It is a secret -- anyone holding it can post to the channel. It lives in
-- Supabase Vault under the name below, set once by hand in the SQL editor:
--
--   select vault.create_secret('<webhook url>', 'discord_interest_webhook_url');
--
-- Unset = this trigger no-ops, mirroring how an unset env var disabled the
-- old path. That is deliberate: a missing secret must never fail a signup.
--
-- AFTER APPLYING: unset DISCORD_INTEREST_WEBHOOK_URL in the Render env, or
-- every signup alerts twice once Render's IP block eventually lifts.

-- 1. pg_net -- async HTTP from Postgres. Lives in the extensions schema per
--    Supabase convention.
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;


-- 2. The alert function.
--
-- SECURITY DEFINER because reading vault.decrypted_secrets requires privileges
-- the trigger's caller does not have. search_path is pinned so a caller cannot
-- shadow vault or net with their own schema and capture the secret.
CREATE OR REPLACE FUNCTION public.notify_discord_interest()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault, extensions
AS $$
DECLARE
  v_url     text;
  v_content text;
BEGIN
  SELECT decrypted_secret INTO v_url
    FROM vault.decrypted_secrets
   WHERE name = 'discord_interest_webhook_url'
   LIMIT 1;

  -- Secret absent => alerts disabled. Same contract as the old unset env var.
  IF v_url IS NULL OR v_url = '' THEN
    RETURN NULL;
  END IF;

  -- Mirrors the message the Render path sent, so the channel reads the same
  -- before and after this cutover.
  v_content := '**New Summit demo signup** ' || E'\U0001F3D4'
    || E'\n**Email:** ' || coalesce(NEW.email, '(none)')
    || coalesce(E'\n**Note:** ' || NEW.notes, '')
    || E'\n**Source:** ' || coalesce(NEW.source, 'unknown');

  -- AUDIT: allowed_mentions.parse=[] hard-disables ALL mention parsing. notes
  -- and email are user-typed and reach Discord verbatim, so an injected
  -- "@everyone" in the note would otherwise ping the whole server. Carried
  -- over from server.js deliberately -- do not drop it when editing the body.
  --
  -- jsonb_build_object does the JSON escaping, so a quote or backslash in a
  -- note cannot malform the payload (that is a 400 from Discord, silent here).
  --
  -- net.http_post queues and returns immediately; it does not wait on Discord.
  PERFORM net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body    := jsonb_build_object(
                 'content', v_content,
                 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)
               ),
    timeout_milliseconds := 3000
  );

  RETURN NULL;  -- AFTER trigger; return value is ignored
END;
$$;


-- 3. The trigger.
--
-- AFTER INSERT so a failed alert can never roll back a signup -- the row is
-- the thing that matters and the ping is best-effort, exactly as before.
--
-- WHEN clause matches server.js: declines carry no email and get no alert.
DROP TRIGGER IF EXISTS trg_notify_discord_interest ON public.interest_signups;

CREATE TRIGGER trg_notify_discord_interest
  AFTER INSERT ON public.interest_signups
  FOR EACH ROW
  WHEN (NEW.declined = false AND NEW.email IS NOT NULL)
  EXECUTE FUNCTION public.notify_discord_interest();


-- 4. Lock the function down. It can read a secret, so only the owner and the
--    trigger's own execution path should be able to call it directly.
REVOKE ALL ON FUNCTION public.notify_discord_interest() FROM public, anon, authenticated;
