// @covers A8
//
// BUG (pilot suite, "signed-out student is sent to log in"; ruled 2026-10-06 as
// ruling #124): a signed-out visitor who opens a probe link gets the probe's own
// start screen — disclosure, name box, Begin — and only finds out they needed an
// account when Begin fails. There is no Log in, no Sign up, and no way back to the
// link afterwards.
//
// THE CONTRACT (ruling #124): a signed-out visitor on the probe page sees a card
// saying they need an account, with "Log in" and "Sign up", both carrying
// ?next=<this page's path+query> (validated by the pages they go to — see
// signin-next-off-origin.test.js). Never the name box or Begin.
// Gate states (CLAUDE.md boundary-in-disguise rule):
//   C1  absent session (getSession → null)            → the card, no entry
//   C2  getSession THROWS (corrupted storage)          → the card (fail toward it,
//       never a silent bounce), and the local auth state is purged first
//   C3  getSession returns an error (expired, refresh failed) → the card, purged
//   C4  a live session                                 → today's entry, untouched
//   C5  the card's links go to signin/signup with ?next= the probe URL, and the
//       card has no name box / Begin
//
// RED BEFORE GREEN: probe.html has no signed-out gate today — the boot calls the
// link router for everyone — so C1-C3 and C5 fail on their assertions.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PROBE_HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

function lift(sig) {
  const start = PROBE_HTML.indexOf(`\n    ${sig}`);
  if (start === -1) return null;
  const end = PROBE_HTML.indexOf('\n    }\n', start);
  return PROBE_HTML.slice(start, end + '\n    }'.length);
}

async function boot(getSession) {
  const calls = { link: 0, resumed: 0, fresh: 0, signedOut: 0, purged: 0 };
  const gate = lift('async function hasLiveSession() {');
  const entry = lift('async function enterProbePage() {');
  if (!gate || !entry) {
    // Today's boot: no gate at all, the link router runs for everyone.
    calls.link += 1;
    return calls;
  }
  const win = { supabaseClient: { auth: {
    getSession,
    signOut: async () => { calls.purged += 1; },
  } } };
  const fn = new Function('window', 'resumeSessionId', 'materialId', 'enterResumedSession', 'enterFromProbeLink', 'showFreshStart', 'showSignedOut',
    `${gate}\n${entry}\nreturn enterProbePage;`,
  )(win, null, 'm1', () => { calls.resumed += 1; }, () => { calls.link += 1; }, () => { calls.fresh += 1; }, () => { calls.signedOut += 1; });
  await fn();
  return calls;
}

test('C1: no session → the account card, and the probe is not entered', async () => {
  const c = await boot(async () => ({ data: { session: null }, error: null }));
  assert.equal(c.link, 0, 'a signed-out visitor must not reach the probe start screen');
  assert.equal(c.signedOut, 1, 'they see the log in / sign up card');
  assert.equal(c.purged, 1, 'no session at all: the stored login is cleared');
});

// REVISED (Taylor review, 2026-10-06): an ERROR is not proof the login is bad — a
// network blip during a token refresh errors too, and purging then would destroy a
// valid refresh token. Show the card (logging in again fixes either case); purge
// only when there is positively no session (C1).
test('C2: getSession throws → the card, and the stored login is NOT purged', async () => {
  const c = await boot(async () => { throw new Error('network'); });
  assert.equal(c.link, 0, 'a broken session must not reach the probe start screen');
  assert.equal(c.signedOut, 1, 'fail toward the card, never a silent bounce');
  assert.equal(c.purged, 0, 'an error may be a network blip: a valid refresh token must survive it');
});

test('C3: getSession returns an error → the card, not purged', async () => {
  const c = await boot(async () => ({ data: { session: null }, error: new Error('fetch failed') }));
  assert.equal(c.link, 0, 'an errored session must not reach the probe start screen');
  assert.equal(c.signedOut, 1);
  assert.equal(c.purged, 0, 'an error may be a network blip: a valid refresh token must survive it');
});

