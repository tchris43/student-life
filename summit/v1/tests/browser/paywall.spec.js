// @covers M1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Playwright smoke test for the paywall page + Stripe Checkout integration.
//
// Why this exists:
//   On 2026-05-21, the initial Stripe Drive shipped a bug where paywall.html's
//   Buy click handler used `window.supabase` (wrong global) and didn't load
//   the Supabase JS client at all, so no Authorization: Bearer header was
//   ever attached. Server returned 401 → frontend showed "session may have
//   expired" even for freshly-signed-in users. This was caught on the FIRST
//   real smoke test (Taylor clicking Buy in prod), but should have been
//   caught BEFORE push. This test would have caught it.
//
// What it covers:
//   1. Page renders correctly (title, hero copy, Buy button)
//   2. Without a Supabase session, the fetch goes WITHOUT Authorization →
//      frontend correctly shows the sign-in error message
//   3. With a mocked Supabase session, the fetch attaches the JWT as
//      Authorization: Bearer header → frontend redirects to the URL the
//      server returns
//
// Test pattern:
//   - Mock Supabase session via localStorage (Supabase JS v2 stores the
//     session JSON under `sb-<project-ref>-auth-token`)
//   - Use page.route() to intercept /api/stripe/create-checkout and capture
//     the request headers — verify Authorization: Bearer was attached
//   - No actual Stripe API calls — fully isolated test

const { test, expect } = require('@playwright/test');
const { openSales } = require('./helpers/sales');

// Every test in this file exercises the Subscribe path, which is hidden while
// sales are closed (pricing.js SELLING = false, 2026-09-30). They run against
// an opened copy so the checkout wiring stays guarded for when sales reopen.
// The CLOSED state is pinned in sales-closed.spec.js.
test.beforeEach(async ({ page }) => { await openSales(page); });

// Project ref for Summit's Supabase — must match SUPABASE_URL in paywall.html.
// If this changes (different project), update both this file and paywall.html.
const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const SUPABASE_AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;

// Builds a mock session object matching the shape Supabase JS v2 expects in
// localStorage. The access_token must be JWT-shaped (header.payload.signature)
// or Supabase JS will reject it during getSession() init and return null,
// causing authedFetch to fall back to unauthed and bypassing our regression
// check. The token here is structurally valid JWT but cryptographically fake —
// it never hits the network so signature verification doesn't matter.
// expires_at is set 1 hour in the future so getSession() doesn't try refresh.
function mockSession() {
  // Header: {"alg":"HS256","typ":"JWT"} → base64url
  // Payload: {"sub":"mock-user","iss":"summit-test","exp":<future>} → base64url
  // Signature: arbitrary base64url
  const access_token =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
    '.eyJzdWIiOiJtb2NrLXVzZXItcGF5d2FsbC1zcGVjIiwiaXNzIjoic3VtbWl0LXRlc3QiLCJleHAiOjk5OTk5OTk5OTl9' +
    '.summit-paywall-spec-fake-signature-not-verified-anywhere';
  return {
    access_token,
    refresh_token: 'mock-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-user-id-paywall-spec', email: 'test@summit-test.local' },
  };
}

// =====================================================
// Test 1a: default view — BOTH paid paths visible (Taylor ruled 2026-09-09)
// Subscribe is the headline; a beta code is the second path. The
// interest-capture form and its decline link were removed with the same ruling:
// they asked people to raise a hand for a plan now one click away.
//
// WHAT THIS TEST GUARDS. Making Subscribe the default by SWAPPING the views —
// the obvious edit — deletes the code input from the page and locks out every
// Reynolds-forwarded prof and pilot participant, who have no other way in.
// The redeem assertions below are the counter-example: they go red on that edit.
// =====================================================

