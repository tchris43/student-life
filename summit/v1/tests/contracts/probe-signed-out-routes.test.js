// @covers A8 A7
//
// CONTRACT (rulings #124, #97/#105; Taylor review 2026-10-06): every route from the
// probe page's signed-out card to a signed-in state ENDS ON THE PROBE LINK.
//
// The card offers Log in and Sign up, each carrying ?next=<probe path+query>. From
// there a student can wander: switch between the two pages through their cross
// links, use a password, or ask for a magic link (which lands on
// account-success.html). Each hop must hand ?next on, and each place that finishes
// signing in must go there. A route that drops it strands the student on their
// dashboard with the probe link lost — which looks fine and is silent.
//
// ROUTES WALKED (each is a separate assertion below):
//   R1  card → Log in → password                         → probe
//   R2  card → Sign up → create account                  → probe
//   R3  card → Log in → "Create an account" → sign up    → probe
//   R4  card → Sign up → "Log in" → password             → probe
//   R5  card → Sign up → (confirm step) "Go to log in" → password → probe
//   R6  card → Log in → magic link → account-success      → probe
//   R7  R6, but the account owes a terms re-acceptance → accept.html?next=probe
//       (the consent/terms gates still come first; accept.html then returns)
//   R8  a hostile ?next is dropped at every hop          → normal routing
//
// HOW: each hop is the page's own code, lifted out of the shipped HTML and run with
// fakes (the same technique as the verify tests). The one shared ?next check is the
// real public/safe-next.js. Not covered: Supabase's redirect allow-list must accept
// account-success.html WITH a query string, or the magic-link email drops it —
// that is project configuration, not code (AUDIT in signin.html).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', '..', 'public');
const read = (rel) => fs.readFileSync(path.join(PUB, rel), 'utf8').replace(/\r\n/g, '\n');
const { summitSafeNext } = require(path.join(PUB, 'safe-next.js'));
const ORIGIN = 'https://summit.test';
const PROBE = '/probe.html?materialId=m1';

function lift(src, sig, indent = '    ') {
  const start = src.indexOf(`\n${indent}${sig}`);
  if (start === -1) throw new Error(`could not find "${sig}" — was it renamed?`);
  const end = src.indexOf(`\n${indent}}\n`, start);
  return src.slice(start, end + `\n${indent}}`.length);
}
// TODAY'S BEHAVIOUR WHEN A HOP HAS NO CODE: a page without carryNextIntoLinks keeps
// its static hrefs, signin without magicLinkRedirectTo sends the bare
// account-success URL, account-success goes to the server's landing. Modelled, so a
// missing hop fails on the ROUTE assertion (where the student ends up), not a lift.
function liftOrNull(src, sig) {
  return src.indexOf(`\n    ${sig}`) === -1 ? null : lift(src, sig);
}
function staticHref(page, sel) {
  const html = read(page);
  const id = sel.match(/#([\w-]+)/)[1];
  const block = html.slice(html.indexOf(`id="${id}"`));
  return (block.match(/<a href="([^"]+)"/) || [])[1];
}
function loc(pathAndQuery) {
  const u = new URL(pathAndQuery, ORIGIN);
  return { href: u.href, pathname: u.pathname, search: u.search, origin: ORIGIN };
}
const rel = (href) => href.replace(ORIGIN, '');
const store = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

// ── one hop per page ─────────────────────────────────────────────────────────

/** The card's own links (probe.html showSignedOut). */
function cardLinks() {
  const els = { signedOutLogin: { href: '' }, signedOutSignup: { href: '' }, signedOutScreen: { style: {} } };
  new Function('window', '$', 'show', `${lift(read('probe.html'), 'function showSignedOut() {')}\nshowSignedOut();`)(
    { location: loc(PROBE) }, (id) => els[id], () => {},
  );
  return { login: els.signedOutLogin.href, signup: els.signedOutSignup.href };
}

/** The cross links a page rewrites on load (carryNextIntoLinks). */
function crossLinks(page, at) {
  const links = {};
  const doc = { querySelectorAll: (sel) => {
    const a = { getAttribute: () => null, set href(v) { links[sel] = v; }, get href() { return links[sel] || ''; } };
    return [a];
  } };
  const l = loc(at);
  const code = liftOrNull(read(page), 'function carryNextIntoLinks() {');
  if (!code) {
    for (const sel of ['#alt-signup a', '#alt-login a', '#step-confirm a']) links[sel] = staticHref(page, sel);
    return links;
  }
  new Function('window', 'location', 'document', 'summitSafeNext', `${code}\ncarryNextIntoLinks();`)(
    { location: l, summitSafeNext }, l, doc, summitSafeNext,
  );
  return links;
}

/** signin.html: password login finishing. */
async function signinPassword(at) {
  const l = loc(at);
  const win = { location: l, summitSafeNext };
  const client = { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } };
  const fn = new Function('window', 'location', 'client', 'fetch', 'localStorage', 'flushPendingTerms', 'AbortController', 'summitSafeNext',
    `${lift(read('onboarding/signin.html'), 'async function routeAfterAuth() {')}\nreturn routeAfterAuth;`,
  )(win, l, client, async () => ({ ok: true, json: async () => ({ instructor: false }) }), store, async () => {}, AbortController, summitSafeNext);
  await fn();
  return rel(l.href);
}

