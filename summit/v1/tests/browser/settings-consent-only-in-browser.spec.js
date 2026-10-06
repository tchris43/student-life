// @covers C5
//
// FOUND BY REVIEW (2026-10-05): Settings' two privacy toggles ("Remember me across
// sessions", "Help improve Summit") only wrote localStorage and flashed "Saved".
// The account columns the server actually reads (profiles.consent_research /
// consent_memory) never changed, so a student who turned research consent OFF in
// Settings was still consenting as far as the research view knew — and the page
// told them it was saved. On load the boxes reflected the browser, not the account.
//
// THE CONTRACT (Taylor, ruling #95, 2026-10-05):
//   - a toggle writes to the server (POST /api/me/consent);
//   - "Saved" only on success; an error otherwise (and the box goes back);
//   - on open, the boxes show the SERVER's values (GET /api/me/state);
//   - the localStorage keys other pages read stay in sync.
//
// RED-BEFORE-GREEN (2026-10-05): against the unfixed page no consent POST is ever
// sent, "Saved" shows on a failed save, and the boxes ignore the server.
//
// Run: npx playwright test tests/browser/settings-consent-only-in-browser.spec.js

const { test, expect } = require('@playwright/test');

async function stub(page, { state, consentStatus = 200, stateStatus = 200, stateGate = null }) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u1", email: "s@example.edu" } } } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
  await page.route('**/api/me/role', (r) => r.fulfill({ json: { instructor: false } }));
  await page.route('**/api/me/menu', (r) => r.fulfill({ json: {} }));
  await page.route('**/api/me/state', async (r) => {
    if (stateGate) await stateGate;            // hold the account read until the test releases it
    return stateStatus === 200 ? r.fulfill({ json: state }) : r.fulfill({ status: stateStatus, json: { error: 'state_load_failed' } });
  });
  const posts = [];
  await page.route('**/api/me/consent', (r) => {
    posts.push(JSON.parse(r.request().postData() || '{}'));
    return consentStatus === 200
      ? r.fulfill({ json: { consentSeenAt: '2026-09-01T00:00:00Z' } })
      : r.fulfill({ status: consentStatus, json: { error: 'set_consent_failed' } });
  });
  return posts;
}

test('the boxes show the account, not the browser', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('summit_consent', 'false');
    localStorage.setItem('summit_consent_memory', 'false');
  });
  await stub(page, { state: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true, hasActivity: true } });
  await page.goto('/settings.html');
  await expect(page.locator('#research-checkbox')).toBeChecked();
  await expect(page.locator('#memory-checkbox')).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('summit_consent'))).toBe('true');
});

test('turning research OFF writes research:false to the server, then says Saved', async ({ page }) => {
  // Browser and server agree here, so this case isolates the SAVE, not the load.
  await page.addInitScript(() => {
    localStorage.setItem('summit_consent', 'true');
    localStorage.setItem('summit_consent_memory', 'true');
  });
  const posts = await stub(page, { state: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true, hasActivity: true } });
  await page.goto('/settings.html');
  await expect(page.locator('#research-checkbox')).toBeChecked();
  await page.locator('#research-checkbox').uncheck();

  await expect(page.locator('#saved-hint')).toHaveClass(/show/);
  expect(posts.length).toBe(1);
  // Ruling #98: ONLY the flag that changed is sent; setConsent leaves the other alone.
  expect(posts[0]).toEqual({ research: false });
  expect(await page.evaluate(() => localStorage.getItem('summit_consent'))).toBe('false');
});

