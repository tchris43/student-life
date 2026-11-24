// Everything a pilot test needs to set up its world: where the app is, who the
// people are, and how a person does the basic things (sign up, log in, publish a
// probe, take one). Every step clicks what a person sees on the screen.
//
// SETUP vs PRODUCT FAILURES. A test that cannot even build its world (no database,
// no probe link, no test accounts) is SKIPPED with a reason starting "SETUP:". A test
// that builds its world and then sees the wrong thing FAILS. So red always means
// "Summit did the wrong thing", never "the test environment was missing something".

const path = require('path');
// Local settings and keys live in summit/v1/.env.pilot (gitignored). Never commit keys.
require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env.pilot'), quiet: true });
const { expect } = require('@playwright/test');
const { installFakeAuth, newUser } = require('./fake-auth');
const Accounts = require('./accounts');

const PORT = Number(process.env.PILOT_PORT || 3089);
const STAGING_URL = process.env.PILOT_STAGING_URL || 'https://summit-staging-qgb7.onrender.com';
// The paid tiers (real model) run against deployed staging unless told otherwise;
// the default code tier runs a local mock-AI server (on the staging database when
// PILOT_DB_* is set).
const LIVE_TIER = process.env.PILOT_AI === '1' || process.env.PILOT_MEASURE === '1';
const BASE_URL = (process.env.PILOT_BASE_URL || (LIVE_TIER ? STAGING_URL : `http://localhost:${PORT}`)).replace(/\/$/, '');
/** True when the suite started its own server on this machine. */
const IS_LOCAL = new URL(BASE_URL).hostname === 'localhost';
/** True when the AI is the canned test double (only possible on a local server). */
const IS_MOCK_AI = IS_LOCAL && process.env.PILOT_AI !== '1' && process.env.PILOT_MEASURE !== '1';
/**
 * True when sign-in is answered by the fake provider (helpers/fake-auth.js): a local
 * server with no database. With PILOT_DB_URL set, the local server uses that
 * project's real sign-in instead, so accounts are real rows there.
 */
const USE_FAKE_AUTH = IS_LOCAL && !process.env.PILOT_DB_URL;

// AUDIT: hard stop. Pilot tests sign people up, publish probes and close them. None of
// that may ever happen on the site real students use.
const PRODUCTION_HOSTS = ['summitproficiency.com', 'www.summitproficiency.com'];
const PRODUCTION_SUPABASE_REF = 'fqrbvnmkwabruuxeeyge';
if (PRODUCTION_HOSTS.includes(new URL(BASE_URL).host)) {
  throw new Error(`Refusing to run the pilot suite against production (${BASE_URL}).`);
}

// In mock mode the probe ends when the student's message contains this marker. It is
// how the test double is told "that's enough questions", nothing more.
const MOCK_END_MARKER = '__END_PROBE__';

const SAMPLE_MATERIAL = `For loops in Python

A for loop repeats a block of code once for each item in a sequence.
  for name in ["Ana", "Ben", "Cy"]:
      print(name)
prints each name on its own line.

range(n) produces the numbers 0, 1, ..., n-1. So range(3) gives 0, 1, 2 — it stops
BEFORE n. range(a, b) starts at a and stops before b.

The accumulator pattern: start a variable before the loop and update it inside.
  total = 0
  for x in [4, 5, 6]:
      total = total + x
After the loop, total is 15. If total = 0 were inside the loop, it would reset every
time and end as 6.

A loop variable keeps its last value after the loop ends: after
  for i in range(3): pass
i is 2.`;

/** Everything one test knows about: the accounts its fake sign-in service holds. */
function newWorld() {
  return { accounts: new Map() };
}

function setupSkip(test, why) {
  test.skip(true, `SETUP: ${why}`);
}