/** signin.html: the magic-link redirect it asks Supabase for. */
function magicLinkRedirect(at) {
  const l = loc(at);
  if (!liftOrNull(read('onboarding/signin.html'), 'function magicLinkRedirectTo() {')) return `${ORIGIN}/onboarding/account-success.html`;
  return new Function('window', 'location', 'summitSafeNext', `${lift(read('onboarding/signin.html'), 'function magicLinkRedirectTo() {')}\nreturn magicLinkRedirectTo();`)(
    { location: l, summitSafeNext }, l, summitSafeNext,
  );
}

/** account-success.html: where Continue goes, given the server's landing. */
async function accountSuccess(at, landing) {
  const l = loc(at);
  if (!liftOrNull(read('onboarding/account-success.html'), 'async function landingAfterMagicLink(session) {')) return landing;
  const fn = new Function('window', 'location', 'fetch', 'summitSafeNext',
    `${lift(read('onboarding/account-success.html'), 'async function landingAfterMagicLink(session) {')}\nreturn landingAfterMagicLink;`,
  )({ location: l, summitSafeNext }, l, async () => ({ ok: true, json: async () => ({ landing }) }), summitSafeNext);
  return fn({ access_token: 't' });
}

/** signup.html: account created and agreements saved. */
function signupFinish(at) {
  const l = loc(at);
  new Function('window', 'location', 'localStorage', 'selectedRole', 'summitSafeNext',
    `${lift(read('onboarding/signup.html'), 'function routeToDashboard() {')}\nrouteToDashboard();`,
  )({ location: l, summitSafeNext }, l, store, 'student', summitSafeNext);
  return rel(l.href);
}

// ── the routes ───────────────────────────────────────────────────────────────

test('R1: card → Log in → password ends on the probe', async () => {
  assert.equal(await signinPassword(cardLinks().login), PROBE);
});

test('R2: card → Sign up → create account ends on the probe', () => {
  assert.equal(signupFinish(cardLinks().signup), PROBE);
});

test('R3: card → Log in → "Create an account" keeps ?next, and signup ends on the probe', () => {
  const toSignup = crossLinks('onboarding/signin.html', cardLinks().login)['#alt-signup a'];
  assert.ok(toSignup, 'signin rewrites its "Create an account" link');
  assert.equal(signupFinish(toSignup), PROBE, `the cross link was ${toSignup}`);
});

test('R4: card → Sign up → "Log in" keeps ?next, and the password login ends on the probe', async () => {
  const toSignin = crossLinks('onboarding/signup.html', cardLinks().signup)['#alt-login a'];
  assert.ok(toSignin, 'signup rewrites its "Log in" link');
  assert.equal(await signinPassword(toSignin), PROBE, `the cross link was ${toSignin}`);
});

