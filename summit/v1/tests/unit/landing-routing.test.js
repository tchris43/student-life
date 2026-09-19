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

// ---- Instructor branch (Taylor 2026-07-29, prof-UX walkthrough) ----
// Promotes the old localStorage-only `summit_role` toggle to a durable
// profiles.is_instructor. Without it an instructor lands on the STUDENT
// dashboard every login and professor.html is unreachable except by URL.

test('decideLanding: onboarded instructor → /professor.html', () => {
  // Counter-example: dropping the isInstructor branch sends every prof to the
  // student dashboard on every login (the reported bug).
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: true, isInstructor: true }),
    LANDING_PATHS.instructor
  );
});

test('decideLanding: instructor with 0 credits + no course → /professor.html, NOT the Probe funnel', () => {
  // A brand-new prof who has created nothing yet still looks like a "free
  // explorer" on credits/course. Counter-example: ordering the instructor branch
  // AFTER the free-explorer branch drops a first-login prof into student Probe.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: false, isInstructor: true }),
    LANDING_PATHS.instructor
  );
});

test('decideLanding: consent gate still beats the instructor branch', () => {
  // Legal gate stays highest-priority. Counter-example: placing isInstructor
  // above consentSeenAt would let an unconsented prof skip /intro.html.
  assert.equal(
    decideLanding({ consentSeenAt: null, onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: true, isInstructor: true }),
    LANDING_PATHS.consent
  );
});

test('decideLanding: welcome gate still beats the instructor branch', () => {
  // Counter-example: an instructor flagged mid-onboarding would skip the
  // remaining first-run flow and never get onboarding_completed stamped.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: false, creditBalance: 0, isBypass: false, hasAnyCourse: false, isInstructor: true }),
    LANDING_PATHS.welcome
  );
});

test('decideLanding: isInstructor absent/undefined behaves exactly as false (back-compat)', () => {
  // Every pre-migration profile reads undefined here. Counter-example: a truthy
  // default would route the entire existing user base to the instructor home.
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: false }),
    LANDING_PATHS.chat
  );
  assert.equal(
    decideLanding({ consentSeenAt: 't', onboardingCompleted: true, creditBalance: 0, isBypass: false, hasAnyCourse: false, isInstructor: null }),
    LANDING_PATHS.chat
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
  getInstructorRole: db.getInstructorRole,
  setInstructorRole: db.setInstructorRole,
  getLatestTermsAcceptance: db.getLatestTermsAcceptance,
};

// The re-acceptance gate (2026-08-28) went live with a floor set, so a user with
// NO acceptance row is walled at /legal/accept.html before any of the routing
// below is reachable. Every test in this file is about the routing AFTER the legal
// gates, so the default mock is a user who is current. The gate has its own
// coverage in legal-reacceptance.test.js, plus the endpoint test at the bottom.
//
// DERIVED, not hardcoded (Taylor 2026-09-19). These were literal '2026-08-28'
// strings, which meant every future MINIMUM bump silently broke this file: the
// terms rewrite on 2026-09-18 moved the floor past them, so a user this file
// calls "current" was walled at /legal/accept.html and two routing tests failed
// for a reason that had nothing to do with routing. Reading CURRENT keeps the
// mock honest by construction — a bump moves the mock with it.
//
// AUDIT: this deliberately does NOT weaken the gate's own coverage. Nothing here
// asserts the gate fires; that lives in legal-reacceptance.test.js and in the
// no-acceptance-row endpoint test below, both of which pin real dates on purpose.
const { CURRENT } = require('../../lib/legal-versions.js');
const CURRENT_ACCEPTANCE = { terms: CURRENT.terms, privacy: CURRENT.privacy };
function restoreDb() {
  Object.assign(db, ORIGINAL);
}

// Applied by every endpoint test that expects to get PAST the legal gate.
function mockLegallyCurrent() {
  db.getLatestTermsAcceptance = async () => CURRENT_ACCEPTANCE;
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
  mockLegallyCurrent();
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
  mockLegallyCurrent();
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal((await res.json()).landing, '/onboarding/welcome.html');
});

