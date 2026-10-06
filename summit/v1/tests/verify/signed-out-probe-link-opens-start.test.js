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
function harness() {
  const calls = { fresh: 0, signedOut: 0, purged: 0, shown: [], resumed: [] };
  const els = {};
  const $ = (id) => (els[id] = els[id] || { id, style: {}, innerHTML: '', textContent: '', className: '' });
  const win = { supabaseClient: { auth: { signOut: async () => { calls.purged += 1; } } } };
  const purgeHelper = lift('async function purgeAndShowSignedOut() {') || '';
  return { calls, $, win, purgeHelper };
}
const status = (code) => ({ ok: code >= 200 && code < 300, status: code, json: async () => ({ error: 'sign_in_required' }) });

test('C6: /my-session answers 401 → purged, then the account card (not the start screen)', async () => {
  const { calls, win, purgeHelper } = harness();
  win.authedFetch = async () => status(401);
  const fn = new Function('window', 'materialId', 'stampSessionUrl', 'enterResumedSession', 'showFreshStart', 'showClosedProbe', 'showSignedOut',
    `${purgeHelper}
${lift('async function enterFromProbeLink() {')}
return enterFromProbeLink;`,
  )(win, 'm1', () => {}, async (id) => calls.resumed.push(id), () => { calls.fresh += 1; }, () => {}, () => { calls.signedOut += 1; });
  await fn();
  assert.equal(calls.fresh, 0, 'a login the server rejected must not get the start screen');
  assert.equal(calls.signedOut, 1, 'it gets the log in / sign up card');
  assert.equal(calls.purged, 1, 'the rejected login is cleared so it cannot get sticky');
});

test('C7: /:id/result answers 401 on a report link → purged, then the account card', async () => {
  const { calls, $, win, purgeHelper } = harness();
  win.authedFetch = async () => status(401);
  const fn = new Function('window', '$', 'show', 'hide', 'stampSessionUrl', 'setModeButtonsDisabled', 'resume', 'showSignedOut', 'resumeSessionId', 'sessionId',
    `${purgeHelper}
${lift('async function enterResumedSession(resumeId = resumeSessionId) {')}
return enterResumedSession;`,
  )(win, $, (el) => calls.shown.push(el.id), () => {}, () => {}, () => {}, () => { calls.resumed.push('resume'); }, () => { calls.signedOut += 1; }, 'probe-v2-x', null);
  await fn();
  assert.ok(!calls.shown.includes('startScreen'), 'not the start screen with a bare "Go to sign in" link');
  assert.equal(calls.signedOut, 1, 'the log in / sign up card, which carries ?next back here');
  assert.equal(calls.purged, 1, 'the rejected login is cleared');
  assert.deepEqual(calls.resumed, [], 'and nothing tries to resume a scan with no login');
});
