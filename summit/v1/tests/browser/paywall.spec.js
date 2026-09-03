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
// Test 1a: default view (no ?stripe=1) — both redeem + interest forms visible
// Per Option E (2026-05-21): redeem-code is the only continue path;
// interest-capture is signal only (no grant, no continue from that path).
// =====================================================

test('paywall default view shows redeem-code + interest-capture forms', async ({ page }) => {
  await page.goto('/onboarding/paywall.html');

  // Hero copy reflects beta posture
  await expect(page.locator('#hero-title')).toContainText('private beta');

  // Both default-view cards visible; Stripe card hidden
  await expect(page.locator('#redeem-card')).toBeVisible();
  await expect(page.locator('#interest-card')).toBeVisible();
  await expect(page.locator('#stripe-card')).toBeHidden();

  // Redeem-code controls
  await expect(page.locator('#redeem-code')).toBeVisible();
  await expect(page.locator('#redeem-btn')).toContainText('Redeem code');

  // Interest-capture controls
  await expect(page.locator('#interest-email')).toBeVisible();
  await expect(page.locator('#interest-btn')).toContainText('Yes — email me');

  // Decline link is visible (signal-only path)
  await expect(page.locator('#decline-link')).toBeVisible();
  await expect(page.locator('#decline-link')).toContainText('No thanks');

  // Legal links present
  await expect(page.locator('a[href="/legal/refund-policy.html"]')).toBeVisible();
  await expect(page.locator('a[href="/legal/terms.html"]')).toBeVisible();
  await expect(page.locator('a[href="/legal/privacy.html"]')).toBeVisible();
});

// =====================================================
// Test 1b: ?stripe=1 view — Stripe Buy is shown, interest hidden
// =====================================================

test('paywall ?stripe=1 view shows Stripe Buy (not interest-capture)', async ({ page }) => {
  await page.goto('/onboarding/paywall.html?stripe=1');

  // Hero copy switches to "out of credits"
  // Migration 099: credits are no longer sold, so "you've used all your credits"
  // read as a dead end on what is now the subscribe page.
  await expect(page.locator('#hero-title')).toContainText('Keep learning with Summit');
  // Migration 099: the 5-credit pack was retired; the paid path is the
  // $7.99/mo subscription (Taylor ruled 2026-09-01).
  await expect(page.locator('#hero-subtitle')).toContainText('$7.99/month');

  // Stripe card is visible; interest card is hidden
  await expect(page.locator('#stripe-card')).toBeVisible();
  await expect(page.locator('#interest-card')).toBeHidden();
  await expect(page.locator('#add-payment-btn')).toContainText('Subscribe');
  await expect(page.locator('#add-payment-btn')).toContainText('$7.99/month');
});

// =====================================================
// Test 2: interest-capture submission with valid email → confirmation
// =====================================================

test('interest-capture: email submit records signal + shows confirmation (no continue link)', async ({ page }) => {
  let requestBody = null;
  await page.route('**/api/interest', async (route) => {
    try {
      requestBody = JSON.parse(route.request().postData() || '{}');
    } catch (_) { requestBody = { _parseError: true }; }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      // Option E: no auto-grant on email submit
      body: JSON.stringify({ success: true, declined: false, creditsAdded: 0 }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.fill('#interest-email', 'test-paywall-spec@example.com');

  const responsePromise = page.waitForResponse('**/api/interest', { timeout: 5000 });
  await page.click('#interest-btn');
  await responsePromise;

  await expect(page.locator('#interest-success')).toBeVisible({ timeout: 2000 });

  // BOTH cards hidden after submit (redeem + interest)
  await expect(page.locator('#interest-card')).toBeHidden();
  await expect(page.locator('#redeem-card')).toBeHidden();

  // CRITICAL (Option E hard gate): no top-level continue-to-Summit link.
  // Only the "redeem it here" escape hatch link (href="#") inside the
  // signal-only confirmation is allowed. Make sure no anchor pointing
  // at "/" exists in the success state.
  await expect(page.locator('#interest-success a[href="/"]')).toHaveCount(0);

  // Escape hatch link IS present (clicking it shows the redeem-code card again)
  await expect(page.locator('#back-to-redeem-link')).toBeVisible();

  // Verify the request payload
  expect(requestBody).not.toBeNull();
  expect(requestBody.email).toBe('test-paywall-spec@example.com');
  expect(requestBody.source).toBe('paywall_v1');
  expect(requestBody.declined).toBe(false);
});

test('interest-capture: "redeem it here" link in success state restores redeem-card', async ({ page }) => {
  await page.route('**/api/interest', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, declined: false, creditsAdded: 0 }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.fill('#interest-email', 'test-back-to-redeem@example.com');

  const responsePromise = page.waitForResponse('**/api/interest', { timeout: 5000 });
  await page.click('#interest-btn');
  await responsePromise;

  await expect(page.locator('#interest-success')).toBeVisible({ timeout: 2000 });

  // Click "redeem it here" escape link
  await page.click('#back-to-redeem-link');

  // Redeem-card visible, interest-success hidden
  await expect(page.locator('#redeem-card')).toBeVisible();
  await expect(page.locator('#interest-success')).toBeHidden();
});

test('interest-capture: "No thanks" link records decline + blocks continue', async ({ page }) => {
  let requestBody = null;
  await page.route('**/api/interest', async (route) => {
    try {
      requestBody = JSON.parse(route.request().postData() || '{}');
    } catch (_) { requestBody = { _parseError: true }; }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, declined: true, creditsAdded: 0 }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });

  const responsePromise = page.waitForResponse('**/api/interest', { timeout: 5000 });
  await page.click('#decline-link');
  await responsePromise;

  await expect(page.locator('#decline-state')).toBeVisible({ timeout: 2000 });
  await expect(page.locator('#interest-card')).toBeHidden();
  await expect(page.locator('#decline-state')).toContainText('Come back anytime');

  // CRITICAL: no continue-to-Summit link in the decline state (hard gate)
  await expect(page.locator('#decline-state a[href="/"]')).toHaveCount(0);

  // Verify the request payload
  expect(requestBody).not.toBeNull();
  expect(requestBody.declined).toBe(true);
  expect(requestBody.source).toBe('paywall_v1');
  // Email is not sent on decline
  expect(requestBody.email).toBeUndefined();
});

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

  // BOTH cards hidden after redeem (redeem + interest)
  await expect(page.locator('#redeem-card')).toBeHidden();
  await expect(page.locator('#interest-card')).toBeHidden();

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

  // Wait for error to render
  await expect(page.locator('#stripe-error')).toContainText('sign in again', { timeout: 5000 });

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