test('R5: signup\'s confirm-step "Go to log in" keeps ?next too', async () => {
  const toSignin = crossLinks('onboarding/signup.html', cardLinks().signup)['#step-confirm a'];
  assert.ok(toSignin, 'signup rewrites its confirm-step "Go to log in" link');
  assert.equal(await signinPassword(toSignin), PROBE, `the link was ${toSignin}`);
});

test('R6: card → Log in → magic link → account-success ends on the probe', async () => {
  const redirect = magicLinkRedirect(cardLinks().login);
  assert.ok(redirect.startsWith(`${ORIGIN}/onboarding/account-success.html`), redirect);
  assert.equal(await accountSuccess(rel(redirect), '/onboarding/dashboard.html'), PROBE, `the magic link went to ${redirect}`);
});

test('R7: a gate still comes first — terms re-acceptance carries ?next; first-run consent is not skipped', async () => {
  const redirect = rel(magicLinkRedirect(cardLinks().login));
  assert.equal(await accountSuccess(redirect, '/legal/accept.html'), `/legal/accept.html?next=${encodeURIComponent(PROBE)}`);
  assert.equal(await accountSuccess(redirect, '/intro.html'), '/intro.html', 'the never-consented gate is never skipped');
});

test('R8: a hostile ?next is dropped at every hop', async () => {
  const bad = `/onboarding/signin.html?next=${encodeURIComponent('/.//evil.example/x')}`;
  assert.equal(await signinPassword(bad), '/onboarding/dashboard.html');
  assert.equal(crossLinks('onboarding/signin.html', bad)['#alt-signup a'] || '/onboarding/signup.html', '/onboarding/signup.html');
  assert.equal(magicLinkRedirect(bad), `${ORIGIN}/onboarding/account-success.html`);
  assert.equal(await accountSuccess(`/onboarding/account-success.html?next=${encodeURIComponent('//evil.example')}`, '/onboarding/dashboard.html'), '/onboarding/dashboard.html');
});

// R9 (ruling #130, 2026-10-06): ?next only wins when the GATE LOOKUP succeeded.
// /api/me/landing is what says whether a consent or terms gate stands in the way;
// if it cannot be read, honouring ?next could carry a student past a gate. So:
// retry the lookup once, and if it still fails go to the default page and DROP next.
async function accountSuccessWith(at, answers) {
  const l = loc(at);
  const queue = answers.slice();
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    const a = queue.length > 1 ? queue.shift() : queue[0];
    if (a === 'throw') throw new TypeError('Failed to fetch');
    return { ok: a.status === 200, status: a.status, json: async () => a.body };
  };
  const fn = new Function('window', 'location', 'fetch', 'summitSafeNext',
    `${lift(read('onboarding/account-success.html'), 'async function landingAfterMagicLink(session) {')}\nreturn landingAfterMagicLink;`,
  )({ location: l, summitSafeNext }, l, fetchImpl, summitSafeNext);
  return { dest: await fn({ access_token: 't' }), calls: () => calls };
}

test('R9: the landing lookup failing twice → the default page, ?next DROPPED', async () => {
  const at = `/onboarding/account-success.html?next=${encodeURIComponent(PROBE)}`;
  for (const fail of ['throw', { status: 500, body: {} }, { status: 401, body: {} }]) {
    const r = await accountSuccessWith(at, [fail]);
    assert.equal(r.dest, '/onboarding/dashboard.html', `a failed gate lookup (${JSON.stringify(fail)}) must not let ?next win`);
    assert.equal(r.calls(), 2, 'the lookup is retried once before giving up');
  }
});

test('R10: the landing lookup fails once, then answers → normal ?next handling', async () => {
  const at = `/onboarding/account-success.html?next=${encodeURIComponent(PROBE)}`;
  const r = await accountSuccessWith(at, ['throw', { status: 200, body: { landing: '/onboarding/dashboard.html' } }]);
  assert.equal(r.dest, PROBE);
  assert.equal(r.calls(), 2);
  const gate = await accountSuccessWith(at, [{ status: 500, body: {} }, { status: 200, body: { landing: '/intro.html' } }]);
  assert.equal(gate.dest, '/intro.html', 'a gate found on the retry still comes first');
});
