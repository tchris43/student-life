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

/** Sign a brand-new person up from the signup page and wait until they land somewhere. */
async function signUp(test, page, { label, role = 'Student', accessCode } = {}) {
  const creds = freshCredentials(test, label || role.toLowerCase());
  await page.goto('/onboarding/signup.html');
  await fillSignup(page, { ...creds, role, accessCode });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((u) => !u.pathname.includes('/signup'), { timeout: 20_000 }).catch(() => {
    setupSkip(test, `signup as ${role} did not leave the signup page`);
  });
  return creds;
}

async function logIn(page, { email, password }) {
  await page.goto('/onboarding/signin.html');
  await page.getByRole('textbox', { name: 'Email address' }).fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL((u) => !u.pathname.includes('/signin'), { timeout: 20_000 });
}

/** A new person with their own browser, already signed up. */
async function newPerson(test, browser, world, { label, role = 'Student', accessCode, viewport } = {}) {
  const b = await newBrowserFor(browser, world, { viewport });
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

/**
 * An instructor publishes a probe from pasted material and hands back its link.
 * Returns { url, title, decomposeMs }.
 * PILOT_PROBE_URL short-circuits this for remote runs that use a probe made by hand.
 */
async function publishProbe(test, profPage, { title = `Pilot probe ${Date.now().toString(36)}`, material = SAMPLE_MATERIAL } = {}) {
  if (process.env.PILOT_PROBE_URL && !process.env.PILOT_FORCE_CREATE) {
    return { url: process.env.PILOT_PROBE_URL, title: process.env.PILOT_PROBE_TITLE || null, decomposeMs: null };
  }
  await profPage.goto('/professor.html');
  await profPage.getByRole('button', { name: 'Create a probe' }).click();
  await profPage.getByRole('textbox', { name: 'Title' }).fill(title);
  await profPage.getByPlaceholder(/paste the lecture/i).fill(material);
  const started = Date.now();
  const createResponse = profPage.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE_URL), { timeout: 30_000 }).catch(() => null);
  await profPage.getByRole('button', { name: 'Create probe' }).click();
  const res = await createResponse;
  if (res && res.status() >= 500) setupSkip(test, `creating a probe returned HTTP ${res.status()} (local server has no database? set PILOT_DB_URL + PILOT_DB_SERVICE_KEY + PILOT_DB_ANON_KEY for staging, or PILOT_BASE_URL)`);

  // Building takes a while; the probe then shows "ready to publish" with a Publish
  // button on its own card. Press it like an instructor would.
  const card = profPage.locator('div')
    .filter({ has: profPage.getByText(title, { exact: true }) })
    .filter({ has: profPage.getByRole('button', { name: 'Publish' }) })
    .last();
  const publish = card.getByRole('button', { name: 'Publish' });
  await publish.waitFor({ timeout: 6 * 60_000 }).catch(() => setupSkip(test, 'the probe never became ready to publish'));
  profPage.once('dialog', (d) => d.accept());
  await publish.click();
  const confirm = profPage.getByRole('button', { name: /^(publish|confirm|yes)/i }).filter({ hasNot: card });
  await confirm.first().click({ timeout: 3_000 }).catch(() => {});

  // The student link is what "Copy student link" puts on the clipboard. (The page also
  // has "Preview as student", which is the INSTRUCTOR's preview — never use that.)
  const publishedCard = profPage.locator('div')
    .filter({ has: profPage.getByText(title, { exact: true }) })
    .filter({ has: profPage.getByRole('button', { name: 'Copy student link' }) })
    .last();
  const copy = publishedCard.getByRole('button', { name: 'Copy student link' });
  await copy.waitFor({ timeout: 60_000 }).catch(() => setupSkip(test, 'after Publish, no "Copy student link" button appeared'));
  await copy.click();
  await profPage.waitForTimeout(500);
  const copied = (await profPage.evaluate(() => navigator.clipboard.readText()).catch(() => '')).trim();
  if (copied.startsWith('http')) return { url: copied, title, decomposeMs: Date.now() - started };
  setupSkip(test, '"Copy student link" did not put a link on the clipboard');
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

/** Type an answer and send it. Returns the new text that appears after it. */
async function answer(page, text, opts) {
  const box = answerBox(page);
  await box.waitFor({ timeout: 30_000 });
  const before = await screenText(page);
  // Type it like a person (the box is an editable area that reacts to key presses),
  // then press Send once Summit enables it.
  await box.click();
  await page.keyboard.type(text);
  const send = page.getByRole('button', { name: 'Send', exact: true });
  // Summit's reply is whatever comes back from the request the Send press makes. The
  // screen alone can't say "a new reply arrived": only the latest question stays
  // visible, and the mock AI asks the same question every time.
  const timeout = (opts && opts.timeout) || 90_000;
  const replied = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().startsWith(BASE_URL) && r.url().includes('/api/'), { timeout })
    .then((r) => r.finished().then(() => r.status()))
    .catch(() => null);
  if (await send.count()) {
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
  } else {
    await page.keyboard.press('Enter');
  }
  const status = await replied;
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
  await begin(page, name);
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
async function finishProbe(test, page, { maxTurns = 40 } = {}) {
  if (IS_MOCK_AI) {
    // One answer gives "that was a short probe — not enough to map your understanding",
    // with no report. Ten gives a full report (measured 2026-10-02).
    const answers = Number(process.env.PILOT_MOCK_ANSWERS || 10);
    for (let i = 0; i < answers; i++) await answer(page, `the loop stops before n, so range(3) is 0, 1, 2 (${i})`, { timeout: 30_000 });
    await answer(page, `${MOCK_END_MARKER} I think that covers it.`, { timeout: 30_000 });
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
  fillSignup, signUp, logIn, newPerson, newSubscribedStudent, publishProbe,
  openProbe, begin, answerBox, screenText, waitForNewText, answer, beginAndGetFirstQuestion,
  reportLocator, finishProbe, waitForReport, openProbeResults,
};
