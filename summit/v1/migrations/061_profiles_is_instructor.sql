-- 061_profiles_is_instructor.sql
--
-- Durable instructor role.
--
-- WHY: until now the learner/instructor answer was purely navigational and was
-- never stored (deliberate, Taylor 2026-06-03) — settings.html kept it in
-- localStorage under `summit_role`. Consequence found in Taylor's 2026-07-29
-- prof walkthrough: lib/landing.js has no way to know a user teaches, so every
-- instructor lands on the STUDENT dashboard on every login, professor.html is
-- unreachable except by typing the URL, and course.html / settings back-links
-- bounce to /onboarding/dashboard.html. localStorage also dies on a new device
-- or a cleared browser.
--
-- Additive + safe by default: existing rows read FALSE, so the entire current
-- user base routes exactly as it does today. Nothing reads this column until
-- decideLanding's instructor branch ships alongside it.
--
-- Written by: welcome.html "I teach a course" (via POST /api/me/complete-
-- onboarding {isInstructor:true}) and the settings.html Student/Instructor
-- toggle (via POST /api/me/role). Two-way — a user can always switch back.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_instructor boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.is_instructor IS
  'Navigational role: true = land on /professor.html instead of the student dashboard. Set from the welcome role choice + the settings toggle. Not an authorization boundary — course ownership is still enforced by requireCourseOwnership.';
