// Unit tests for first-run routing (lib/landing.js decideLanding) +
// GET /api/me/landing + POST /api/me/complete-onboarding.
//
// Strategy mirrors paywall-gate.test.js:
//   - Pure decideLanding tested directly (no server, no DB).
//   - Endpoints tested against the real Express app in-process (app.listen(0)),
//     with db.* methods mocked (db is a mutable CommonJS object) and
//     SUMMIT_TEST_AUTH=1 + X-Test-User-Id to skip real JWT validation.
//
// Origin: Taylor 2026-06-03 — learner/instructor first-run routing + access-code
// path to full Summit.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { decideLanding, LANDING_PATHS } = require('../../lib/landing.js');
const db = require('../../db.js');
const { app } = require('../../server.js');

// =====================================================================
// PURE: decideLanding decision table
// =====================================================================
// The 4 branches ARE the product routing rules (Taylor 2026-06-03). Each test
// names the counter-example: the code change that would break it.

test('decideLanding: no consent → /intro.html (highest-priority gate)', () => {
  // Even fully-onboarded + paid: consent gate wins. Counter-example: dropping
  // the consentSeenAt branch would skip the legal gate for a stale-consent user.
  assert.equal(
    decideLanding({ consentSeenAt: null, onboardingCompleted: true, creditBalance: 99, isBypass: true, hasAnyCourse: true }),
    LANDING_PATHS.consent
  );
});

test('decideLanding: consent but not onboarded → /onboarding/welcome.html', () => {
  // Counter-example: removing the onboardingCompleted branch sends a brand-new
  // user straight to chat/dashboard, skipping the role-choice page entirely.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: false, creditBalance: 0, isBypass: false, hasAnyCourse: false }),
    LANDING_PATHS.welcome
  );
});

test('decideLanding: onboarded free explorer (0 credits, no bypass, no course) → / (chat/Probe)', () => {
  // Counter-example: dropping `!hasAnyCourse` (or flipping to >=0) would route
  // free explorers to the dashboard instead of the Probe funnel.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: false }),
    LANDING_PATHS.chat
  );
});

test('decideLanding: onboarded, 0 credits but ENROLLED in a course → dashboard', () => {
  // The "enrolled → dashboard even with 0 credits" rule (Taylor: probe-then-
  // paywall inside course sessions). Counter-example: omitting hasAnyCourse from
  // the chat branch would dump an enrolled student into Probe on every login.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: true }),
    LANDING_PATHS.dashboard
  );
});

test('decideLanding: onboarded with credits → dashboard', () => {
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 5, isBypass: false, hasAnyCourse: false }),
    LANDING_PATHS.dashboard
  );
});

test('decideLanding: onboarded bypass user (0 credits) → dashboard', () => {
  // Bypass (Taylor/Scott, code redeemers) → full Summit. Counter-example:
  // checking creditBalance before isBypass would send a 0-credit bypass user to Probe.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: true, hasAnyCourse: false }),
    LANDING_PATHS.dashboard
  );
});

// =====================================================================
// ENDPOINTS: spawn app + mock db
// =====================================================================

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProfile: db.getProfile,
  getMyState: db.getMyState,
  userHasAnyCourse: db.userHasAnyCourse,
  setOnboardingCompleted: db.setOnboardingCompleted,
};
function restoreDb() {
  Object.assign(db, ORIGINAL);
}

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

// ---- GET /api/me/landing ----

test('GET /api/me/landing: no auth → 401 sign_in_required', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  const res = await fetch(`${baseUrl}/api/me/landing`); // no X-Test-User-Id
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'sign_in_required');
});

test('GET /api/me/landing: db disabled → defaults to dashboard (no 503)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => false;
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).landing, '/onboarding/dashboard.html');
});

test('GET /api/me/landing: profile missing → 500 profile_missing', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProfile = async () => null;
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'profile_missing');
});

test('GET /api/me/landing: onboarded free explorer → / (wires decideLanding to the endpoint)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProfile = async (userId) => ({ userId, creditBalance: 0, totalPaidSessions: 0, isBypass: false, onboardingCompleted: true });
  db.getMyState = async () => ({ consentSeenAt: '2026-06-01T00:00:00Z', hasActivity: false });
  db.userHasAnyCourse = async () => false;
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  // Counter-example: if the endpoint passed hasAnyCourse=true by mistake, or
  // ignored onboardingCompleted, this would be dashboard/welcome instead of the
  // Probe funnel. (Free explorer lands on the Probe funnel — ?probe=1 since
  // 2026-06-09 so the problem-seeded probe auto-opens.)
  assert.equal((await res.json()).landing, '/?probe=1');
});

test('GET /api/me/landing: not-yet-onboarded → /onboarding/welcome.html', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProfile = async (userId) => ({ userId, creditBalance: 0, totalPaidSessions: 0, isBypass: false, onboardingCompleted: false });
  db.getMyState = async () => ({ consentSeenAt: '2026-06-01T00:00:00Z', hasActivity: false });
  db.userHasAnyCourse = async () => false;
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal((await res.json()).landing, '/onboarding/welcome.html');
});

// ---- POST /api/me/complete-onboarding ----

test('POST /api/me/complete-onboarding: no auth → 401', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  const res = await fetch(`${baseUrl}/api/me/complete-onboarding`, { method: 'POST' });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'sign_in_required');
});

test('POST /api/me/complete-onboarding: db disabled → 503', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => false;
  const res = await fetch(`${baseUrl}/api/me/complete-onboarding`, {
    method: 'POST',
    headers: { 'X-Test-User-Id': 'u1' },
  });
  assert.equal(res.status, 503);
});

test('POST /api/me/complete-onboarding: success → calls setOnboardingCompleted, returns {success:true}', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  let calledWith = null;
  db.setOnboardingCompleted = async (userId) => { calledWith = userId; return true; };
  const res = await fetch(`${baseUrl}/api/me/complete-onboarding`, {
    method: 'POST',
    headers: { 'X-Test-User-Id': 'u-complete' },
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).success, true);
  // Counter-example: if the endpoint didn't pass req.user_id, the flag would be
  // written for the wrong (or no) user and the user would loop on welcome.html.
  assert.equal(calledWith, 'u-complete');
});

test('POST /api/me/complete-onboarding: db throws → 500 complete_onboarding_failed', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.setOnboardingCompleted = async () => { throw new Error('boom'); };
  const res = await fetch(`${baseUrl}/api/me/complete-onboarding`, {
    method: 'POST',
    headers: { 'X-Test-User-Id': 'u1' },
  });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'complete_onboarding_failed');
});
