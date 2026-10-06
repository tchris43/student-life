// @covers C7
//
// The PAGE half of ruling #94. /api/probe/v2/start now refuses a fresh probe with
// 403 { error: 'agreements_required', missing: [...] } when the student has no
// terms acceptance or no consent record (server half: tests/verify/
// probe-starts-without-consent.test.js). This pins what the student SEES:
//   - missing terms   -> sent to /legal/accept.html with ?next= back to the SAME
//                        probe link; accepting there returns them to it;
//   - a ?next= that is not a same-site path is ignored (no open redirect);
//   - missing consent only -> a message on the start screen, never a generic
//                        "could not start", and no redirect loop through accept.html.
//
// RED-BEFORE-GREEN (2026-10-05): before the page change a 403 showed "Could not
// start. Please try again." and accept.html always went to the landing page.
//
// Run: npx playwright test tests/browser/probe-starts-without-consent.spec.js

const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

async function stubAuth(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
}

test('missing terms: Begin sends the student to accept them, with the way back', async ({ page }) => {
  await stubAuth(page);
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ status: 403, json: { error: 'agreements_required', missing: ['terms', 'consent'] } }));
  await page.route('**/legal/accept.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>ACCEPT</h1>' }));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.getByText('ACCEPT')).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname).toBe('/legal/accept.html');
  expect(url.searchParams.get('next')).toBe('/probe.html?materialId=m1');
});

test('missing consent only: a clear message on the start screen, no redirect', async ({ page }) => {
  await stubAuth(page);
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ status: 403, json: { error: 'agreements_required', missing: ['consent'] } }));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#startState')).toContainText(/privacy/i);
  await expect(page.locator('#startState')).not.toContainText('Could not start');
  expect(new URL(page.url()).pathname).toBe('/probe.html');
});

async function stubAccept(page) {
  await stubAuth(page);
  await page.route('**/api/me/legal-status', (r) => r.fulfill({ json: {
    current: { terms: '2026-09-18', privacy: '2026-08-28' }, accepted: { terms: null, privacy: null }, behind: ['terms', 'privacy'],
  } }));
  await page.route('**/api/me/accept-terms', (r) => r.fulfill({ json: { recorded: true } }));
  await page.route('**/api/me/landing', (r) => r.fulfill({ json: { landing: '/onboarding/dashboard.html' } }));
  await page.route('**/probe.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>BACK AT THE PROBE</h1>' }));
  await page.route('**/onboarding/dashboard.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>DASHBOARD</h1>' }));
}

test('accept.html returns the student to the probe link after accepting', async ({ page }) => {
  await stubAccept(page);
  await page.goto('/legal/accept.html?next=' + encodeURIComponent('/probe.html?materialId=m1'));
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('materialId')).toBe('m1');
});

test('accept.html ignores a ?next= that leaves the site', async ({ page }) => {
  await stubAccept(page);
  await page.goto('/legal/accept.html?next=' + encodeURIComponent('//evil.example/x'));
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('DASHBOARD')).toBeVisible();
});
