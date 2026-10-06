// @covers C6
//
// FOUND BY THE PILOT SUITE (2026-10-05): signup.html sent POST /api/me/accept-terms
// and POST /api/me/consent after the account was created, never looked at the
// response (a 500 resolved just like a 200), swallowed any throw as "best-effort",
// and redirected to the dashboard regardless. A student could finish signing up with
// NO terms-acceptance row and NO consent record — and nothing on screen said so.
//
// THE CONTRACT (Taylor, ruling #92, 2026-10-05): signup is not finished until BOTH
// are saved. On failure, retry with a short backoff; if it still fails, show a clear
// error and do NOT redirect. What gets recorded is unchanged — only that it must
// succeed.
//
// RED-BEFORE-GREEN (2026-10-05): against 202af90 both failure cases navigate to the
// dashboard and show no error.
//
// Run: npx playwright test tests/browser/signup-finishes-without-consent.spec.js

const { test, expect } = require('@playwright/test');

async function stubSupabase(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u-new" } } } }),'
      + ' signUp: async () => ({ data: { session: { access_token: "t" }, user: { id: "u-new" } }, error: null }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
  await page.route('**/onboarding/dashboard.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>DASHBOARD</h1>' }));
}

// `fail` names the endpoint that keeps failing; returns the per-endpoint call count.
async function routeWrites(page, fail) {
  const calls = { terms: 0, consent: 0 };
  await page.route('**/api/me/accept-terms', (r) => {
    calls.terms += 1;
    return fail === 'terms' ? r.fulfill({ status: 500, json: { error: 'accept_terms_failed' } }) : r.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/me/consent', (r) => {
    calls.consent += 1;
    return fail === 'consent' ? r.fulfill({ status: 500, json: { error: 'set_consent_failed' } }) : r.fulfill({ json: { ok: true } });
  });
  return calls;
}

async function signUp(page) {
  await page.goto('/onboarding/signup.html');
  await page.locator('#email').fill('new-student@example.edu');
  await page.locator('#password').fill('correct-horse');
  await page.locator('#accept-terms').check();
  await page.locator('#create-btn').click();
}

for (const which of ['terms', 'consent']) {
  test(`a failing ${which} save keeps the student on signup with an error`, async ({ page }) => {
    await stubSupabase(page);
    const calls = await routeWrites(page, which);
    await signUp(page);

    await expect(page.locator('#error')).toContainText(/couldn.t save/i, { timeout: 10_000 });
    expect(page.url()).toContain('/onboarding/signup.html');
    await expect(page.getByText('DASHBOARD')).toHaveCount(0);
    expect(calls[which], 'it was retried before giving up').toBeGreaterThan(1);
  });
}

test('when both saves succeed, signup proceeds to the dashboard as today', async ({ page }) => {
  await stubSupabase(page);
  const calls = await routeWrites(page, null);
  await signUp(page);
  await expect(page.getByText('DASHBOARD')).toBeVisible({ timeout: 10_000 });
  expect(calls.terms).toBe(1);
  expect(calls.consent).toBe(1);
});

test('a failed save can be retried with the same button, and then proceeds', async ({ page }) => {
  await stubSupabase(page);
  let termsFail = true;
  await page.route('**/api/me/accept-terms', (r) => (termsFail
    ? r.fulfill({ status: 500, json: { error: 'accept_terms_failed' } })
    : r.fulfill({ json: { ok: true } })));
  await page.route('**/api/me/consent', (r) => r.fulfill({ json: { ok: true } }));
  await signUp(page);
  await expect(page.locator('#error')).toContainText(/couldn.t save/i, { timeout: 10_000 });

  termsFail = false;
  await page.locator('#create-btn').click();
  await expect(page.getByText('DASHBOARD')).toBeVisible({ timeout: 10_000 });
});
