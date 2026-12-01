// @covers A4 (seeded from risk_register.md — claim not yet confirmed by a human)
// Tests for the terms re-acceptance gate (2026-08-28).
//
// THE PRODUCT RULE Taylor ruled on: changing a legal document does NOT by itself
// force existing users to agree again. Only a change he marks as MATERIAL does.
// lib/legal-versions.js expresses that as two constants per document -- CURRENT
// (bumped on any edit) and MINIMUM (bumped only on a material one) -- and the
// gate compares a user's newest acceptance against MINIMUM, never CURRENT.
//
// The tests below are the decision table for that rule, plus the two guards that
// keep it from misfiring: the live floor is pinned so it cannot move as a side
// effect of some other edit, and the version constants must stay in sync with the
// dates actually printed on the legal pages (the drift trap -- nothing else
// enforces this).
//
// Run: node --test tests/unit/legal-reacceptance.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const legal = require('../../lib/legal-versions.js');
const { decideLanding, LANDING_PATHS } = require('../../lib/landing.js');

// =====================================================================
// THE RULE: MINIMUM gates, CURRENT does not
// =====================================================================
// COUNTER-EXAMPLE for this whole block: change documentsNeedingAcceptance to
// compare against CURRENT instead of the passed-in minimum, and "a non-material
// bump does NOT gate" fails -- which is the regression that would wall every
// user over a typo fix, exactly the outcome Taylor ruled against.

const FLOOR = { terms: '2026-09-01', privacy: '2026-09-01' };

test('a non-material bump does NOT gate: accepted the floor, CURRENT moved past it', () => {
  // CURRENT is '2026-09-15' in this scenario, MINIMUM stayed at '2026-09-01'.
  const latest = { terms: '2026-09-01', privacy: '2026-09-01' };
  assert.deepEqual(legal.documentsNeedingAcceptance(latest, FLOOR), []);
  assert.equal(legal.needsAcceptance(latest, FLOOR), false);
});

test('a material bump DOES gate: accepted a version older than the floor', () => {
  const latest = { terms: '2026-08-28', privacy: '2026-09-01' };
  assert.deepEqual(legal.documentsNeedingAcceptance(latest, FLOOR), ['terms']);
  assert.equal(legal.needsAcceptance(latest, FLOOR), true);
});

test('the two documents gate INDEPENDENTLY', () => {
  assert.deepEqual(
    legal.documentsNeedingAcceptance({ terms: '2026-09-01', privacy: '2026-08-28' }, FLOOR),
    ['privacy'],
  );
  assert.deepEqual(
    legal.documentsNeedingAcceptance({ terms: '2026-08-28', privacy: '2026-08-28' }, FLOOR),
    ['terms', 'privacy'],
  );
});

test('accepting NEWER than the floor is fine (a user who accepted mid-change)', () => {
  const latest = { terms: '2026-12-31', privacy: '2026-12-31' };
  assert.deepEqual(legal.documentsNeedingAcceptance(latest, FLOOR), []);
});

test('NO acceptance record counts as behind — the population the gate exists for', () => {
  // Every user predating migration 095 has no row. Reading "no record" as "fine"
  // would make the gate unable to catch anyone it was built to catch.
  assert.deepEqual(legal.documentsNeedingAcceptance(null, FLOOR), ['terms', 'privacy']);
  assert.deepEqual(legal.documentsNeedingAcceptance({}, FLOOR), ['terms', 'privacy']);
  assert.deepEqual(
    legal.documentsNeedingAcceptance({ terms: null, privacy: undefined }, FLOOR),
    ['terms', 'privacy'],
  );
});

// =====================================================================
// THE LIVE FLOOR — what is actually switched on right now
// =====================================================================

test('a null floor makes that document never gate, even with no acceptance at all', () => {
  assert.deepEqual(legal.documentsNeedingAcceptance(null, { terms: null, privacy: null }), []);
  assert.equal(legal.needsAcceptance(null, { terms: null, privacy: null }), false);
});

test('THE LIVE FLOOR is 2026-09-18 on terms, 2026-12-01 on privacy', () => {
  // Pins the floor Taylor ruled. Raising it is a mass re-consent event, so it must
  // never happen as a side effect of some other edit — this test is the tripwire.
  //
  // TERMS RAISED TO 2026-09-18 (Taylor, 2026-09-18), the second re-consent event.
  // Section 10 was rewritten end to end when Summit moved from prepaid Credits to a
  // $7.99/month subscription: what the user is agreeing to changed from buying units
  // to authorizing a recurring charge against their card, so the old acceptance no
  // longer covers it. Taylor ruled the interruption acceptable on the ground that
  // there is effectively no real user base yet to interrupt.
  //
  // PRIVACY RAISED TO 2026-12-01 (Taylor approved the wording 2026-12-01), the third
  // re-consent event. Sections 4.1a, 4.2, 4.3a and 5.1 now disclose TypeSafe's Jev as a
  // scoring provider, which changes what users agree to: their answers go to a new vendor
  // whose retention terms are unconfirmed. It ships with or before Jev scores real students.
  //
  // COUNTER-EXAMPLE: change either MINIMUM value in lib/legal-versions.js and this
  // fails. Lowering it back to null silently stops gating anyone; raising it walls
  // the whole user base again. Both should be deliberate enough to come with a
  // test edit.
  assert.equal(legal.MINIMUM.terms, '2026-09-18');
  assert.equal(legal.MINIMUM.privacy, '2026-12-01');
});

test('the live floor gates a user with no acceptance record — the whole user base', () => {
  // Every account predating migration 095 has no row, which is all 46 of them at
  // the moment the floor was set. If this ever returns false, the gate has stopped
  // catching the population it was turned on for.
  assert.equal(legal.needsAcceptance(null), true);
  assert.deepEqual(legal.documentsNeedingAcceptance(null), ['terms', 'privacy']);
});

