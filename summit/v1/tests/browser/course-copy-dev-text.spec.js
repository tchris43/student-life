// @covers L35
// A student opening their copy of a course project saw the developer's page: "A2 will
// work from…", "Agent 2 will build it on session 1", a "Master gameplan" card, "Raw files
// were discarded after parsing. Parsed text is what A2 reads.", "+ Upload another source"
// and "Delete project" (Taylor, prod walk 2026-11-11). The professor's own project page
// keeps all of it.
//
// Counter-example (run): revert public/onboarding/project.html → the student test goes red.

const { test, expect } = require('@playwright/test');

const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;
const session = {
  access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJtb2NrLWNvcHkiLCJleHAiOjk5OTk5OTk5OTl9.fake',
  refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer',
  user: { id: 'mock-copy-student', email: 'copy@summit-test.local' },
};

const DEV_TEXT = [/A2\b/, /Agent 2/, /Master gameplan/, /Raw files were discarded/, /Upload another source/, /Delete project/];

async function openProject(page, project) {
  await page.addInitScript(({ key, s }) => { try { localStorage.setItem(key, JSON.stringify(s)); } catch (_) {} }, { key: AUTH_KEY, s: session });
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: ' + JSON.stringify(session) + ' } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
  await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route(`**/api/projects/${project.id}`, (r) => r.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ project }),
  }));
  await page.goto(`/onboarding/project.html?id=${project.id}`);
  await expect(page.getByRole('heading', { name: 'Sessions' })).toBeVisible();
}

const base = {
  name: 'Trees', scopeDescription: null, masterGameplan: null, stage: 'first_session',
  probeOptIn: false, probeMaterialId: null, sessions: [],
  sourceFiles: [{ id: 'f1', filename: 'CS111_Trees_SOURCE.md', mimeType: 'text/markdown', parsedTextLength: 13301 }],
  decompose: { state: 'ready', reason: null, attempts: 1, canRetry: false },
};

test('given a student\'s copy of a course project, when they open its page, then no developer text, upload or delete control is shown', async ({ page }) => {
  await openProject(page, { ...base, id: 'copy-1', isTemplate: false, courseId: 'course-1' });
  const body = page.locator('body');
  for (const re of DEV_TEXT) await expect(body).not.toContainText(re);
  await expect(page.getByText('CS111_Trees_SOURCE.md')).toBeVisible();   // their material is still listed
  await expect(page.locator('[data-delete-source]')).toHaveCount(0);
});

test('given the owner\'s own project (not a course copy), when they open its page, then the gameplan, upload and delete controls are still there', async ({ page }) => {
  await openProject(page, { ...base, id: 'own-1', isTemplate: false, courseId: null });
  await expect(page.getByRole('heading', { name: 'Master gameplan' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Upload another source' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete project' })).toBeVisible();
});
