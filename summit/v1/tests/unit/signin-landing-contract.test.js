// @covers A1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract test for sign-in routing — public/onboarding/signin.html.
//
// WHY THIS EXISTS (2026-08-21). routeAfterAuth() decided where you land from
// localStorage['summit_role'] alone. That key is per-BROWSER, so a professor
// signing in on a second machine, in a private window, after clearing site data,
// or on an account predating the key was sent to the STUDENT dashboard every
// time. Taylor hit it. profiles.is_instructor (migration 061) had been the
// durable answer since June and GET /api/me/landing already resolved the whole
// destination from it — sign-in simply never asked.
//
// SILENT AND EXPENSIVE, which is why it gets a test at all: nothing errors, the
// professor just sees the wrong product. It stayed invisible for months because
// the two dashboards used to look alike.
//
// This asserts the SOURCE, not behavior, because the logic lives inline in an
// HTML file the gate cannot execute — same approach as probe-poll-contract.
// It cannot prove the routing works; it can prove the browser hint never becomes
// the decision again, which is the regression that actually happened.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SIGNIN = path.join(__dirname, '../../public/onboarding/signin.html');
const src = fs.readFileSync(SIGNIN, 'utf8').replace(/\r\n/g, '\n');

// The function, sliced at its own closing brace so surrounding markup cannot
// widen or truncate what is under test.
function routeAfterAuthSource() {
  const start = src.indexOf('async function routeAfterAuth() {');
  assert.notEqual(start, -1,
    'routeAfterAuth is gone or no longer async — if sign-in routing moved, move this test');
  const end = src.indexOf('\n    }\n', start);
  assert.notEqual(end, -1, 'could not find the end of routeAfterAuth');
  return src.slice(start, end);
}

// Counter-example: reverting to the old body — read the key, branch, redirect —
// turns this red. That revert is the whole bug.
test('sign-in asks the SERVER for the role', () => {
  const fn = routeAfterAuthSource();
  assert.ok(fn.includes('/api/me/role'),
    'routeAfterAuth must call GET /api/me/role — profiles.is_instructor is the '
    + 'authoritative role, and a browser key is not');
});

// THE SECOND BUG, pinned so it cannot come back. The first fix called
// /api/me/landing, which is the FIRST-RUN router (consent -> welcome ->
// dashboard). On a real existing account whose profile predates onboarding
// tracking, that walked the user through the whole onboarding flow again on every
// login — Taylor hit it on the first try. Sign-in needs exactly one bit, which
// dashboard, and /api/me/role is the endpoint for that.
test('sign-in does NOT route through the first-run landing decision', () => {
  const fn = routeAfterAuthSource();
  assert.ok(!fn.includes('/api/me/landing'),
    'routeAfterAuth calls /api/me/landing again — that sends EXISTING users back '
    + 'through consent and welcome on every login');
});

// The hint may survive as a FALLBACK, but never as the primary decision. Order in
// the source is the check: the server call has to come first.
// Counter-example: moving the localStorage read above the fetch restores the bug
// while keeping the endpoint call present, which would otherwise pass.
test('the localStorage hint is only a fallback, never the decision', () => {
  const fn = routeAfterAuthSource();
  const server = fn.indexOf('/api/me/role');
  const hint = fn.indexOf("getItem('summit_role')");
  if (hint !== -1) {
    assert.ok(server < hint,
      'the summit_role hint is read BEFORE the server is asked — that is the original bug');
  }
});

// A hung request must not strand the user on a sign-in screen whose button
// already said it worked. Counter-example: dropping the abort makes a dead API
// look like a broken login.
test('a hung landing request cannot strand the user', () => {
  const fn = routeAfterAuthSource();
  assert.ok(/AbortController/.test(fn) && /setTimeout\(/.test(fn),
    'the landing fetch needs a timeout — without one a slow API reads as a crash');
});

// Self-heal: the authoritative answer writes the hint, so the fallback path gets
// truer over time instead of staying wrong forever. This is what /api/me/role was
// built for and what settings.html already does.
test('the server answer heals the stale browser hint', () => {
  const fn = routeAfterAuthSource();
  assert.ok(/setItem\('summit_role'/.test(fn),
    'routeAfterAuth must write the hint back from the server answer');
});

// Never route back to sign-in from sign-in. Counter-example: a failure branch that
// redirects to signin is the login loop from 2026-07-22, in a new place.
test('no failure path sends the user back to sign-in', () => {
  const fn = routeAfterAuthSource();
  assert.ok(!/signin\.html/.test(fn),
    'a failure branch redirects to sign-in — that is a login loop, not a fallback');
});

// The destinations must stay the two real ones. Counter-example: a typo'd path
// ships a 404 as the first thing a professor sees after logging in.
test('the fallback still names both real destinations', () => {
  const fn = routeAfterAuthSource();
  assert.ok(fn.includes('/professor.html'), 'instructor destination missing');
  assert.ok(fn.includes('/onboarding/dashboard.html'), 'student destination missing');
  assert.ok(fs.existsSync(path.join(__dirname, '../../public/professor.html')));
  assert.ok(fs.existsSync(path.join(__dirname, '../../public/onboarding/dashboard.html')));
});
