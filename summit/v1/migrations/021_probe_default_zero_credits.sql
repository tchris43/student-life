-- Migration 021: Probe Mode becomes the default free tier
--
-- New users start at 0 credits so the chat-handler entry routing
-- (creditBalance === 0 && !isBypass, server.js ~L1280) sends them to Probe
-- (the free diagnostic) on their first session. Paid users who exhaust their
-- credits drop back to 0 and get Probe free again — the credit system stays
-- coherent. Bypass users (Taylor, Scott) still skip Probe and get Full Summit
-- for testing regardless of balance.
--
-- Supersedes the pre-pivot default of 1 ("one free Full Summit session"), which
-- predated the 2026-06-01 Probe Mode pivot and made the Probe tier unreachable
-- for organic signups. Both the column default AND the handle_new_auth_user
-- trigger hard-coded 1; this changes both to 0.
--
-- Origin: Taylor 2026-06-03, demo-sprint Day 1.
--
-- No GRANT needed (altering an existing column + replacing an existing
-- function; not a new table).

ALTER TABLE public.profiles
  ALTER COLUMN credit_balance SET DEFAULT 0;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (user_id, credit_balance, total_paid_sessions, is_bypass)
  VALUES (NEW.id, 0, 0, false)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$function$;
