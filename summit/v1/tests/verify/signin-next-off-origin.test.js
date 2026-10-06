// @covers A7
//
// RULING #124 (Taylor, 2026-10-06): a signed-out student on a probe link is offered
// Log in and Sign up, and BOTH return them to the probe afterwards — same-origin
// only (ruling #97, and #105's "//" refusal). Before this, signin.html and
// signup.html ignored ?next= entirely: a student who logged in from a probe link
// landed on their dashboard and had to find the link again.
//
// THE CONTRACT
//   C1  signin: ?next=/probe.html?materialId=m1 → after login, that path
//   C2  signin: an off-origin or "//" next is IGNORED → the normal role routing
//   C3  signup: the same two, after the agreements are saved (routeToDashboard)
//   C4  the shared check (public/safe-next.js) refuses every known bypass: other
//       origin, protocol-relative, tab/newline smuggling, dot-segment "//"
//
// RED BEFORE GREEN: C1 and C3's same-origin case fail today (both pages route to
// the dashboard no matter what ?next= says). C2/C3's off-origin cases pass today
// and are the guard that the fix does not open a redirect.
//
// HOW: routeAfterAuth (signin) and routeToDashboard (signup) are lifted out of the
// shipped pages and run with fakes; the shared check is the real file.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', '..', 'public');
const read = (rel) => fs.readFileSync(path.join(PUB, rel), 'utf8').replace(/\r\n/g, '\n');
const ORIGIN = 'https://summit.test';
const HOSTILE = ['https://evil.example/x', '//evil.example/x', '/\t/evil.example/x', '/\n/evil.example/x', '/.//evil.example/x', '/..//evil.example/x', 'javascript:alert(1)'];

function lift(src, sig, indent = '    ') {
  const start = src.indexOf(`\n${indent}${sig}`);
  if (start === -1) throw new Error(`could not find "${sig}"`);
  const end = src.indexOf(`\n${indent}}\n`, start);
  return src.slice(start, end + `\n${indent}}`.length);
}
function loadSafeNext() {
  const p = path.join(PUB, 'safe-next.js');
  if (!fs.existsSync(p)) return (search) => null;   // no shared check yet → ignores next
  return require(p).summitSafeNext;
}

// ── signin.html ──────────────────────────────────────────────────────────────
async function runSignin(next) {
  const src = read('onboarding/signin.html');
  const loc = { href: `${ORIGIN}/onboarding/signin.html`, search: next == null ? '' : `?next=${encodeURIComponent(next)}`, origin: ORIGIN };
  const win = { location: loc, summitSafeNext: loadSafeNext() };
  const client = { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } };
  const fetchImpl = async () => ({ ok: true, json: async () => ({ instructor: false }) });
  const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const fn = new Function('window', 'location', 'client', 'fetch', 'localStorage', 'flushPendingTerms', 'AbortController', 'summitSafeNext',
    `${lift(src, 'async function routeAfterAuth() {')}\nreturn routeAfterAuth;`,
  )(win, loc, client, fetchImpl, store, async () => {}, AbortController, win.summitSafeNext);
  await fn();
  return loc.href.replace(ORIGIN, '');
}

test('C1: signin returns a student to the probe link they came from', async () => {
  assert.equal(await runSignin('/probe.html?materialId=m1'), '/probe.html?materialId=m1',
    'after logging in from a probe link, the student must land back on that probe');
});

test('C2: signin ignores an off-origin or protocol-relative next', async () => {
  for (const bad of HOSTILE) {
    assert.equal(await runSignin(bad), '/onboarding/dashboard.html', `next=${JSON.stringify(bad)} must be ignored`);
  }
  assert.equal(await runSignin(null), '/onboarding/dashboard.html', 'no next → today\'s routing');
});

// ── signup.html ──────────────────────────────────────────────────────────────
function runSignup(next, role = 'student') {
  const src = read('onboarding/signup.html');
  const loc = { href: `${ORIGIN}/onboarding/signup.html`, search: next == null ? '' : `?next=${encodeURIComponent(next)}`, origin: ORIGIN };
  const win = { location: loc, summitSafeNext: loadSafeNext() };
  const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  new Function('window', 'location', 'localStorage', 'selectedRole', 'summitSafeNext',
    `${lift(src, 'function routeToDashboard() {')}\nrouteToDashboard();`,
  )(win, loc, store, role, win.summitSafeNext);
  return loc.href.replace(ORIGIN, '');
}

test('C3: signup returns to the probe link; an off-origin next is ignored', () => {
  assert.equal(runSignup('/probe.html?materialId=m1'), '/probe.html?materialId=m1',
    'after signing up from a probe link, the student must land back on that probe');
  for (const bad of HOSTILE) assert.equal(runSignup(bad), '/onboarding/dashboard.html', `next=${JSON.stringify(bad)} must be ignored`);
  assert.equal(runSignup(null, 'instructor'), '/professor.html', 'no next → today\'s role routing');
});

test('C4: the shared check refuses every known bypass and keeps a plain path', () => {
  assert.ok(fs.existsSync(path.join(PUB, 'safe-next.js')), 'public/safe-next.js is the one shared check');
  const check = loadSafeNext();
  for (const bad of HOSTILE) assert.equal(check(`?next=${encodeURIComponent(bad)}`, ORIGIN), null, JSON.stringify(bad));
  assert.equal(check(`?next=${encodeURIComponent('/probe.html?materialId=m1#x')}`, ORIGIN), '/probe.html?materialId=m1#x');
  for (const page of ['onboarding/signin.html', 'onboarding/signup.html', 'legal/accept.html']) {
    assert.match(read(page), /<script src="\/safe-next\.js"><\/script>/, `${page} loads the shared check`);
  }
});