test('the live floor does NOT gate someone who has already accepted it', () => {
  // The other half: once a user ticks the box, they must stop being asked. A
  // failure here is the infinite loop between the landing redirect and the accept
  // screen.
  assert.equal(legal.needsAcceptance({ terms: '2026-09-18', privacy: '2026-12-01' }), false);
  // ...and someone still on the OLD terms or the OLD privacy policy IS gated, which is the point of the raise.
  assert.equal(legal.needsAcceptance({ terms: '2026-08-28', privacy: '2026-12-01' }), true);
  assert.equal(legal.needsAcceptance({ terms: '2026-09-18', privacy: '2026-08-28' }), true);
});

test('a floor never exceeds CURRENT (you cannot require a version nobody can accept)', () => {
  for (const doc of ['terms', 'privacy']) {
    if (legal.MINIMUM[doc] === null) continue;
    assert.ok(
      legal.MINIMUM[doc] <= legal.CURRENT[doc],
      `MINIMUM.${doc} (${legal.MINIMUM[doc]}) is newer than CURRENT.${doc} ` +
      `(${legal.CURRENT[doc]}) — every user would be gated forever, because the ` +
      `version the accept screen writes could never clear the floor.`,
    );
  }
});

// =====================================================================
// THE DRIFT TRAP — constants vs. what the pages actually say
// =====================================================================
// The version recorded against an acceptance is meaningless if it does not name
// the document the user read. Nothing but this test connects the two.

function effectiveDateOf(relPath) {
  const html = fs.readFileSync(path.join(__dirname, '../../public', relPath), 'utf8');
  const m = html.match(/Effective:\s*(\d{4}-\d{2}-\d{2})/);
  assert.ok(m, `no "Effective: YYYY-MM-DD" found in ${relPath}`);
  return m[1];
}

test('CURRENT matches the Effective date printed on each legal page', () => {
  // COUNTER-EXAMPLE: edit terms.html's Effective date to 2026-09-15 without
  // touching lib/legal-versions.js and this fails. Without it, every acceptance
  // after such an edit is filed under the old version and it looks like nobody
  // ever agreed to the new text.
  assert.equal(legal.CURRENT.terms, effectiveDateOf('legal/terms.html'));
  assert.equal(legal.CURRENT.privacy, effectiveDateOf('legal/privacy.html'));
});

test('signup.html hardcodes the SAME versions the server considers current', () => {
  // signup.html records what the user's own page displayed, so it keeps its own
  // copy on purpose (see the comment there). That only stays honest while the two
  // agree. COUNTER-EXAMPLE: bump TERMS_VERSION in signup.html alone and this fails.
  const html = fs.readFileSync(
    path.join(__dirname, '../../public/onboarding/signup.html'), 'utf8');
  const terms = html.match(/const TERMS_VERSION = '([^']+)'/);
  const privacy = html.match(/const PRIVACY_VERSION = '([^']+)'/);
  assert.ok(terms && privacy, 'signup.html no longer declares the version constants');
  assert.equal(terms[1], legal.CURRENT.terms);
  assert.equal(privacy[1], legal.CURRENT.privacy);
});

// =====================================================================
// THE ROUTING BRANCH
// =====================================================================

const BASE = {
  consentSeenAt: '2026-08-01T00:00:00Z',
  onboardingCompleted: true,
  creditBalance: 5,
  isBypass: false,
  hasAnyCourse: true,
  isInstructor: false,
};

test('a user behind on the terms is routed to the re-accept screen', () => {
  assert.equal(
    decideLanding({ ...BASE, needsLegalReacceptance: true }),
    LANDING_PATHS.reaccept,
  );
});

test('the NEVER-consented gate still wins — a new user goes to intro, not re-accept', () => {
  // COUNTER-EXAMPLE: move the re-acceptance branch above the consent branch and
  // this fails. A brand-new user has no consent AND no acceptance row, and would
  // be told the terms have changed since they last agreed -- which they never did.
  assert.equal(
    decideLanding({ ...BASE, consentSeenAt: null, needsLegalReacceptance: true }),
    LANDING_PATHS.consent,
  );
});

test('the gate outranks onboarding, the instructor home, and the paywall funnel', () => {
  assert.equal(
    decideLanding({ ...BASE, onboardingCompleted: false, needsLegalReacceptance: true }),
    LANDING_PATHS.reaccept,
  );
  assert.equal(
    decideLanding({ ...BASE, isInstructor: true, needsLegalReacceptance: true }),
    LANDING_PATHS.reaccept,
  );
  assert.equal(
    decideLanding({ ...BASE, creditBalance: 0, hasAnyCourse: false, needsLegalReacceptance: true }),
    LANDING_PATHS.reaccept,
  );
});

test('an OLD caller that never passes the flag routes exactly as before', () => {
  // Every existing call site of decideLanding predates this argument. Absent or
  // false must read as "fine", or adding the gate silently re-routes them.
  assert.equal(decideLanding(BASE), LANDING_PATHS.dashboard);
  assert.equal(decideLanding({ ...BASE, needsLegalReacceptance: false }), LANDING_PATHS.dashboard);
  assert.equal(decideLanding({ ...BASE, needsLegalReacceptance: undefined }), LANDING_PATHS.dashboard);
  // Only an explicit true gates -- a truthy non-boolean (a stray string from a
  // malformed API body) must not wall the user.
  assert.equal(decideLanding({ ...BASE, needsLegalReacceptance: 'yes' }), LANDING_PATHS.dashboard);
});
