// @covers L43
// Taylor (2026-11-12): "make the feedback link always available". Before this, the
// tutoring chat, the project page and the course page had NO way to send feedback, and
// the probe page's link sat only beside the answer box and on the report — the start,
// loading and scoring screens had none.
//
// Each page now carries a "Feedback" button in its header. Checked at PHONE width, where
// a crowded header is most likely to push it off screen or cause sideways scrolling.
//
// Counter-example (run): remove the header button from any one page → that page's test
// goes red ("Feedback" not visible).

const { test, expect } = require('@playwright/test');

const PHONE = { width: 390, height: 620 };
const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;
const session = {
  access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtb2NrLWZiIiwiZXhwIjo5OTk5OTk5OTk5fQ.fake',
  refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer',
  user: { id: 'mock-fb-student', email: 'fb@summit-test.local' },
};

async function signedIn(page) {
  await page.addInitScript(({ key, s }) => { try { localStorage.setItem(key, JSON.stringify(s)); } catch (_) {} }, { key: AUTH_KEY, s: session });
  // The chat page's sign-in gate keys on SUMMIT_SUPABASE.ref; pin it to the stored key's ref.
  await page.route('**/supabase-config.js', (r) => r.fulfill({ contentType: 'application/javascript',
    body: `window.SUMMIT_SUPABASE = { url: 'https://${PROJECT_REF}.supabase.co', anonKey: 'anon', ref: '${PROJECT_REF}' };` }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: ' + JSON.stringify(session) + ' } }),'
      + ' getUser: async () => ({ data: { user: ' + JSON.stringify(session.user) + ' } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
}

// The button is in view, opens a feedback box, and the page does not scroll sideways.
async function expectFeedbackReachable(page) {
  const btn = page.getByRole('button', { name: 'Feedback', exact: true });
  await expect(btn).toBeVisible();
  await expect(btn).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'the header pushes the page sideways').toBeLessThanOrEqual(0);
  await btn.click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

test.use({ viewport: PHONE });

test('given the tutoring chat on a phone, when the student wants to give feedback, then a Feedback button is in view and opens the feedback box', async ({ page }) => {
  // Signed in (guest demo mode hides the whole header on purpose).
  await signedIn(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  // A student who has accepted consent (otherwise the page sends them to /intro.html).
  await page.route('**/api/me/state', (r) => r.fulfill({ json: { consentSeenAt: '2026-11-01T00:00:00Z', hasActivity: true } }));
  // A loaded project adds the "in project Trees" label and the Project button — the
  // crowded header a real course student sees.
  await page.route('**/api/projects/copy-1', (r) => r.fulfill({ json: { project: {
    id: 'copy-1', name: 'Trees', masterGameplan: { decomposition: [] }, stage: 'first_session', isTemplate: false,
    courseId: 'course-1', sessions: [], sourceFiles: [] } } }));
  // A real student reaches the chat through a project (bare "/" forwards to the dashboard).
  await page.goto('/?projectId=copy-1');
  await expect(page.locator('.header-actions')).toBeVisible();
  // Adding a button must not push the others off a phone screen (the header clips).
  for (const name of ['Dashboard', 'Settings']) {
    await expect(page.locator('.header-actions').getByText(name, { exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expectFeedbackReachable(page);
});

test('given a course project page on a phone, when the student wants to give feedback, then a Feedback button is in view and opens the feedback box', async ({ page }) => {
  await signedIn(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/projects/copy-1', (r) => r.fulfill({ json: { project: {
    id: 'copy-1', name: 'Trees', scopeDescription: null, masterGameplan: null, stage: 'first_session', isTemplate: false,
    courseId: 'course-1', probeOptIn: false, probeMaterialId: null, sessions: [], sourceFiles: [],
    decompose: { state: 'ready', reason: null, attempts: 1, canRetry: false } } } }));
  await page.goto('/onboarding/project.html?id=copy-1');
  await expect(page.getByRole('heading', { name: 'Sessions' })).toBeVisible();
  await expectFeedbackReachable(page);
});

test('given the course page on a phone, when the student wants to give feedback, then a Feedback button is in view and opens the feedback box', async ({ page }) => {
  await signedIn(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.goto('/onboarding/course-student.html?id=course-1');
  await expectFeedbackReachable(page);
});

test('given the probe page before any question (loading/start), when the student wants to give feedback, then a Feedback button is in view and opens the feedback box', async ({ page }) => {
  await signedIn(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.goto('/probe.html?materialId=mat-1');
  await expectFeedbackReachable(page);
});