test('paywall default view shows BOTH subscribe and redeem-code', async ({ page }) => {
  await page.goto('/onboarding/paywall.html');

  await expect(page.locator('#hero-title')).toContainText('Keep learning with Summit');
  await expect(page.locator('#hero-subtitle')).toContainText('$7.99/month');

  // Subscribe — the headline path
  await expect(page.locator('#stripe-card')).toBeVisible();
  await expect(page.locator('#add-payment-btn')).toContainText('Subscribe');
  await expect(page.locator('#add-payment-btn')).toContainText('$7.99/month');

  // WHAT THE SUBSCRIPTION INCLUDES — a promise, so it is pinned.
  // A price with no contents is the most avoidable reason a student closes this
  // tab (Taylor, 2026-09-11: "we need to make it so that it actually shows them
  // what is included"). The assertions name the SUBSTANCE of each line, not its
  // exact wording, so a copy edit does not go red but a deletion does.
  //
  // COUNTER-EXAMPLE: removing the #includes-list element turns this red.
  const includes = page.locator('#includes-list li');
  await expect(includes).toHaveCount(3);
  await expect(includes.nth(0)).toContainText('tutor');
  await expect(includes.nth(1)).toContainText('projects');
  await expect(includes.nth(2)).toContainText('Cancel anytime');

  // Redeem-code — LOAD-BEARING: the only path for code-holding profs/pilots.
  await expect(page.locator('#redeem-card')).toBeVisible();
  await expect(page.locator('#redeem-code')).toBeVisible();
  await expect(page.locator('#redeem-btn')).toContainText('Redeem code');

  // Interest-capture is GONE from the DOM, not merely hidden.
  await expect(page.locator('#interest-card')).toHaveCount(0);
  await expect(page.locator('#decline-link')).toHaveCount(0);

  // Legal links present
  await expect(page.locator('a[href="/legal/refund-policy.html"]')).toBeVisible();
  await expect(page.locator('a[href="/legal/terms.html"]')).toBeVisible();
  await expect(page.locator('a[href="/legal/privacy.html"]')).toBeVisible();
});

// =====================================================
// Test 1b: ?stripe=1 is an INERT alias now — old links must still work
// The param used to gate the Stripe card. It no longer gates anything; this
// pins that an old bookmark or emailed link lands on the same working page
// rather than a blank or half-rendered one.
// =====================================================

test('paywall ?stripe=1 renders identically to the default view', async ({ page }) => {
  await page.goto('/onboarding/paywall.html?stripe=1');

  await expect(page.locator('#hero-title')).toContainText('Keep learning with Summit');
  await expect(page.locator('#hero-subtitle')).toContainText('$7.99/month');
  await expect(page.locator('#stripe-card')).toBeVisible();
  await expect(page.locator('#redeem-card')).toBeVisible();
  await expect(page.locator('#add-payment-btn')).toContainText('$7.99/month');
});

// =====================================================
// The three interest-capture flow tests that stood here (email submit, the
// "redeem it here" escape hatch, and the decline link) were DELETED 2026-09-09
// with the UI they drove. /api/interest itself is untouched and still holds the
// signups already collected — it simply has no caller in the product any more.
// =====================================================

// =====================================================
// Redeem-code form tests — Option E (UI back on default view, hard-gate path)
// =====================================================

test('redeem-code form: bypass code → shows bypass-activated message', async ({ page }) => {
  await page.route('**/api/redeem-code', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, grantType: 'bypass' }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.fill('#redeem-code', 'REYNOLDS-DEMO');

  const responsePromise = page.waitForResponse('**/api/redeem-code', { timeout: 5000 });
  await page.click('#redeem-btn');
  await responsePromise;

  await expect(page.locator('#redeem-success')).toBeVisible({ timeout: 2000 });
  await expect(page.locator('#redeem-success-msg')).toContainText('Bypass activated');

  // Cards hidden after a successful redeem -- INCLUDING Subscribe.
  //
  // COUNTER-EXAMPLE: dropping the stripe-card hide from the redeem handler
  // turns this red. It was not needed while Subscribe sat behind ?stripe=1;
  // once both paid paths render together, leaving it up sells $7.99/month to
  // someone who just redeemed free access.
  await expect(page.locator('#stripe-card')).toBeHidden();
  await expect(page.locator('#redeem-card')).toBeHidden();

  // Continue-to-Summit link IS present (redeem = ONLY path with continue).
  // Pinned as "an in-app destination", not a literal path: 3e38956 deliberately
  // repointed it from / to /onboarding/dashboard.html and this assertion, which
  // hard-coded href="/", went red on a change that was not a bug.
  await expect(page.locator('#redeem-success a[href^="/"]')).toBeVisible();
});

test('redeem-code form: credits code → shows N-credits-added message', async ({ page }) => {
  await page.route('**/api/redeem-code', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, grantType: 'credits', creditsAdded: 5 }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.fill('#redeem-code', 'SUMMIT-EARLY-5');

  const responsePromise = page.waitForResponse('**/api/redeem-code', { timeout: 5000 });
  await page.click('#redeem-btn');
  await responsePromise;

  await expect(page.locator('#redeem-success')).toBeVisible({ timeout: 2000 });
  await expect(page.locator('#redeem-success-msg')).toContainText('5 credits added');
  await expect(page.locator('#redeem-success a[href^="/"]')).toBeVisible();
});