test('GET /api/me/landing: instructor → /professor.html (endpoint reads getInstructorRole)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProfile = async (userId) => ({ userId, creditBalance: 0, totalPaidSessions: 0, isBypass: false, onboardingCompleted: true });
  db.getMyState = async () => ({ consentSeenAt: '2026-06-01T00:00:00Z', hasActivity: false });
  db.userHasAnyCourse = async () => false;
  mockLegallyCurrent();
  db.getInstructorRole = async () => true;
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u-prof' } });
  assert.equal(res.status, 200);
  // Counter-example: if the endpoint forgot to forward the role into
  // decideLanding, the pure function would be right and the app still broken.
  assert.equal((await res.json()).landing, '/professor.html');
});

test('GET /api/me/landing: NO acceptance row → /legal/accept.html (the gate fires end to end)', async (t) => {
  // The pure branch is covered in legal-reacceptance.test.js; this proves the
  // ENDPOINT actually reads the acceptance and hands it to decideLanding. Without
  // it, the gate could be correct and simply never wired, which is the failure
  // mode you would not notice until nobody was ever asked to accept anything.
  //
  // COUNTER-EXAMPLE: delete the needsLegalReacceptance line from the /api/me/landing
  // handler in server.js and this fails while every other test here still passes.
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProfile = async () => ({ onboardingCompleted: true, creditBalance: 5, isBypass: true });
  db.getMyState = async () => ({ consentSeenAt: '2026-06-01T00:00:00Z', hasActivity: true });
  db.userHasAnyCourse = async () => true;
  db.getInstructorRole = async () => false;
  db.getLatestTermsAcceptance = async () => ({ terms: null, privacy: null });
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).landing, '/legal/accept.html');
});

test('GET /api/me/landing: LEGAL_REACCEPT_DISABLED=1 lets the same user straight through', async (t) => {
  // The kill switch has to work without a deploy, which means it has to work at
  // request time rather than at module load. COUNTER-EXAMPLE: read the env var into
  // a const at the top of server.js and this fails.
  t.after(() => { restoreDb(); delete process.env.LEGAL_REACCEPT_DISABLED; });
  db.isEnabled = () => true;
  db.getProfile = async () => ({ onboardingCompleted: true, creditBalance: 5, isBypass: true });
  db.getMyState = async () => ({ consentSeenAt: '2026-06-01T00:00:00Z', hasActivity: true });
  db.userHasAnyCourse = async () => true;
  db.getInstructorRole = async () => false;
  db.getLatestTermsAcceptance = async () => ({ terms: null, privacy: null });
  process.env.LEGAL_REACCEPT_DISABLED = '1';
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal((await res.json()).landing, '/onboarding/dashboard.html');
});

test('GET /api/me/landing: role read fails (e.g. migration 061 not applied) → still routes, as a student', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProfile = async (userId) => ({ userId, creditBalance: 5, totalPaidSessions: 1, isBypass: false, onboardingCompleted: true });
  db.getMyState = async () => ({ consentSeenAt: '2026-06-01T00:00:00Z', hasActivity: true });
  db.userHasAnyCourse = async () => false;
  mockLegallyCurrent();
  db.getInstructorRole = async () => false;   // what the fail-soft read returns on error
  const res = await fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  // Counter-example: reading the column inside getProfile instead would make an
  // unapplied migration return null → 500 here AND break the paywall gate, probe
  // chat and chat routing (getProfile's other ~9 consumers).
  assert.equal((await res.json()).landing, '/onboarding/dashboard.html');
});

// ---- GET /api/me/role ----

test('GET /api/me/role: returns the stored flag', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getInstructorRole = async () => true;
  const res = await fetch(`${baseUrl}/api/me/role`, { headers: { 'X-Test-User-Id': 'u-prof' } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).instructor, true);
});

test('GET /api/me/role: no auth → 401', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  const res = await fetch(`${baseUrl}/api/me/role`);
  assert.equal(res.status, 401);
});

// ---- POST /api/me/role ----

test('POST /api/me/role: no auth → 401', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  const res = await fetch(`${baseUrl}/api/me/role`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instructor: true }),
  });
  assert.equal(res.status, 401);
});

test('POST /api/me/role: writes the flag for the CALLING user only', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  let call = null;
  db.setInstructorRole = async (userId, isInstructor) => { call = { userId, isInstructor }; return true; };
  const res = await fetch(`${baseUrl}/api/me/role`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u-role' },
    body: JSON.stringify({ instructor: true }),
  });
  assert.equal(res.status, 200);
  // Counter-example: taking a userId from the BODY would let any signed-in user
  // flip another account's role.
  assert.deepEqual(call, { userId: 'u-role', isInstructor: true });
});