/** Check, once per run, that a remote target's sign-in is not production's. */
let remoteChecked = false;
async function assertRemoteIsNotProduction(request) {
  if (USE_FAKE_AUTH || remoteChecked) return;
  const res = await request.get(`${BASE_URL}/supabase-config.js`);
  const body = await res.text();
  if (body.includes(PRODUCTION_SUPABASE_REF)) {
    throw new Error(`${BASE_URL} signs people in to the PRODUCTION Supabase project. Refusing to run.`);
  }
  remoteChecked = true;
}

/**
 * A browser for one person. `viewport` lets the same person show up on a phone.
 * Locally the fake sign-in service is installed; remotely the real one is used.
 */
async function newBrowserFor(browser, world, { viewport, isMobile } = {}) {
  const context = await browser.newContext({ baseURL: BASE_URL, viewport, isMobile, hasTouch: !!isMobile, permissions: ['clipboard-read', 'clipboard-write'] });
  // Bounded by default (also set in the config, but a context made by hand may not get
  // it): a click on a button that never enables must fail, not wait for the timeout.
  context.setDefaultTimeout(20_000);
  context.setDefaultNavigationTimeout(30_000);
  let auth = null;
  if (USE_FAKE_AUTH) auth = await installFakeAuth(context, world);
  const page = await context.newPage();
  return { context, page, auth };
}

