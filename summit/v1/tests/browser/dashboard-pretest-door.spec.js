// THE LEARNER PRE-TEST DOOR, DRIVEN IN A REAL BROWSER.
//
// WHY THIS FILE EXISTS (Taylor 2026-09-18). tests/unit/dashboard-pretest-door.test.js
// proves what the gate RETURNS and what the markup SAYS. Neither is what a student sees.
// The Pre-Test label carries an inline `display:flex`, and an inline declaration beats
// any selector — so a `hidden` attribute on that element is a no-op unless a rule fights
// it with !important. Every source-level assertion can be green while the radio is on
// screen. That gap is the whole reason this spec exists, and per CLAUDE.md a claim about
// what renders is not settled by reading CSS.
//
// COUNTER-EXAMPLES (each is the edit that turns one of these red — all four were run):
//   * delete `#probe-mode-pretest-label[hidden] { display:none !important }`
//       -> "the student is never offered Pre-Test" fails: the radio is visible although
//          the hidden attribute is present. This is the inline-display trap, caught.
//   * delete the `hidden` attribute from the label
//       -> same test fails, from the other direction.
//   * make the failed-fetch path fall through to revealing the door
//       -> "a broken flag endpoint still shows one choice" fails.
//   * hard-code applyPreTestDoor to leave the label hidden
//       -> "with the flag ON the student is offered Pre-Test" fails, which is what
//          proves the off-tests are measuring a real gate rather than a stuck one.
//
// HONEST FLOOR: this drives the wizard to the quiz slide and asserts visibility. It says
// nothing about whether choosing Pre-Test would WORK — the server still accepts
// 'pretest' at the runtime, deliberately, for the one already-published material.

const { test, expect } = require('@playwright/test');

const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;

function mockSession() {
  return {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
      + '.eyJzdWIiOiJtb2NrLXByZXRlc3QtZG9vciIsImlzcyI6InN1bW1pdC10ZXN0IiwiZXhwIjo5OTk5OTk5OTk5fQ'
      + '.summit-pretest-door-fake-signature',
    refresh_token: 'mock-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-user-pretest-door', email: 'pretest-door@summit-test.local' },
  };
}

// Supabase is stubbed at the CDN so nothing here can reach the real project, and the
// page's auth guard sees a session instead of bouncing to signin.
async function stubSupabase(page, { projectsEnabled = true } = {}) {
  // Projects are locked by default (2026-11-09). This file tests the new-project
  // wizard as it behaves once switched on, so the menu says they are on -- except in
  // the one test below that checks the locked state.
  await page.route('**/api/me/menu', (r) => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ isPaying: true, projectsEnabled, menu: [], settings: [] }),
  }));
  await page.addInitScript(
    ({ key, session }) => { try { localStorage.setItem(key, JSON.stringify(session)); } catch (_) {} },
    { key: AUTH_KEY, session: mockSession() },
  );
  // The projects list is irrelevant here; stub it so the view renders the same way every
  // run whether or not a database happens to be reachable.
  await page.route('**/api/projects', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ projects: [] }),
  }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: ' + JSON.stringify(mockSession()) + ' } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
}

// Walk the wizard to the quiz slide. The quiz step only exists once files are chosen
// (activeSteps()), so the upload step is not skippable here.
async function openWizardToQuiz(page) {
  await page.locator('#open-new-project').click();
  const next = page.locator('#wizard-next');
  await next.click();                                   // info -> upload
  await page.locator('#project-files').setInputFiles({
    name: 'material.txt', mimeType: 'text/plain', buffer: Buffer.from('a paragraph of source material'),
  });
  await next.click();                                   // upload -> name
  await page.locator('#new-project-form input[name="name"]').fill('Door spec project');
  await next.click();                                   // name -> quiz
  await expect(page.locator('#probe-mode-block')).toBeVisible();
}

const preTestLabel = (page) => page.locator('#probe-mode-pretest-label');
const quickScopeRadio = (page) => page.locator('input[name="probe_mode"][value="gapfinder"]');

// The projects lock: no create button at all, and a plain "coming soon" in its place.
// Counter-example: set #open-new-project's hidden to false regardless of
// projectsEnabled and this goes red (seen 2026-11-09).
test('while projects are locked, the dashboard offers no way to create one', async ({ page }) => {
  await stubSupabase(page, { projectsEnabled: false });
  await page.goto('/onboarding/dashboard.html#projects');
  await expect(page.locator('#projects-coming-soon')).toBeVisible();
  await expect(page.locator('#open-new-project')).toBeHidden();
  await expect(page.getByRole('button', { name: /create your first project/i })).toHaveCount(0);
});

// ─────────────────────────────────────────────────────────────────────
// OFF — the load-bearing half. Four ways the answer can fail to say yes.
// ─────────────────────────────────────────────────────────────────────

test('the student is never offered Pre-Test when the server says off', async ({ page }) => {
  await stubSupabase(page);
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  // The real server answers here, with the flag unset — the shipped default.
  await expect(preTestLabel(page)).toBeHidden();
  await expect(quickScopeRadio(page)).toBeVisible();
  // Not merely invisible: nothing a click could reach.
  await expect(page.locator('input[name="probe_mode"][value="pretest"]')).toBeHidden();
});

test('a broken flag endpoint still shows one choice', async ({ page }) => {
  await stubSupabase(page);
  await page.route('**/api/door-flags', (r) => r.fulfill({ status: 500, body: 'boom' }));
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeHidden();
  await expect(quickScopeRadio(page)).toBeVisible();
});

test('a flag endpoint that never answers still shows one choice', async ({ page }) => {
  await stubSupabase(page);
  await page.route('**/api/door-flags', (r) => r.abort());
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeHidden();
  await expect(quickScopeRadio(page)).toBeVisible();
});

test('an older server that has never heard of the flag shows one choice', async ({ page }) => {
  await stubSupabase(page);
  // A 200 with no preTest field — the shape a stale deploy would send.
  await page.route('**/api/door-flags', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({}),
  }));
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeHidden();
});

test('a truthy-but-not-true answer is still off', async ({ page }) => {
  await stubSupabase(page);
  await page.route('**/api/door-flags', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ preTest: 'true', deepConcept: 1 }),
  }));
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeHidden();
});

// ─────────────────────────────────────────────────────────────────────
// ON — the counter-example that proves the gate is real, not stuck shut.
// ─────────────────────────────────────────────────────────────────────

test('with the flag ON the student is offered Pre-Test, and it is selectable', async ({ page }) => {
  await stubSupabase(page);
  await page.route('**/api/door-flags', (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ preTest: true, deepConcept: false }),
  }));
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeVisible();
  const radio = page.locator('input[name="probe_mode"][value="pretest"]');
  await radio.check();
  await expect(radio).toBeChecked();
});

// A door that opens on the second wizard open but not the first (or the reverse) is the
// bug the re-assert in openWizard exists for. reset() must not resurrect a shut door.
test('the door holds its state across a close and reopen', async ({ page }) => {
  await stubSupabase(page);
  await page.goto('/onboarding/dashboard.html#projects');   // the + New project button lives in this view
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeHidden();
  await page.locator('#cancel-new-project').click();
  await openWizardToQuiz(page);
  await expect(preTestLabel(page)).toBeHidden();
});