test('POST /api/me/role: instructor:false switches back to student (toggle is two-way)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  let call = null;
  db.setInstructorRole = async (userId, isInstructor) => { call = { userId, isInstructor }; return true; };
  const res = await fetch(`${baseUrl}/api/me/role`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u-role' },
    body: JSON.stringify({ instructor: false }),
  });
  assert.equal(res.status, 200);
  // Counter-example: coercing with `!!body.instructor || true`, or ignoring
  // false, would trap a user in the instructor view with no way back.
  assert.equal(call.isInstructor, false);
});

test('POST /api/me/role: non-boolean instructor → 400', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  const res = await fetch(`${baseUrl}/api/me/role`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u-role' },
    body: JSON.stringify({ instructor: 'yes' }),
  });
  assert.equal(res.status, 400);
});

// ---- POST /api/me/complete-onboarding ----

test('POST /api/me/complete-onboarding: {isInstructor:true} also stamps the role', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  let roleCall = null;
  db.setOnboardingCompleted = async () => true;
  db.setInstructorRole = async (userId, isInstructor) => { roleCall = { userId, isInstructor }; return true; };
  const res = await fetch(`${baseUrl}/api/me/complete-onboarding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u-new-prof' },
    body: JSON.stringify({ isInstructor: true }),
  });
  assert.equal(res.status, 200);
  // Counter-example: if welcome.html's "I teach a course" choice didn't persist,
  // the prof's very first login after onboarding lands on the student dashboard.
  assert.deepEqual(roleCall, { userId: 'u-new-prof', isInstructor: true });
});

test('POST /api/me/complete-onboarding: no body → role untouched (learner paths unchanged)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  let roleCalled = false;
  db.setOnboardingCompleted = async () => true;
  db.setInstructorRole = async () => { roleCalled = true; return true; };
  const res = await fetch(`${baseUrl}/api/me/complete-onboarding`, {
    method: 'POST',
    headers: { 'X-Test-User-Id': 'u-learner' },
  });
  assert.equal(res.status, 200);
  // Counter-example: defaulting to setInstructorRole(false) would silently
  // demote an existing instructor who re-runs any onboarding terminal action.
  assert.equal(roleCalled, false);
});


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


// =====================================================================
// Migration 099 — a SUBSCRIBER is not a free explorer
// =====================================================================
// The `chat` ('/?probe=1') branch reads "0 credits" as "free tier", which held
// while credits were the only paid path. A $7.99/mo subscriber holds ZERO
// credits by design, so before this they landed in the free Probe funnel on
// every sign-in — and ?probe=1 sets explicitProbe, which /api/chat honours
// BEFORE its own subscription check, leaving the paid product unreachable by the
// normal route. Silent, because the probe works.
//
// Counter-example: each fails if hasActiveSubscription is dropped from
// decideLanding or from the /api/me/landing call site.

test('decideLanding: active subscriber with 0 credits → dashboard, NOT the probe', () => {
  const landing = decideLanding({
    consentSeenAt: '2026-09-01T00:00:00Z',
    onboardingCompleted: true,
    creditBalance: 0,
    isBypass: false,
    hasAnyCourse: false,
    isInstructor: false,
    hasActiveSubscription: true,
  });
  assert.equal(landing, LANDING_PATHS.dashboard);
});

test('decideLanding: 0 credits and NO subscription still goes to the probe funnel', () => {
  const landing = decideLanding({
    consentSeenAt: '2026-09-01T00:00:00Z',
    onboardingCompleted: true,
    creditBalance: 0,
    isBypass: false,
    hasAnyCourse: false,
    isInstructor: false,
    hasActiveSubscription: false,
  });
  assert.equal(landing, LANDING_PATHS.chat, 'the freemium funnel must be unchanged');
});

// Back-compat: every caller written before this parameter existed omits it, and
// must route exactly as it did before.
test('decideLanding: omitting hasActiveSubscription routes as it did pre-099', () => {
  const landing = decideLanding({
    consentSeenAt: '2026-09-01T00:00:00Z',
    onboardingCompleted: true,
    creditBalance: 0,
    isBypass: false,
    hasAnyCourse: false,
    isInstructor: false,
  });
  assert.equal(landing, LANDING_PATHS.chat);
});