test('redeem-code form: invalid code → shows error, redeem-card stays visible', async ({ page }) => {
  await page.route('**/api/redeem-code', async (route) => {
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'code_invalid_or_redeemed' }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.fill('#redeem-code', 'FAKE-CODE-123');

  const responsePromise = page.waitForResponse('**/api/redeem-code', { timeout: 5000 });
  await page.click('#redeem-btn');
  await responsePromise;

  await expect(page.locator('#redeem-error')).toContainText('not found', { timeout: 2000 });
  await expect(page.locator('#redeem-card')).toBeVisible(); // card stays for retry
  await expect(page.locator('#redeem-btn')).toBeEnabled();
});
// Test 3: Stripe Buy click without session — fetch goes WITHOUT Authorization
// =====================================================

test('Stripe Buy click without Supabase session sends fetch WITHOUT Authorization header', async ({ page }) => {
  let requestSeen = null;
  await page.route('**/api/stripe/create-checkout', async (route) => {
    requestSeen = {
      method: route.request().method(),
      headers: route.request().headers(),
    };
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'sign_in_required' }),
    });
  });

  await page.goto('/onboarding/paywall.html?stripe=1');
  await page.click('#add-payment-btn');

  // Wait for error to render. Copy changed 2026-09-09: the probe report now
  // sends fresh GUESTS here, and "sign in again" was wrong for someone who never
  // signed in. The signed-out 401 must offer a clickable way in, not a dead
  // sentence -- that link is the assertion, not the wording around it.
  await expect(page.locator('#stripe-error')).toContainText('sign in', { timeout: 5000 });
  await expect(page.locator('#stripe-error a[href="/onboarding/signin.html"]')).toBeVisible();

  expect(requestSeen).not.toBeNull();
  expect(requestSeen.method).toBe('POST');
  expect(requestSeen.headers['authorization']).toBeUndefined();

  await expect(page.locator('#add-payment-btn')).toBeEnabled();
});

// =====================================================
// Test 3: with session — fetch attaches Authorization: Bearer, redirect fires
// =====================================================
// THIS IS THE REGRESSION TEST FOR THE 2026-05-21 PAYWALL.HTML AUTH BUG.
// If this test passes, the Buy click handler is correctly attaching the JWT.
// If it fails, the Authorization header is missing — the bug has regressed.

test('Stripe Buy click WITH Supabase session attaches Authorization: Bearer header', async ({ page }) => {
  // Seed Supabase session in localStorage BEFORE the page loads.
  await page.addInitScript(
    ({ key, session }) => {
      try {
        localStorage.setItem(key, JSON.stringify(session));
      } catch (_) {}
    },
    { key: SUPABASE_AUTH_KEY, session: mockSession() },
  );

  let requestSeen = null;
  await page.route('**/api/stripe/create-checkout', async (route) => {
    requestSeen = {
      method: route.request().method(),
      headers: route.request().headers(),
    };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_test_paywall_spec' }),
    });
  });
  await page.route('**checkout.stripe.com/**', (route) => route.abort());

  await page.goto('/onboarding/paywall.html?stripe=1');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });

  // CRITICAL: set up waitForRequest BEFORE click. The fetch happens during
  // the click promise chain, so we need to be listening first.
  const requestPromise = page.waitForRequest('**/api/stripe/create-checkout', { timeout: 5000 });
  await page.click('#add-payment-btn');
  const stripeRequest = await requestPromise;

  // READ THE HEADERS OFF THE REQUEST WE AWAITED, NOT OFF THE ROUTE HANDLER'S
  // SIDE-CHANNEL (fixed 2026-09-01). `requestSeen` is assigned inside the
  // page.route callback, which resolves on its own timeline: waitForRequest could
  // return while that callback had not yet run, and the very next line asserted
  // `requestSeen` was not null. That is a race, and it stayed invisible until the
  // browser tier joined the deploy gate -- under load the two timelines separate
  // often enough to block roughly one push in three.
  // The awaited request IS the request, so take the headers from it. requestSeen is
  // kept only as a fallback for the (now impossible) case where it landed first.
  requestSeen = requestSeen || { method: stripeRequest.method(), headers: stripeRequest.headers() };

  expect(requestSeen).not.toBeNull();
  expect(requestSeen.method).toBe('POST');

  // CRITICAL ASSERTION — Authorization header must be present + Bearer-shaped.
  // The 2026-05-21 bug had this header undefined because window.supabase
  // (wrong global) was used instead of window.supabaseClient.
  expect(requestSeen.headers['authorization']).toBeDefined();
  expect(requestSeen.headers['authorization']).toMatch(/^Bearer /);
  // Recognizable substring from the mockSession's JWT signature segment —
  // confirms the actual mock token (not some other supabase-internal token)
  // was attached. If supabaseClient swapped tokens during init, this catches it.
  expect(requestSeen.headers['authorization']).toContain('summit-paywall-spec');
});