test('a failed save shows an error, never "Saved", and the box goes back', async ({ page }) => {
  // Browser and server agree here, so this case isolates the SAVE, not the load.
  await page.addInitScript(() => {
    localStorage.setItem('summit_consent', 'true');
    localStorage.setItem('summit_consent_memory', 'true');
  });
  await stub(page, { state: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true, hasActivity: true }, consentStatus: 500 });
  await page.goto('/settings.html');
  await expect(page.locator('#research-checkbox')).toBeChecked();
  // click(), not uncheck(): the page puts the box back once the save fails, and
  // uncheck() would read that correct revert as its own click having failed.
  await page.locator('#research-checkbox').click();

  await expect(page.locator('#consent-error')).toContainText(/couldn.t save/i);
  await expect(page.locator('#saved-hint')).not.toHaveClass(/show/);
  await expect(page.locator('#research-checkbox')).toBeChecked();   // reflects what the server still holds
  expect(await page.evaluate(() => localStorage.getItem('summit_consent'))).not.toBe('false');
});

// ── Ruling #98 ───────────────────────────────────────────────────────────────
const ON = { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true, hasActivity: true };

test('flipping memory sends memory only — never research', async ({ page }) => {
  const posts = await stub(page, { state: ON });
  await page.goto('/settings.html');
  await expect(page.locator('#memory-checkbox')).toBeEnabled();
  await page.locator('#memory-checkbox').uncheck();
  await expect(page.locator('#saved-hint')).toHaveClass(/show/);
  expect(posts).toEqual([{ memory: false }]);
});

test('the toggles stay disabled until the account read lands', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const posts = await stub(page, { state: ON, stateGate: gate });
  await page.goto('/settings.html');
  await expect(page.locator('#research-checkbox')).toBeDisabled();
  await expect(page.locator('#memory-checkbox')).toBeDisabled();
  release();
  await expect(page.locator('#research-checkbox')).toBeEnabled();
  await expect(page.locator('#memory-checkbox')).toBeEnabled();
  expect(posts).toEqual([]);
});

test('if the account read fails, the page says so and the toggles stay disabled', async ({ page }) => {
  const posts = await stub(page, { state: ON, stateStatus: 500 });
  await page.goto('/settings.html');
  await expect(page.locator('#consent-error')).toContainText(/couldn.t load/i);
  await expect(page.locator('#research-checkbox')).toBeDisabled();
  await expect(page.locator('#memory-checkbox')).toBeDisabled();
  expect(posts).toEqual([]);
});

// ── Ruling #107 ──────────────────────────────────────────────────────────────
// An account that has never made a privacy choice reads back null for a flag. The
// page must not invent one: nothing is written to browser storage for a null flag,
// that toggle stays disabled, and a short neutral note says why. Only explicit
// choices are ever written.
test('no choice on the account: nothing written locally, toggles disabled, a note says why', async ({ page }) => {
  const posts = await stub(page, { state: { consentSeenAt: null, consentResearch: null, consentMemory: null, hasActivity: false } });
  await page.goto('/settings.html');
  await expect(page.locator('#consent-error')).toHaveText("You haven't made this privacy choice yet, so it can't be changed here.");
  await expect(page.locator('#research-checkbox')).toBeDisabled();
  await expect(page.locator('#memory-checkbox')).toBeDisabled();
  const local = await page.evaluate(() => [localStorage.getItem('summit_consent'), localStorage.getItem('summit_consent_memory')]);
  expect(local).toEqual([null, null]);
  expect(posts).toEqual([]);
});

test('one flag chosen, the other null: only the chosen one is written and enabled', async ({ page }) => {
  await stub(page, { state: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: false, consentMemory: null, hasActivity: true } });
  await page.goto('/settings.html');
  await expect(page.locator('#research-checkbox')).toBeEnabled();
  await expect(page.locator('#research-checkbox')).not.toBeChecked();
  await expect(page.locator('#memory-checkbox')).toBeDisabled();
  const local = await page.evaluate(() => [localStorage.getItem('summit_consent'), localStorage.getItem('summit_consent_memory')]);
  expect(local).toEqual(['false', null]);
  // Saving the chosen flag must not wake the unchosen one, nor write its key.
  await page.locator('#research-checkbox').check();
  await expect(page.locator('#saved-hint')).toHaveClass(/show/);
  await expect(page.locator('#memory-checkbox')).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('summit_consent_memory'))).toBeNull();
});
