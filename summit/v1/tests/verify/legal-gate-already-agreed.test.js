// @covers A5
//
// REPORTED (Taylor, 2026-09-19): "possible — confirm whether users who already
// accepted terms are being routed to /legal/accept.html again."
//
// THE CONFIRMATION, in plain words: the gate is doing what it was told to. A user
// who has accepted the CURRENT documents is NOT walled — the tests below prove it
// end to end. What Taylor saw is the deliberate consequence of commit `7bd5f8d`
// ("legal: ship the credits-to-subscription terms, and move the floor with them"),
// which moved BOTH `CURRENT.terms` and `MINIMUM.terms` to 2026-09-18. Moving the
// MINIMUM is what re-asks everybody, by design (lib/legal-versions.js). So this is
// a CHARACTERIZATION file: it pins the behaviour that is already correct so a future
// edit cannot break it silently, rather than driving a fix.
//
// Per CLAUDE.md the must-fail-first rule does not apply to characterization tests;
// the substitute discipline is a documented counter-example per test, and each one
// below names the code change that turns it red.
//
// Concern A5 (register) is the CONVERSE of A4. A4 is "the gate is bypassed after a
// legal edit" — an unaccepted user gets in. A5 is "the gate over-fires" — a current
// user is walled anyway, which reads to a pilot learner as a login loop. The two
// fail in opposite directions and one test cannot cover both, which is why the
// anti-disable case is in this file too.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { CURRENT, MINIMUM } = require('../../lib/legal-versions.js');
const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProfile: db.getProfile,
  getMyState: db.getMyState,
  userHasAnyCourse: db.userHasAnyCourse,
  getInstructorRole: db.getInstructorRole,
  getLatestTermsAcceptance: db.getLatestTermsAcceptance,
  getSubscription: db.getSubscription,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

