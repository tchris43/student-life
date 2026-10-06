// @covers C7
//
// RULING #96 (Taylor, 2026-10-05). A fresh probe needs a terms acceptance AND a
// consent record (ruling #94), but no page could record consent for a student who
// was already signed in — the consent-only case was pointed at Settings as a
// stopgap. Now /legal/accept.html records consent too when it is missing:
//   - it shows the same beta-review sentence signup shows;
//   - it saves exactly what signup saves: POST /api/me/consent {research:true, memory:true};
//   - same must-succeed rule as signup (#92): retry, then an error, and the student is
//     NEVER returned to the probe without it;
//   - when consent is already on record, nothing about consent is written (a student
//     who withdrew research consent is not silently re-opted in);
//   - probe.html sends a consent-only student here too (the Settings pointer is gone).
//
// RED-BEFORE-GREEN (2026-10-05): against e183c82 accept.html never writes consent
// and shows "nothing to accept" to a consent-only student; probe.html shows the
// Settings sentence instead of redirecting.
//
// Run: npx playwright test tests/browser/accept-records-missing-consent.spec.js

const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

const NEXT = '/probe.html?materialId=m1';
// Ruling #99: signup's EXACT consent sentence (signup.html, the direct-arrival note).
const BETA = 'Summit is in private beta. Creating an account means your sessions may be reviewed to help improve it.';

async function stub(page, { behind = [], consentSeenAt = null, consentResearch = null, consentMemory = null, consentStatus = 200 } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/me/legal-status', (r) => r.fulfill({ json: {
    current: { terms: '2026-09-18', privacy: '2026-08-28' },
    accepted: behind.length ? { terms: null, privacy: null } : { terms: '2026-09-18', privacy: '2026-08-28' },
    behind,
  } }));
  await page.route('**/api/me/state', (r) => r.fulfill({ json: { consentSeenAt, consentResearch, consentMemory, hasActivity: true } }));
  const calls = { terms: [], consent: [] };
  await page.route('**/api/me/accept-terms', (r) => { calls.terms.push(JSON.parse(r.request().postData())); return r.fulfill({ json: { recorded: true } }); });
  await page.route('**/api/me/consent', (r) => {
    calls.consent.push(JSON.parse(r.request().postData()));
    return consentStatus === 200 ? r.fulfill({ json: { consentSeenAt: 'now' } }) : r.fulfill({ status: consentStatus, json: { error: 'set_consent_failed' } });
  });
  await page.route('**/api/me/landing', (r) => r.fulfill({ json: { landing: '/onboarding/dashboard.html' } }));
  await page.route('**/probe.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>BACK AT THE PROBE</h1>' }));
  return calls;
}

test('consent missing, terms fine: shows the beta sentence, records consent only, returns to the probe', async ({ page }) => {
  const calls = await stub(page, { behind: [], consentSeenAt: null });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await expect(page.locator('#card-accept')).toBeVisible();
  await expect(page.getByText(BETA)).toBeVisible();
  // Ruling #99: signup's checkbox, links and all — no builder-written copy.
  const label = page.locator('#card-accept .consent-row');
  await expect(label).toContainText('I accept the Terms of Service and Privacy Policy.');
  await expect(label.locator('a[href="/legal/terms.html"]')).toHaveText('Terms of Service');
  await expect(label.locator('a[href="/legal/privacy.html"]')).toHaveText('Privacy Policy');
  await expect(page.getByText('Before you continue, please confirm this.')).toHaveCount(0);
  await expect(page.getByText('I agree.', { exact: true })).toHaveCount(0);
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(calls.consent).toEqual([{ research: true, memory: true }]);
  expect(calls.terms).toEqual([]);
});

// Ruling #100: a browser that already said NO keeps saying no. When the account has
// no consent record but this browser's own keys hold 'false', that is what gets
// recorded — each flag from its own key; anything else falls back to signup's values.
for (const [label, local, expected] of [
  ['research refused locally', { summit_consent: 'false' }, { research: false, memory: true }],
  ['memory refused locally', { summit_consent_memory: 'false' }, { research: true, memory: false }],
  ['both refused locally', { summit_consent: 'false', summit_consent_memory: 'false' }, { research: false, memory: false }],
  ['local says true', { summit_consent: 'true', summit_consent_memory: 'true' }, { research: true, memory: true }],
]) {
  test(`no account record, ${label}: records ${JSON.stringify(expected)}`, async ({ page }) => {
    await page.addInitScript((kv) => { for (const k of Object.keys(kv)) localStorage.setItem(k, kv[k]); }, local);
    const calls = await stub(page, { behind: [], consentSeenAt: null });
    await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
    await page.locator('#accept-terms').check();
    await page.locator('#accept-btn').click();
    await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
    expect(calls.consent).toEqual([expected]);
  });
}

test('both missing: records terms AND consent, then returns', async ({ page }) => {
  const calls = await stub(page, { behind: ['terms', 'privacy'], consentSeenAt: null });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await expect(page.getByText(BETA)).toBeVisible();
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(calls.terms.length).toBe(1);
  expect(calls.consent).toEqual([{ research: true, memory: true }]);
});

test('consent save keeps failing: retried, then an error — never back to the probe', async ({ page }) => {
  const calls = await stub(page, { behind: [], consentSeenAt: null, consentStatus: 500 });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.locator('#error')).toContainText(/did not save|couldn.t save/i, { timeout: 10_000 });
  expect(new URL(page.url()).pathname).toBe('/legal/accept.html');
  expect(calls.consent.length).toBeGreaterThan(1);
});

test('consent already on record: nothing about consent is written', async ({ page }) => {
  const calls = await stub(page, { behind: ['terms', 'privacy'], consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: false, consentMemory: true });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await expect(page.locator('#card-accept')).toBeVisible();
  await expect(page.getByText(BETA)).toHaveCount(0);
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(calls.consent).toEqual([]);
});

test('probe.html sends a consent-only student to accept.html, with the way back', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ status: 403, json: { error: 'agreements_required', missing: ['consent'] } }));
  await page.route('**/legal/accept.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>ACCEPT</h1>' }));
  await page.goto(NEXT);
  await beginNamed(page);
  await expect(page.getByText('ACCEPT')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('next')).toBe(NEXT);
});

// ── Ruling #110 ──────────────────────────────────────────────────────────────
// Pre-018 accounts have consent_seen_at set but BOTH choices null. They must be
// asked too, and only the choices that are actually missing are recorded — an
// explicit choice already on the account is never overwritten.
test('seen_at set but both choices null (pre-018): asks, records signup values', async ({ page }) => {
  const calls = await stub(page, { behind: [], consentSeenAt: '2026-05-01T00:00:00Z' });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await expect(page.getByText(BETA)).toBeVisible();
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(calls.consent).toEqual([{ research: true, memory: true }]);
});

test('pre-018 with a local "no" for research: records research false (#100 still honoured)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('summit_consent', 'false'));
  const calls = await stub(page, { behind: [], consentSeenAt: '2026-05-01T00:00:00Z' });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(calls.consent).toEqual([{ research: false, memory: true }]);
});

test('one choice made, the other null: asks, records ONLY the missing one', async ({ page }) => {
  const calls = await stub(page, { behind: [], consentSeenAt: '2026-05-01T00:00:00Z', consentResearch: false, consentMemory: null });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent(NEXT));
  await expect(page.getByText(BETA)).toBeVisible();
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(calls.consent).toEqual([{ memory: true }]);   // research:false is never overwritten
});
