'use strict';

// Pure routing decision for where a user lands after signing in (magic-link) or
// after accepting consent. Dependency-free + side-effect-free so it unit-tests
// without spawning a server or touching the DB. The caller (GET /api/me/landing)
// gathers the inputs and returns { landing } to the client pages, which
// window.location.replace() to it.
//
// Ordering matters — earlier branches are higher-priority gates:
//   1. No consent yet                                   → /intro.html  (legal gate, first)
//   2. Onboarding not completed                         → /onboarding/welcome.html (role choice)
//   3. Free explorer (0 credits, not bypass, no course) → /  (chat → server routes to Probe)
//   4. Everyone else (paid / bypass / has a course)     → /onboarding/dashboard.html
//
// Why no stored role: per Taylor 2026-06-03 the learner/instructor answer is
// purely navigational at decision time. "Has any course" + credits/bypass are
// the durable signals — an instructor created a course → has a course →
// dashboard; an enrolled learner → has a course → dashboard (probe-then-paywall
// inside course sessions, per the pivot); a free explorer → neither → Probe.
const LANDING_PATHS = {
  consent: '/intro.html',
  welcome: '/onboarding/welcome.html',
  // Free explorer → the Probe funnel. ?probe=1 makes the chat page open the
  // problem-seeded probe directly (agent poses the seed problem first). Required
  // since Probe skips intake (2026-06-09) — without it the probe wouldn't
  // auto-open. KNOWN LIMITATION: a returning free user with an in-progress probe
  // restarts fresh on each login (cross-login resume is a follow-up; a
  // within-session refresh still resumes because ?probe=1 is stripped on load).
  chat: '/?probe=1',
  dashboard: '/onboarding/dashboard.html',
};

function decideLanding({ consentSeenAt, onboardingCompleted, creditBalance, isBypass, hasAnyCourse }) {
  if (!consentSeenAt) return LANDING_PATHS.consent;
  if (!onboardingCompleted) return LANDING_PATHS.welcome;
  if (creditBalance === 0 && !isBypass && !hasAnyCourse) return LANDING_PATHS.chat;
  return LANDING_PATHS.dashboard;
}

module.exports = { decideLanding, LANDING_PATHS };
