// @covers A7
//
// FOUND BY REVIEW (2026-10-05): accept.html's ?next= check was a string test —
// "starts with '/', second char is not '/' or '\'". `?next=%2F%09%2Fevil.example`
// is "/<TAB>/evil.example": it passes that check, and the browser strips the tab
// when navigating, so the student is sent to //evil.example — an open redirect on
// the page every first-time probe-taker now passes through (rulings #94/#96).
//
// THE CONTRACT (Taylor, ruling #97): parse ?next= as a URL against this origin and
// honour it only if the ORIGIN is ours; use pathname+search+hash. Applies to the
// post-accept redirect AND the "Continue" link. Anything else -> normal landing.
//
// RED-BEFORE-GREEN (2026-10-05): against 261dd1b the tab and newline variants
// navigate to evil.example.
//
// Run: npx playwright test tests/browser/accept-next-open-redirect.spec.js

const { test, expect } = require('@playwright/test');

async function stub(page, { behind = ['terms', 'privacy'] } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/me/legal-status', (r) => r.fulfill({ json: {
    current: { terms: '2026-09-18', privacy: '2026-08-28' }, accepted: { terms: null, privacy: null }, behind,
  } }));
  await page.route('**/api/me/state', (r) => r.fulfill({ json: { consentSeenAt: '2026-09-01T00:00:00Z', consentResearch: true, consentMemory: true } }));
  await page.route('**/api/me/accept-terms', (r) => r.fulfill({ json: { recorded: true } }));
  await page.route('**/api/me/landing', (r) => r.fulfill({ json: { landing: '/onboarding/dashboard.html' } }));
  await page.route('**/onboarding/dashboard.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>DASHBOARD</h1>' }));
  await page.route('**/probe.html*', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>BACK AT THE PROBE</h1>' }));
  // Match the HOST, not the string: the hostile value is also in accept.html's own query.
  await page.route((url) => url.hostname.includes('evil.example'), (r) => r.fulfill({ contentType: 'text/html', body: '<h1>EVIL</h1>' }));
}

const HOSTILE = {
  'tab': '/\t/evil.example/x',
  'newline': '/\n/evil.example/x',
  'carriage return': '/\r/evil.example/x',
  'backslash': '/' + String.fromCharCode(92) + 'evil.example/x',   // "/\evil..."
  'double slash': '//evil.example/x',
  'absolute URL': 'https://evil.example/x',
  'javascript:': 'javascript:alert(1)',
  // Ruling #105: same-origin by URL parse, but the PATH normalises to //evil.example,
  // which a browser then reads as protocol-relative (off-site).
  'dot-segment (/./)': '/.//evil.example/x',
  'dot-dot-segment (/../)': '/..//evil.example/x',
};

for (const [name, next] of Object.entries(HOSTILE)) {
  test(`a ${name} ?next= never leaves the site after accepting`, async ({ page }) => {
    await stub(page);
    await page.goto('/legal/accept.html?next=' + encodeURIComponent(next));
    await page.locator('#accept-terms').check();
    await page.locator('#accept-btn').click();
    await expect(page.getByText('DASHBOARD')).toBeVisible();
    expect(new URL(page.url()).hostname).not.toContain('evil');
  });
}

test('the Continue link never points off-site either', async ({ page }) => {
  await stub(page, { behind: [] });
  await page.goto('/legal/accept.html?next=' + encodeURIComponent('/\t/evil.example/x'));
  const link = page.locator('#card-nothing .alt-link a');
  await expect(link).toBeVisible();
  const href = await link.evaluate((a) => a.href);
  expect(new URL(href).hostname).not.toContain('evil');
});

test('a same-site probe link still works, query string and all', async ({ page }) => {
  await stub(page);
  await page.goto('/legal/accept.html?next=' + encodeURIComponent('/probe.html?materialId=m1'));
  await page.locator('#accept-terms').check();
  await page.locator('#accept-btn').click();
  await expect(page.getByText('BACK AT THE PROBE')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('materialId')).toBe('m1');
});
