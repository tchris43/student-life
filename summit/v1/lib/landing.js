'use strict';

// Pure routing decision for where a user lands after signing in (magic-link) or
// after accepting consent. Dependency-free + side-effect-free so it unit-tests
// without spawning a server or touching the DB. The caller (GET /api/me/landing)
// gathers the inputs and returns { landing } to the client pages, which
// window.location.replace() to it.
//
// Ordering matters — earlier branches are higher-priority gates:
//   1. No consent yet                                   → /intro.html  (legal gate, first)
//   1b. Behind on the Terms / Privacy Policy             → /legal/accept.html (re-consent)
//   2. Onboarding not completed                         → /onboarding/welcome.html (role choice)
//   3. Instructor                                       → /professor.html (instructor home)
//   4. Free explorer (0 credits, not bypass, no course) → /  (chat → server routes to Probe)
//   5. Everyone else (paid / bypass / has a course)     → /onboarding/dashboard.html
//
// Why there IS a stored role now (Taylor 2026-07-29, reverses the 2026-06-03
// "no stored role" call): the derived signals cannot distinguish a professor
// from a student. "Has any course" is true for an ENROLLED learner too, and a
// brand-new prof who hasn't created anything yet looks identical to a free
// explorer — so an instructor landed on the student dashboard every login and
// professor.html was reachable only by typing the URL. The role already existed
// in settings.html as a localStorage-only `summit_role` toggle; migration 061
// promotes it to profiles.is_instructor so the SERVER can route on it.
//
// AUDIT: is_instructor is NAVIGATIONAL ONLY — it decides which home page you
// see, never what you may read or write. Course access is still enforced by
// requireCourseOwnership / requireCourseAccess. A user who flips the settings
// toggle gains no authority; do NOT start gating data on this flag.
//
// The instructor branch sits BELOW the consent + onboarding gates (a prof still
// signs the legal gate and finishes first-run) and ABOVE the free-explorer
// branch (else a prof with 0 credits and no course yet — the first-login case —
// gets dumped into the student Probe funnel).
const LANDING_PATHS = {
  consent: '/intro.html',
  // Existing user who accepted an OLDER version of a document Taylor has since
  // marked as materially changed. Distinct from the consent gate above: that one
  // is for someone who has never agreed to anything, this one is for someone
  // whose agreement went stale. Sending a stale user to /intro.html instead would
  // walk them through first-run onboarding again.
  reaccept: '/legal/accept.html',
  welcome: '/onboarding/welcome.html',
  // Free explorer → the Probe funnel. ?probe=1 makes the chat page open the
  // problem-seeded probe directly (agent poses the seed problem first). Required
  // since Probe skips intake (2026-06-09) — without it the probe wouldn't
  // auto-open. KNOWN LIMITATION: a returning free user with an in-progress probe
  // restarts fresh on each login (cross-login resume is a follow-up; a
  // within-session refresh still resumes because ?probe=1 is stripped on load).
  chat: '/?probe=1',
  dashboard: '/onboarding/dashboard.html',
  instructor: '/professor.html',
};

function decideLanding({ consentSeenAt, onboardingCompleted, creditBalance, isBypass, hasAnyCourse, isInstructor, needsLegalReacceptance, hasActiveSubscription }) {
  if (!consentSeenAt) return LANDING_PATHS.consent;
  // BELOW the never-consented gate on purpose. A brand-new user has no consent
  // AND no acceptance row, and must go to /intro.html — not to a screen that
  // says the terms have changed since they last agreed, which they never did.
  // Absent/false (every caller written before this gate existed) reads as "fine",
  // so an old caller routes exactly as it did before.
  if (needsLegalReacceptance === true) return LANDING_PATHS.reaccept;
  if (!onboardingCompleted) return LANDING_PATHS.welcome;
  // Absent/null (every pre-migration-061 profile) must read as false, so the
  // existing user base routes exactly as before.
  if (isInstructor === true) return LANDING_PATHS.instructor;
  // A SUBSCRIBER IS NOT A FREE EXPLORER (migration 099).
  // This branch reads "0 credits" as "free tier", which was true while credits
  // were the only paid path. A $7.99/mo subscriber holds ZERO credits by design,
  // so without this they land in the free Probe funnel on EVERY sign-in — and
  // because ?probe=1 sets explicitProbe, /api/chat routes them to the probe
  // before the subscription check, so the paid product stays unreachable by the
  // normal route. Silent, because the probe works fine.
  //
  // Absent/undefined reads as false, so every caller written before this
  // parameter existed routes exactly as it did before.
  if (creditBalance === 0 && !isBypass && !hasAnyCourse && hasActiveSubscription !== true) {
    return LANDING_PATHS.chat;
  }
  return LANDING_PATHS.dashboard;
}

module.exports = { decideLanding, LANDING_PATHS };