test('C4: a live session enters exactly as before', async () => {
  const c = await boot(async () => ({ data: { session: { access_token: 't' } }, error: null }));
  assert.equal(c.link, 1);
  assert.equal(c.signedOut, 0);
  assert.equal(c.purged, 0, 'a good session is never signed out');
});

test('C5: the card offers Log in and Sign up back to this probe, and nothing else', () => {
  const at = PROBE_HTML.indexOf('id="signedOutScreen"');
  assert.ok(at !== -1, 'probe.html has a signed-out card');
  const card = PROBE_HTML.slice(at, PROBE_HTML.indexOf('<!--', at));
  assert.match(card, /id="signedOutLogin"[^>]*>Log in</);
  assert.match(card, /id="signedOutSignup"[^>]*>Sign up</);
  assert.doesNotMatch(card, /beginBtn|name your professor/i, 'no name box or Begin');
  const show = lift('function showSignedOut() {') || '';
  assert.match(show, /\/onboarding\/signin\.html\?next=' \+ back/, 'Log in carries ?next= the probe URL');
  assert.match(show, /\/onboarding\/signup\.html\?next=' \+ back/, 'Sign up carries ?next= the probe URL');
  assert.match(show, /encodeURIComponent\(window\.location\.pathname \+ window\.location\.search\)/);
});

// ── THE SERVER SAYS NO (Taylor review, 2026-10-06) ───────────────────────────
// The browser held a login the server rejected (revoked, expired past refresh):
// /my-session or /:id/result answers 401. That student must get the same account
// card — with the stored login purged, because the server has positively refused
// it — not the start screen (whose Begin only fails) and not the old bare "Go to
// sign in" link to "/", which lost the probe link.
// ROUND 3 (ruling #129, 2026-10-06): a 401 is first answered by ONE refresh of the
// stored login and one retry. Only a definite refusal (the refresh is rejected by
// the auth service, or the retry still 401s) purges and shows the card; a refresh
// that cannot reach the auth service shows the card but keeps the login.
// Each case scripts: the sequence of statuses the endpoint answers, and what
// refreshSession does.
function harness({ statuses, refresh, body = { sessionId: null } }) {
  const calls = { fresh: 0, signedOut: 0, purged: 0, refreshed: 0, fetched: 0, shown: [], resumed: [] };
  const els = {};
  const $ = (id) => (els[id] = els[id] || { id, style: {}, innerHTML: '', textContent: '', className: '' });
  const queue = statuses.slice();
  const win = {
    supabaseClient: { auth: {
      signOut: async () => { calls.purged += 1; },
      refreshSession: async () => { calls.refreshed += 1; return refresh(); },
    } },
    authedFetch: async () => {
      calls.fetched += 1;
      const code = queue.length > 1 ? queue.shift() : queue[0];
      return { ok: code >= 200 && code < 300, status: code, json: async () => (code === 401 ? { error: 'sign_in_required' } : body) };
    },
  };
  const helpers = ['async function purgeAndShowSignedOut(', 'function isDefiniteAuthRejection(', 'async function authedFetchRefreshing(']
    .map((sig) => liftPrefix(sig)).filter(Boolean).join('\n');
  return { calls, $, win, helpers };
}
function liftPrefix(sigStart) {
  const start = PROBE_HTML.indexOf(`\n    ${sigStart}`);
  if (start === -1) return null;
  const end = PROBE_HTML.indexOf('\n    }\n', start);
  return PROBE_HTML.slice(start, end + '\n    }'.length);
}
const REJECTED = () => ({ data: { session: null }, error: Object.assign(new Error('Invalid Refresh Token'), { status: 400 }) });
const REFRESHED = () => ({ data: { session: { access_token: 't2' } }, error: null });
const UNREACHABLE = () => { throw new TypeError('Failed to fetch'); };

async function viaLink(h) {
  const { calls, win, helpers } = h;
  const fn = new Function('window', 'materialId', 'stampSessionUrl', 'enterResumedSession', 'showFreshStart', 'showClosedProbe', 'showSignedOut',
    `${helpers}\n${lift('async function enterFromProbeLink() {')}\nreturn enterFromProbeLink;`,
  )(win, 'm1', () => {}, async (id) => calls.resumed.push(id), () => { calls.fresh += 1; }, () => {}, () => { calls.signedOut += 1; });
  await fn();
  return calls;
}
async function viaReport(h) {
  const { calls, $, win, helpers } = h;
  const fn = new Function('window', '$', 'show', 'hide', 'stampSessionUrl', 'setModeButtonsDisabled', 'resume', 'showSignedOut', 'adoptShareState', 'resumeSessionId', 'sessionId',
    `${helpers}\n${lift('async function enterResumedSession(resumeId = resumeSessionId) {')}\nreturn enterResumedSession;`,
  )(win, $, (el) => calls.shown.push(el.id), () => {}, () => {}, () => {}, () => { calls.resumed.push('resume'); }, () => { calls.signedOut += 1; }, () => {}, 'probe-v2-x', null);
  await fn();
  return calls;
}

test('C6: /my-session 401 and the refresh is REJECTED → purged, then the account card', async () => {
  const c = await viaLink(harness({ statuses: [401], refresh: REJECTED }));
  assert.equal(c.fresh, 0, 'a login the server rejected must not get the start screen');
  assert.equal(c.signedOut, 1, 'it gets the log in / sign up card');
  assert.equal(c.purged, 1, 'the rejected login is cleared so it cannot get sticky');
});

test('C7: /:id/result 401 and the refresh is REJECTED → purged, then the account card', async () => {
  const c = await viaReport(harness({ statuses: [401], refresh: REJECTED, body: { status: 'in_progress' } }));
  assert.ok(!c.shown.includes('startScreen'), 'not the start screen with a bare "Go to sign in" link');
  assert.equal(c.signedOut, 1, 'the log in / sign up card, which carries ?next back here');
  assert.equal(c.purged, 1, 'the rejected login is cleared');
  assert.deepEqual(c.resumed, [], 'and nothing tries to resume a scan with no login');
});

test('C8: /my-session 401, the refresh WORKS and the retry succeeds → carries on, login kept', async () => {
  const c = await viaLink(harness({ statuses: [401, 200], refresh: REFRESHED }));
  assert.equal(c.refreshed, 1, 'the stored login is refreshed once');
  assert.equal(c.fetched, 2, 'and the request is retried once');
  assert.equal(c.purged, 0, 'a login that refreshed fine must never be destroyed');
  assert.equal(c.signedOut, 0, 'no sign-in card');
  assert.equal(c.fresh, 1, 'the page carries on as if the 401 never happened');
});

test('C9: /:id/result 401, refresh works, retry succeeds → the report path continues', async () => {
  const c = await viaReport(harness({ statuses: [401, 200], refresh: REFRESHED, body: { status: 'in_progress' } }));
  assert.equal(c.purged, 0);
  assert.equal(c.signedOut, 0);
  assert.deepEqual(c.resumed, ['resume'], 'an in-progress scan resumes after the retry');
});

test('C10: the refresh cannot REACH the auth service → the card, but the login is KEPT', async () => {
  for (const run of [viaLink, viaReport]) {
    const c = await run(harness({ statuses: [401], refresh: UNREACHABLE, body: { status: 'in_progress' } }));
    assert.equal(c.signedOut, 1, 'fail toward the card');
    assert.equal(c.purged, 0, 'an auth-service blip must never destroy a valid login');
  }
  const c = await viaLink(harness({ statuses: [401], refresh: () => ({ data: { session: null }, error: Object.assign(new Error('fetch failed'), { status: 0, name: 'AuthRetryableFetchError' }) }) }));
  assert.equal(c.purged, 0, 'a retryable auth error is a blip, not a refusal');
});

test('C11: the refresh works but the retry STILL 401s → purged, then the card', async () => {
  for (const run of [viaLink, viaReport]) {
    const c = await run(harness({ statuses: [401, 401], refresh: REFRESHED, body: { status: 'in_progress' } }));
    assert.equal(c.fetched, 2, 'retried exactly once');
    assert.equal(c.purged, 1, 'a server that refuses even a fresh login: purge');
    assert.equal(c.signedOut, 1);
  }
});