// A fully settled, paying, onboarded account. Everything about this user says
// "send me to the dashboard" — so if the response is /legal/accept.html, the legal
// gate is the only thing that could have put it there. That isolation is the point.
function seedSettledUser() {
  db.isEnabled = () => true;
  db.getProfile = async () => ({
    userId: 'u-agreed', onboardingCompleted: true, creditBalance: 5,
    totalPaidSessions: 1, isBypass: false, consentResearch: true,
  });
  db.getMyState = async () => ({
    consentSeenAt: '2026-06-01T00:00:00Z', consentResearch: true,
    consentMemory: true, hasActivity: true,
  });
  db.userHasAnyCourse = async () => true;
  db.getInstructorRole = async () => false;
  db.getSubscription = async () => null;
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

/** @returns {Promise<{ status: number, body: { landing?: string, error?: string } }>} */
function landing(userId = 'u-agreed') {
  return fetch(`${baseUrl}/api/me/landing`, { headers: { 'X-Test-User-Id': userId } })
    .then(async (res) => ({ status: res.status, body: /** @type {any} */ (await res.json()) }));
}

// ── The reported symptom: an already-agreed user must get through ────────────

test('a user who accepted the CURRENT documents is NOT sent to /legal/accept.html', async (t) => {
  t.after(restoreDb);
  seedSettledUser();
  db.getLatestTermsAcceptance = async () => ({ terms: CURRENT.terms, privacy: CURRENT.privacy });

  const { status, body } = await landing();
  assert.equal(status, 200);
  assert.notEqual(body.landing, '/legal/accept.html',
    'an up-to-date user was re-asked to accept the terms');
  assert.equal(body.landing, '/onboarding/dashboard.html');

  // COUNTER-EXAMPLE: invert the comparison in legal-versions.documentsNeedingAcceptance
  // (`have > floor` instead of `have < floor`) and this goes red while A4's
  // no-acceptance-row test still passes — the gate would wall exactly the people it
  // should let through.
});

test('accepting EXACTLY the minimum floor clears the gate — the boundary, not just above it', async (t) => {
  t.after(restoreDb);
  seedSettledUser();
  db.getLatestTermsAcceptance = async () => ({ terms: MINIMUM.terms, privacy: MINIMUM.privacy });

  const { body } = await landing();
  assert.notEqual(body.landing, '/legal/accept.html',
    'a user sitting exactly on the floor was treated as behind it');

  // COUNTER-EXAMPLE: change `have < floor` to `have <= floor`. Every user who
  // accepted the current version is then permanently behind, and because
  // /legal/accept.html writes that same version, accepting does not clear it —
  // an inescapable loop. This is the off-by-one that makes the reported symptom
  // real rather than intentional, and it is the single most expensive way this
  // gate can fail.
});

test('a user ahead on one document and current on the other still gets through', async (t) => {
  t.after(restoreDb);
  seedSettledUser();
  // The two versions move independently (migration 095 / db.getLatestTermsAcceptance
  // takes the max per column, not the newest row).
  db.getLatestTermsAcceptance = async () => ({ terms: '2027-01-01', privacy: CURRENT.privacy });

  const { body } = await landing();
  assert.notEqual(body.landing, '/legal/accept.html');

  // COUNTER-EXAMPLE: comparing the pair as one concatenated string, or ordering on
  // a single column, re-walls a user who is strictly ahead.
});

test('accepting is idempotent from the gate’s side: a second identical acceptance changes nothing', async (t) => {
  t.after(restoreDb);
  seedSettledUser();
  let reads = 0;
  db.getLatestTermsAcceptance = async () => { reads += 1; return { terms: CURRENT.terms, privacy: CURRENT.privacy }; };

  const first = await landing();
  const second = await landing();
  assert.equal(first.body.landing, second.body.landing);
  assert.notEqual(second.body.landing, '/legal/accept.html');
  assert.equal(reads, 2, 'the gate should read acceptance per request, not cache it at module load');

  // COUNTER-EXAMPLE: caching the acceptance in a module-level const means a user who
  // JUST accepted is still walled until the process restarts — the loop again, but
  // only reproducible on a warm server.
});

// ── The anti-disable half: the gate must still fire on someone behind ────────

test('a user with NO acceptance row IS still sent to /legal/accept.html', async (t) => {
  t.after(restoreDb);
  seedSettledUser();
  db.getLatestTermsAcceptance = async () => ({ terms: null, privacy: null });

  const { body } = await landing('u-never-agreed');
  assert.equal(body.landing, '/legal/accept.html');

  // COUNTER-EXAMPLE: this is the test that stops the file passing by DISABLING the
  // gate. Delete the needsLegalReacceptance line from the /api/me/landing handler,
  // or set both MINIMUMs to null, and everything above stays green while this goes
  // red. (Duplicated on purpose from landing-routing.test.js — a verification file
  // has to be able to fail on its own.)
});

test('a user behind on ONE document is still sent to /legal/accept.html', async (t) => {
  t.after(restoreDb);
  seedSettledUser();
  db.getLatestTermsAcceptance = async () => ({ terms: '2020-01-01', privacy: CURRENT.privacy });

  const { body } = await landing('u-stale-terms');
  assert.equal(body.landing, '/legal/accept.html');

  // COUNTER-EXAMPLE: requiring BOTH documents to be behind before walling. A terms
  // rewrite would then reach nobody, which is A4's failure reached from this side.
});

test('LEGAL_REACCEPT_DISABLED=1 is the operator escape hatch, and it works at request time', async (t) => {
  t.after(() => { restoreDb(); delete process.env.LEGAL_REACCEPT_DISABLED; });
  seedSettledUser();
  db.getLatestTermsAcceptance = async () => ({ terms: null, privacy: null });
  process.env.LEGAL_REACCEPT_DISABLED = '1';

  const { body } = await landing('u-never-agreed');
  assert.equal(body.landing, '/onboarding/dashboard.html');

  // Pinned here because it is the pilot-day answer if this gate DOES over-fire on a
  // real learner: set the env var in Render and restart, no deploy. COUNTER-EXAMPLE:
  // read the env var into a const at module load and the escape hatch needs the very
  // deploy it exists to avoid.
});
