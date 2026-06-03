-- Migration 022: onboarding-completed flag for first-run routing
--
-- Adds profiles.onboarding_completed — a single boolean that gates the new
-- first-run "welcome" landing page (/onboarding/welcome.html), where the user
-- chooses learner/instructor (or applies an access code) and gets routed.
--
--   false = user has NOT been through the welcome flow → the post-login router
--           (lib/landing.js decideLanding) sends them to /onboarding/welcome.html
--   true  = onboarded → router sends them to their normal landing (dashboard,
--           or chat/Probe for a free learner with no course)
--
-- We deliberately do NOT store which role they picked. Per Taylor 2026-06-03,
-- the learner/instructor answer is purely navigational at decision time; the
-- durable signals we route on afterward are credit_balance + is_bypass + "has
-- any course" (managed or enrolled), which already encode everything routing
-- needs (an instructor created a course → has a course → dashboard; a free
-- explorer has neither credits nor a course → chat/Probe; an access-code
-- redeemer gains credits/bypass → dashboard).
--
-- Backfill: every EXISTING profile predates this flow, so they are marked
-- onboarding_completed = true (they must NOT be bounced to the welcome page on
-- their next login). The column DEFAULT is false, so genuinely-new signups
-- (inserted by the handle_new_auth_user trigger, which does not set this
-- column) get false and see the welcome flow.
--
-- RUN ONCE. The backfill UPDATE is not re-run-safe — re-running it after new
-- users have signed up would mark not-yet-onboarded users as onboarded and
-- skip their welcome flow.
--
-- Origin: Taylor 2026-06-03, demo-sprint Day 1.
--
-- No GRANT needed (adding a column to an existing table; service_role already
-- has full DML on public.profiles from migration 001).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT false;

-- Backfill existing users as already-onboarded (they predate the welcome flow).
UPDATE public.profiles
  SET onboarding_completed = true
  WHERE onboarding_completed = false;
