// @covers A8
//
// BUG (Taylor, 2026-10-06): an instructor sometimes logs in to the STUDENT home — only
// the probes they can join, nothing to create. The way out was Settings → Student,
// then Settings → Instructor again.
//
// THE CAUSE, in plain words: sign-in asks the server "is this an instructor?", and the
// only place that answer gets written is signup — as a fire-and-forget call whose
// result nobody read (signup.html writeRole). When it failed, the account stayed a
// student on the server while the browser still remembered "instructor", so the
// Settings toggle showed Instructor as already chosen and clicking it did nothing.
//
// THE CONTRACT (Taylor, ruling #123, 2026-10-06):
//   - no Student/Instructor switch in Settings, for anyone;
//   - signup as an instructor does not finish until the role is saved — error, stay,
//     retry with the same button (the ruling #92 pattern for terms + consent).
//
// The real end-to-end version (fresh login on staging lands on the right home) lives
// in tests/pilot/code/pilot-flows.spec.js. This file is the deterministic gate half.
//
// Run: npx playwright test tests/browser/instructor-lands-as-student.spec.js

const { test, expect } = require('@playwright/test');

async function stubSupabase(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u1", email: "p@example.edu" } } } }),'
      + ' signUp: async () => ({ data: { session: { access_token: "t" }, user: { id: "u1" } }, error: null }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
}

// ── Settings: no role switch for either role ─────────────────────────────────

for (const instructor of [false, true]) {
  const who = instructor ? 'an instructor' : 'a student';
  const other = instructor ? 'Student' : 'Instructor';
  test(`${who} sees no switch to ${other} in Settings`, async ({ page }) => {
    // COUNTER-EXAMPLE: the toggle markup at settings.html (#role-toggle with a
    // Student and an Instructor pill) — this is red while it renders.
    await page.addInitScript((r) => localStorage.setItem('summit_role', r), instructor ? 'instructor' : 'student');
    await stubSupabase(page);
    await page.route('**/api/me/role', (r) => r.fulfill({ json: { instructor } }));
    await page.route('**/api/me/menu', (r) => r.fulfill({ json: {} }));
    await page.route('**/api/me/state', (r) => r.fulfill({ json: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true } }));
    await page.goto('/settings.html');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: other, exact: true }), `Settings offers ${who} a switch to ${other}`).toHaveCount(0);
    await expect(page.locator('#role-toggle'), 'the role toggle is still on the page').toHaveCount(0);
  });
}

test('Settings still sends an instructor back to the instructor home', async ({ page }) => {
  // The negative case: removing the toggle must not strand the back-link on the
  // student dashboard. COUNTER-EXAMPLE: deleting the server reconcile along with the
  // toggle, so an instructor with no browser hint is sent to /onboarding/dashboard.html.
  await stubSupabase(page);
  await page.route('**/api/me/role', (r) => r.fulfill({ json: { instructor: true } }));
  await page.route('**/api/me/menu', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/me/state', (r) => r.fulfill({ json: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true } }));
  await page.goto('/settings.html');
  await expect(page.locator('a[href="/professor.html"]').first(), 'no link back to the instructor home').toBeAttached({ timeout: 5_000 });
});

// ── Signup: the instructor role must be saved before signup finishes ────────

async function signUpAsInstructor(page, { roleFails }) {
  await stubSupabase(page);
  await page.route('**/api/me/accept-terms', (r) => r.fulfill({ json: { ok: true } }));
  await page.route('**/api/me/consent', (r) => r.fulfill({ json: { ok: true } }));
  await page.route('**/professor.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>INSTRUCTOR HOME</h1>' }));
  const state = { fail: roleFails, posts: 0 };
  await page.route('**/api/me/role', (r) => {
    if (r.request().method() !== 'POST') return r.fulfill({ json: { instructor: false } });
    state.posts += 1;
    return state.fail ? r.fulfill({ status: 500, json: { error: 'set_role_failed' } }) : r.fulfill({ json: { success: true, instructor: true } });
  });
  await page.goto('/onboarding/signup.html');
  await page.locator('.role-tile[data-role="instructor"]').click();
  await page.locator('#email').fill('new-prof@example.edu');
  await page.locator('#password').fill('correct-horse');
  await page.locator('#accept-terms').check();
  await page.locator('#create-btn').click();
  return state;
}

test('a failing instructor-role save keeps the instructor on signup with an error', async ({ page }) => {
  // COUNTER-EXAMPLE: the old writeRole — swallow the failure, redirect anyway.
  const state = await signUpAsInstructor(page, { roleFails: true });
  await expect(page.locator('#error'), 'no error shown when the role failed to save').toContainText(/couldn.t save/i, { timeout: 10_000 });
  expect(page.url(), 'signup finished even though the instructor role was never saved').toContain('/onboarding/signup.html');
  await expect(page.getByText('INSTRUCTOR HOME')).toHaveCount(0);
  expect(state.posts, 'the role save was retried before giving up').toBeGreaterThan(1);
});

test('the failed role save can be retried with the same button, and then proceeds', async ({ page }) => {
  const state = await signUpAsInstructor(page, { roleFails: true });
  await expect(page.locator('#error')).toContainText(/couldn.t save/i, { timeout: 10_000 });
  state.fail = false;
  await page.locator('#create-btn').click();
  await expect(page.getByText('INSTRUCTOR HOME'), 'retry did not reach the instructor home').toBeVisible({ timeout: 10_000 });
});

test('a student signup never writes an instructor role', async ({ page }) => {
  // The negative case. COUNTER-EXAMPLE: hardening the write by sending the role for
  // every signup — a student tile posting instructor:true makes every learner a prof.
  await stubSupabase(page);
  await page.route('**/api/me/accept-terms', (r) => r.fulfill({ json: { ok: true } }));
  await page.route('**/api/me/consent', (r) => r.fulfill({ json: { ok: true } }));
  await page.route('**/onboarding/dashboard.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>DASHBOARD</h1>' }));
  const posts = [];
  await page.route('**/api/me/role', (r) => { posts.push(r.request().postData()); return r.fulfill({ json: { success: true } }); });
  await page.goto('/onboarding/signup.html');
  await page.locator('#email').fill('new-student@example.edu');
  await page.locator('#password').fill('correct-horse');
  await page.locator('#accept-terms').check();
  await page.locator('#create-btn').click();
  await expect(page.getByText('DASHBOARD')).toBeVisible({ timeout: 10_000 });
  expect(posts.filter((b) => b && b.includes('true')), 'a student signup wrote instructor:true').toHaveLength(0);
});