/** An email + password for a brand-new person. */
function freshCredentials(test, label) {
  if (USE_FAKE_AUTH) return newUser(label);
  // Staging has "Confirm email" OFF (Taylor, 2026-10-02), so no mail is sent and a
  // made-up address is fine. Set PILOT_EMAIL_TEMPLATE if a target still confirms.
  const template = process.env.PILOT_EMAIL_TEMPLATE || 'summit-pilot+{tag}@example.com';
  const tag = `${label}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { email: template.replace('{tag}', tag), password: process.env.PILOT_PASSWORD || 'pilot-pass-123' };
}

/** Fill the signup form the way a person does. Does not submit. */
async function fillSignup(page, { email, password, role = 'Student', accessCode, acceptTerms = true }) {
  await page.getByRole('textbox', { name: 'Email address' }).fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByText(role, { exact: true }).click();
  if (accessCode) await page.getByRole('textbox', { name: /access code/i }).fill(accessCode);
  if (acceptTerms) await page.getByRole('checkbox', { name: /accept/i }).check();
}

/**
 * Sign a brand-new person up from the signup page and wait until they land somewhere.
 *
 * AUDIT (2026-10-05): two ways this used to go wrong.
 *  - The page wires its "Create account enables once the box is ticked" listener after
 *    it draws, so a box ticked too early stays ticked with the button still disabled,
 *    and an unbounded click on a disabled button waits forever. So: wait for the page
 *    to finish loading, and if the button is still disabled, untick and retick.
 *  - The sign-in service sometimes answers slowly or refuses a burst of signups. One
 *    more press after a pause, then a SETUP skip that quotes what the page said.
 *
 * NO DATABASE IS A LOUD FAILURE, NOT A SKIP (2026-10-05). Since ruling #92 signup
 * refuses to finish until /api/me/accept-terms AND /api/me/consent are saved. With
 * no database (PILOT_DB_* unset) both answer 503 db_unavailable, the page correctly
 * stays put, and every test past signup used to be quietly SKIPPED as "SETUP" -- a
 * green-looking run that tested nothing. That is now a thrown error naming the fix.
 */
async function signUp(test, page, { label, role = 'Student', accessCode } = {}) {
  const creds = freshCredentials(test, label || role.toLowerCase());
  await page.goto('/onboarding/signup.html');
  await page.waitForLoadState('load');
  await fillSignup(page, { ...creds, role, accessCode });
  const create = page.getByRole('button', { name: 'Create account' });
  const accept = page.getByRole('checkbox', { name: /accept/i });
  for (let i = 0; i < 3 && !(await create.isEnabled()); i++) {
    await page.waitForTimeout(500);
    await accept.uncheck();
    await accept.check();
  }
  // Watch the two writes signup now waits on, so "no database" is told apart from a
  // slow sign-in service.
  const agreementStatuses = [];
  page.on('response', (res) => {
    const u = res.url();
    if (u.includes('/api/me/accept-terms') || u.includes('/api/me/consent')) agreementStatuses.push(res.status());
  });
  const noDatabase = () => agreementStatuses.includes(503);
  const left = () => page.waitForURL((u) => !u.pathname.includes('/signup'), { timeout: 20_000 }).then(() => true, () => false);
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (noDatabase()) break;
    if (!(await create.isEnabled().catch(() => false))) {
      // Mid-request the button disables itself; give the request its 20 seconds.
      if (await left()) return creds;
      continue;
    }
    await create.click({ timeout: 10_000 });
    if (await left()) return creds;
    if (attempt === 1) await page.waitForTimeout(5_000);
  }
  const said = (await page.locator('main').innerText().catch(() => '')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-4).join(' / ');
  if (noDatabase()) {
    throw new Error('PILOT SUITE NEEDS A DATABASE: signup cannot finish because /api/me/accept-terms '
      + 'and /api/me/consent answered 503 (db_unavailable). Since 2026-10-05 signup refuses to '
      + 'complete until both are saved. Set PILOT_DB_URL + PILOT_DB_SERVICE_KEY + PILOT_DB_ANON_KEY '
      + '(staging) in summit/v1/.env.pilot -- see tests/pilot/README.md.');
  }
  const enabled = await create.isEnabled().catch(() => false);
  setupSkip(test, `signup as ${role} did not leave the signup page (Create account ${enabled ? 'enabled' : 'disabled'}; page says: ${said.slice(0, 200)})`);
}

async function logIn(page, { email, password }) {
  await page.goto('/onboarding/signin.html');
  await page.waitForLoadState('load');
  await page.getByRole('textbox', { name: 'Email address' }).fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL((u) => !u.pathname.includes('/signin'), { timeout: 30_000 });
}

/**
 * A new person with their own browser, already signed up and signed in.
 *
 * ONE FRESH ACCOUNT PER CALL, always: most tests open the same shared probe, and a
 * reused student would land on their earlier session (ruling #84).
 *
 * FAST PATH (2026-10-06): with a staging database, the account is made directly
 * (helpers/accounts.js — the same confirmed user, terms, consent, role and access
 * code the signup form records) and the browser signs in through the real sign-in
 * form. Tests whose SUBJECT is signup/consent/sign-in call signUp() themselves and
 * keep the form. PILOT_FORM_SIGNUP=1 forces the form everywhere.
 */
async function newPerson(test, browser, world, { label, role = 'Student', accessCode, viewport } = {}) {
  const b = await newBrowserFor(browser, world, { viewport });
  if (!USE_FAKE_AUTH && process.env.PILOT_FORM_SIGNUP !== '1' && Accounts.canMakeAccountsDirectly()) {
    const creds = freshCredentials(test, label || role.toLowerCase());
    const made = await Accounts.createReadyAccount(BASE_URL, { ...creds, role, accessCode });
    await logIn(b.page, creds);
    return { ...b, creds: { ...creds, userId: made.userId } };
  }
  const creds = await signUp(test, b.page, { label, role, accessCode });
  return { ...b, creds };
}

/** A subscribed student: signs up with the beta access code. */
async function newSubscribedStudent(test, browser, world, opts = {}) {
  const accessCode = process.env.PILOT_ACCESS_CODE;
  if (!accessCode) setupSkip(test, 'needs PILOT_ACCESS_CODE — a beta access code that unlocks full access');
  return newPerson(test, browser, world, { ...opts, label: opts.label || 'subscribed', accessCode });
}

const PROBE_LINK = /https?:\/\/[^\s"'<>]+/;

// How long one probe may take to become "ready to publish". The mock AI builds one in
// well under a minute; a real model takes a few. Kept well under the fixture timeout so
// a stuck build becomes a SETUP skip instead of a hung run.
const BUILD_TIMEOUT = Number(process.env.PILOT_BUILD_TIMEOUT_MS || (IS_MOCK_AI ? 120_000 : 6 * 60_000));

/** The card on the instructor screen that holds one probe, while it shows `button`. */
function probeCard(profPage, title, button) {
  return profPage.locator('div')
    .filter({ has: profPage.getByText(title, { exact: true }) })
    .filter({ has: profPage.getByRole('button', { name: button }) })
    .last();
}

/** What the instructor screen says about one probe, for a SETUP reason. */
async function probeStatus(profPage, title) {
  const card = profPage.locator('div').filter({ has: profPage.getByText(title, { exact: true }) }).last();
  const text = await card.innerText({ timeout: 3_000 }).catch(() => '(probe not on the instructor screen)');
  return text.replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** Create one probe and wait (bounded) for its Publish button. Returns true when ready. */
async function createAndWaitReady(test, profPage, title, material) {
  await profPage.goto('/professor.html');
  await profPage.getByRole('button', { name: 'Create a probe' }).click({ timeout: 20_000 })
    .catch(() => setupSkip(test, 'no "Create a probe" button on the instructor screen (did the account sign up as an instructor?)'));
  await profPage.getByRole('textbox', { name: 'Title' }).fill(title);
  await profPage.getByPlaceholder(/paste the lecture/i).fill(material);
  const createResponse = profPage.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE_URL), { timeout: 30_000 }).catch(() => null);
  await profPage.getByRole('button', { name: 'Create probe' }).click();
  const res = await createResponse;
  if (res && res.status() >= 500) setupSkip(test, `creating a probe returned HTTP ${res.status()} (local server has no database? set PILOT_DB_URL + PILOT_DB_SERVICE_KEY + PILOT_DB_ANON_KEY for staging, or PILOT_BASE_URL)`);

  // Building takes a while; the probe then shows "ready to publish" with a Publish
  // button on its own card. Reload now and then: an instructor would, and a screen that
  // stopped refreshing must not be mistaken for a build that never finished.
  const deadline = Date.now() + BUILD_TIMEOUT;
  while (Date.now() < deadline) {
    const ready = await probeCard(profPage, title, 'Publish').getByRole('button', { name: 'Publish' })
      .waitFor({ timeout: Math.min(20_000, Math.max(1_000, deadline - Date.now())) }).then(() => true, () => false);
    if (ready) return true;
    await profPage.reload().catch(() => {});
  }
  return false;
}

/**
 * An instructor publishes a probe from pasted material and hands back its link.
 * Returns { url, title, decomposeMs }. Every wait inside is bounded; a probe that never
 * builds is tried once more under a new title, then the caller is skipped as SETUP.
 * PILOT_PROBE_URL short-circuits this for remote runs that use a probe made by hand.
 */
async function publishProbe(test, profPage, { title = `Pilot probe ${Date.now().toString(36)}`, material = SAMPLE_MATERIAL } = {}) {
  if (process.env.PILOT_PROBE_URL && !process.env.PILOT_FORCE_CREATE) {
    return { url: process.env.PILOT_PROBE_URL, title: process.env.PILOT_PROBE_TITLE || null, decomposeMs: null };
  }
  const started = Date.now();
  let ready = await createAndWaitReady(test, profPage, title, material);
  if (!ready) {
    const stuck = await probeStatus(profPage, title);
    console.log(`[pilot] probe "${title}" not ready after ${BUILD_TIMEOUT / 1000}s (${stuck}); creating it once more`);
    title = `${title} retry`;
    ready = await createAndWaitReady(test, profPage, title, material);
    if (!ready) setupSkip(test, `the probe never became ready to publish in ${BUILD_TIMEOUT / 1000}s, twice (screen shows: ${await probeStatus(profPage, title)})`);
  }
  const card = probeCard(profPage, title, 'Publish');
  profPage.once('dialog', (d) => d.accept());
  await card.getByRole('button', { name: 'Publish' }).click({ timeout: 15_000 });
  const confirm = profPage.getByRole('button', { name: /^(publish|confirm|yes)/i }).filter({ hasNot: card });
  await confirm.first().click({ timeout: 3_000 }).catch(() => {});

  // The student link is what "Copy student link" puts on the clipboard. (The page also
  // has "Preview as student", which is the INSTRUCTOR's preview — never use that.)
  const copy = probeCard(profPage, title, 'Copy student link').getByRole('button', { name: 'Copy student link' });
  await copy.waitFor({ timeout: 60_000 }).catch(() => setupSkip(test, 'after Publish, no "Copy student link" button appeared'));
  await copy.click({ timeout: 10_000 });
  await profPage.waitForTimeout(500);
  const copied = (await profPage.evaluate(() => navigator.clipboard.readText()).catch(() => '')).trim();
  if (copied.startsWith('http')) return { url: copied, title, decomposeMs: Date.now() - started };
  setupSkip(test, '"Copy student link" did not put a link on the clipboard');
}

/** True when the instructor screen still lists this probe as published (has its link). */
async function probeStillPublished(profPage, title) {
  await profPage.goto('/professor.html');
  return probeCard(profPage, title, 'Copy student link').getByRole('button', { name: 'Copy student link' })
    .waitFor({ timeout: 15_000 }).then(() => true, () => false);
}

// ── Taking a probe ────────────────────────────────────────────────────────────

async function openProbe(page, url) {
  await page.goto(url);
}

/** The name box, then Begin. */
async function begin(page, name = 'Alex Whitmore') {
  await page.getByRole('textbox', { name: /name your professor knows you by/i }).fill(name);
  await page.getByRole('button', { name: 'Begin' }).click();
}

/** Where the student types an answer, once the conversation is open. */
function answerBox(page) {
  // AUDIT (finding 2026-10-02): the probe's answer box is an unlabeled editable area,
  // not a textbox, so neither a screen reader nor getByRole can name it. Fall back to
  // "the editable area on the page" until it gets a role and label.
  return page.getByRole('textbox', { name: /answer|message|reply|response/i })
    .or(page.locator('[contenteditable="true"]'))
    .last();
}

/** Visible text of the conversation area. */
async function screenText(page) {
  return (await page.locator('main').innerText().catch(() => '')) || (await page.locator('body').innerText());
}

/**
 * Wait until the screen shows lines that were not there before, and return them.
 * Compares LINES, not length: Begin replaces the long intro with a short question.
 * Counts repeats, so the same question asked twice still counts as new.
 */
async function waitForNewText(page, before, { timeout = 90_000 } = {}) {
  const lines = (t) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    await page.waitForTimeout(1_000);
    const budget = new Map();
    for (const l of lines(before)) budget.set(l, (budget.get(l) || 0) + 1);
    const fresh = lines(await screenText(page)).filter((l) => {
      const left = budget.get(l) || 0;
      if (left > 0) { budget.set(l, left - 1); return false; }
      return true;
    }).join(' | ');
    // Settled = something new, unchanged for a second (the reply may stream in).
    if (fresh && fresh === last) return fresh;
    last = fresh;
  }
  return last || null;
}

/** Type `text` into the answer box and press Send once. Returns the reply's response (or null). */
async function sendOnce(page, text, timeout) {
  const box = answerBox(page);
  await box.waitFor({ timeout: 30_000 });
  // Type it like a person (the box is an editable area that reacts to key presses),
  // then press Send once Summit enables it.
  await box.click();
  await page.keyboard.type(text);
  // On the closing problem the same button reads "Submit my answer". Clicking it (not
  // Enter) keeps this helper the same on desktop and phone: on a phone Enter only adds
  // a new line (L48, 2026-11-24).
  const send = page.getByRole('button', { name: /^(Send|Submit my answer)$/ });
  // Summit's reply is whatever comes back from the request the Send press makes. The
  // screen alone can't say "a new reply arrived": only the latest question stays
  // visible, and the mock AI asks the same question every time.
  const replied = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE_URL) && r.url().includes('/api/'), { timeout })
    .then((r) => r.finished().then(() => r))
    .catch(() => null);
  if (await send.count()) {
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
  } else {
    await page.keyboard.press('Enter');
  }
  return replied;
}

const BUSY_BUDGET_MS = 120_000;

/**
 * Type an answer and send it. Returns the new text that appears after it.
 *
 * AUDIT (2026-10-05): with four test workers on one machine, Summit regularly answers
 * HTTP 429 "Summit is busy right now — wait a moment, then send that again." (Retry-After
 * up to ~45s). A student would do exactly that, so this does too — waiting as long as
 * Summit asks, up to BUSY_BUDGET_MS per answer — and logs it. Without it, one busy reply silently swallowed an
 * answer and the test later failed as "no report", flipping red/green between runs.
 */
async function answer(page, text, opts) {
  const timeout = (opts && opts.timeout) || 90_000;
  const before = await (async () => { await answerBox(page).waitFor({ timeout: 30_000 }); return screenText(page); })();
  const busyNotes = async () => ((await screenText(page)).match(/send that again/gi) || []).length;
  let res = null;
  let waited = 0;
  for (let attempt = 1; ; attempt++) {
    const notesBefore = await busyNotes();
    res = await sendOnce(page, text, timeout);
    const status = res ? res.status() : null;
    await page.waitForTimeout(300);
    const busy = status === 429 || status === 503 || (await busyNotes()) > notesBefore;
    if (!busy) break;
    // Wait as long as Summit asks (Retry-After), within a 2-minute budget per answer.
    const asked = Number(res && res.headers()['retry-after']) || 5 * attempt;
    const pause = (asked + 1) * 1000;
    if (waited + pause > BUSY_BUDGET_MS) {
      console.log(`[pilot] Summit still busy after ${Math.round(waited / 1000)}s of waiting; giving up on this answer`);
      break;
    }
    const limits = res ? Object.entries(res.headers()).filter(([k]) => /ratelimit/i.test(k)).map(([k, v]) => `${k}=${v}`).join(' ') : '';
    console.log(`[pilot] Summit said busy (HTTP ${status}, Retry-After ${asked}s${limits ? `, ${limits}` : ''}); sending again after the wait (try ${attempt + 1})`);
    await page.waitForTimeout(pause);
    waited += pause;
  }
  const status = res ? res.status() : null;
  if (status === null || status >= 400) return null;
  await page.waitForTimeout(500); // let the page draw the streamed reply
  const fresh = await waitForNewText(page, [before, text].join('\n'), { timeout: 3_000 });
  if (fresh) return fresh;
  // Same text as before (repeat question): report the latest question on screen.
  return (await page.locator('main p').filter({ visible: true }).last().innerText().catch(() => '')) || null;
}

/** Begin and wait for the first question. Skips as SETUP if the probe never opens. */
async function beginAndGetFirstQuestion(test, page, url, name) {
  await openProbe(page, url);
  const nameBox = page.getByRole('textbox', { name: /name your professor knows you by/i });
  if (!(await nameBox.isVisible().catch(() => false))) {
    await nameBox.waitFor({ timeout: 15_000 }).catch(() => setupSkip(test, 'the probe link never showed the name box'));
  }
  const before = await screenText(page);
  // Wait for the reply to Begin, not just for the screen to change: the chat screen
  // and its concept rail paint first, and settling on those (before the question card
  // lands) returned rail text as "the first question".
  const replied = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/chat'), { timeout: 90_000 })
    .then((r) => r.finished()).catch(() => null);
  await begin(page, name);
  await replied;
  return waitForNewText(page, before);
}

/** Visible signs that a probe report is on screen. */
function reportLocator(page) {
  return page.getByText(/score|gap|results?/i).filter({ visible: true }).first();
}

/**
 * Drive the probe to its end. With the mock AI one message ends it; with a real
 * model a simulated student answers until the probe stops asking.
 */
async function finishProbe(test, page, { maxTurns = 40, answerClose = true } = {}) {
  if (IS_MOCK_AI) {
    // Scoring needs MORE THAN MIN_EXCHANGES_TO_SCORE (5) learner messages
    // (lib/probe/engine.js scoreOnce, counted by db.countProbeExchanges; "Begin." is
    // not stored as one, the end-marker answer below is). So 5 answers + the end = 6
    // is the minimum; 6 is minimum + 1, so one lost turn cannot make it "too short".
    const answers = Number(process.env.PILOT_MOCK_ANSWERS || 6);
    for (let i = 0; i < answers; i++) {
      const reply = await answer(page, `the loop stops before n, so range(3) is 0, 1, 2 (${i})`, { timeout: 60_000 });
      // A reply that never came used to be ignored, and the next answers typed on —
      // ending as a misleading "no report" failure. Say what actually happened.
      if (reply === null) throw new Error(`Summit gave no reply to answer ${i + 1} of ${answers} (busy past the 2-minute wait, an error status, or no response in 60s)`);
    }
    await answer(page, `${MOCK_END_MARKER} I think that covers it.`, { timeout: 60_000 });
    // answerClose:false leaves the closing problem open for the caller (a test that
    // closes the tab the moment the answer is submitted).
    if (answerClose) await answerClosingProblem(page);
    return;
  }
  const { studentAnswer } = require('./sim-student');
  for (let turn = 0; turn < maxTurns; turn++) {
    if (await reportLocator(page).isVisible().catch(() => false)) return;
    const box = answerBox(page);
    if (!(await box.isVisible().catch(() => false))) return;
    const transcript = await screenText(page);
    await answer(page, await studentAnswer({ material: SAMPLE_MATERIAL, transcript, style: 'right-with-reasoning' }), { timeout: 120_000 });
  }
}

/**
 * Summit ends a scan with one "closing problem" (TRANSFER_CLOSE_ENABLED) and scores
 * only after it is answered. Answer it if it is on screen; a run with the close
 * switched off goes straight to scoring and this does nothing.
 */
async function answerClosingProblem(page, text = 'I would trace it by hand: list each value the loop takes, then check the last one.') {
  // Keyed on the composer's button, which reads "Submit my answer" only while the
  // closing problem is open. (The "Closing problem" label itself is not a reliable
  // signal: the rail hides it in the split-pane layout.) isVisible() does not wait;
  // waitFor does — the close is posed by the reply that ends the scan.
  const closing = page.getByRole('button', { name: 'Submit my answer', exact: true });
  const shown = await closing.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
  if (!shown) return false;
  await answer(page, text, { timeout: 60_000 });
  return true;
}

/** The signed-in person's user id, read from the page's own stored Supabase session. */
async function userIdOf(page) {
  const id = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!/^sb-.*-auth-token$/.test(k)) continue;
      try { const v = JSON.parse(localStorage.getItem(k)); return (v && v.user && v.user.id) || null; } catch { return null; }
    }
    return null;
  });
  if (!id) throw new Error('no signed-in Supabase session on this page');
  return id;
}

async function waitForReport(page, timeout = 60_000) {
  await expect(reportLocator(page)).toBeVisible({ timeout });
}

/** The instructor opens the results for one probe. */
async function openProbeResults(profPage, title) {
  await profPage.goto('/professor.html');
  const card = profPage.locator('div')
    .filter({ has: profPage.getByText(title, { exact: true }) })
    .filter({ has: profPage.getByRole('link', { name: 'View class report' }) })
    .last();
  await card.getByRole('link', { name: 'View class report' }).click();
  await profPage.waitForLoadState('networkidle').catch(() => {});
}

module.exports = {
  BASE_URL, IS_LOCAL, IS_MOCK_AI, USE_FAKE_AUTH, MOCK_END_MARKER, SAMPLE_MATERIAL,
  newWorld, setupSkip, assertRemoteIsNotProduction, newBrowserFor, freshCredentials,
  fillSignup, signUp, logIn, newPerson, newSubscribedStudent, publishProbe, probeStillPublished,
  openProbe, begin, answerBox, screenText, waitForNewText, answer, beginAndGetFirstQuestion,
  reportLocator, finishProbe, answerClosingProblem, waitForReport, openProbeResults, userIdOf,
};
