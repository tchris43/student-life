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
// Test 1a: default view (no ?stripe=1) — interest-capture form is shown
// =====================================================

test('paywall default view shows interest-capture form (not Stripe Buy)', async ({ page }) => {
  await page.goto('/onboarding/paywall.html');

  // Hero copy reflects beta posture, not "out of credits"
  await expect(page.locator('#hero-title')).toContainText('private beta');

  // Interest-capture card is visible; Stripe card is hidden
  await expect(page.locator('#interest-card')).toBeVisible();
  await expect(page.locator('#stripe-card')).toBeHidden();
  await expect(page.locator('#interest-email')).toBeVisible();
  await expect(page.locator('#interest-btn')).toContainText('Notify me');

  // Legal links present (regression — paywall.html is the main page that
  // links to /legal/*; broken links would 404 on Reynolds' demo).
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
  await expect(page.locator('#hero-title')).toContainText('used all your credits');
  await expect(page.locator('#hero-subtitle')).toContainText('$1.60');

  // Stripe card is visible; interest card is hidden
  await expect(page.locator('#stripe-card')).toBeVisible();
  await expect(page.locator('#interest-card')).toBeHidden();
  await expect(page.locator('#add-payment-btn')).toContainText('Buy 5 credits');
  await expect(page.locator('#add-payment-btn')).toContainText('$1.60');
});

// =====================================================
// Test 2: interest-capture submission with valid email → confirmation
// =====================================================

test('interest-capture form submits email and shows confirmation', async ({ page }) => {
  let requestBody = null;
  await page.route('**/api/interest', async (route) => {
    try {
      requestBody = JSON.parse(route.request().postData() || '{}');
    } catch (_) { requestBody = { _parseError: true }; }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.fill('#interest-email', 'test-paywall-spec@example.com');

  // Capture console + page errors for debugging
  const consoleLogs = [];
  page.on('console', (msg) => consoleLogs.push(`[${msg.type()}] ${msg.text()}`));
  page.on('pageerror', (err) => consoleLogs.push(`[pageerror] ${err.message}`));

  // Set up response wait BEFORE click — same timing rule as Stripe test.
  const responsePromise = page.waitForResponse('**/api/interest', { timeout: 5000 });
  await page.click('#interest-btn');
  await responsePromise;

  // After the response fires, the success-handler synchronously toggles classes.
  // Use a small grace period for the DOM update.
  try {
    await expect(page.locator('#interest-success')).toBeVisible({ timeout: 2000 });
  } catch (err) {
    // Dump page state to diagnose why success div isn't visible
    const debug = await page.evaluate(() => {
      const success = document.getElementById('interest-success');
      const card = document.getElementById('interest-card');
      const errEl = document.getElementById('interest-error');
      const btn = document.getElementById('interest-btn');
      return {
        successClasses: success?.className,
        successVisible: success && window.getComputedStyle(success).display !== 'none',
        cardClasses: card?.className,
        errorText: errEl?.textContent,
        btnText: btn?.textContent,
        btnDisabled: btn?.disabled,
      };
    });
    console.log('=== INTEREST TEST FAILURE DEBUG ===');
    console.log('Page state:', JSON.stringify(debug, null, 2));
    console.log('Console logs:', consoleLogs);
    console.log('=== /DEBUG ===');
    throw err;
  }
  await expect(page.locator('#interest-card')).toBeHidden();

  expect(requestBody).not.toBeNull();
  expect(requestBody.email).toBe('test-paywall-spec@example.com');
  expect(requestBody.source).toBe('paywall_v1');
});

// =====================================================
// Test 2b/c: redeem-code form — happy paths (bypass + credits) + error path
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
  await page.fill('#redeem-code', 'reynolds-demo');

  const responsePromise = page.waitForResponse('**/api/redeem-code', { timeout: 5000 });
  await page.click('#redeem-btn');
  await responsePromise;

  await expect(page.locator('#redeem-success')).toBeVisible({ timeout: 2000 });
  await expect(page.locator('#redeem-success-msg')).toContainText('Bypass activated');
  await expect(page.locator('#redeem-card')).toBeHidden();
  await expect(page.locator('#interest-card')).toBeHidden();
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
});

test('redeem-code form: invalid code → shows error message, card stays visible', async ({ page }) => {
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

  await expect(page.locator('#redeem-error')).toContainText('not found or already redeemed', { timeout: 2000 });
  await expect(page.locator('#redeem-card')).toBeVisible(); // card stays for retry
  await expect(page.locator('#redeem-btn')).toBeEnabled();
});

// =====================================================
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
  await requestPromise;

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
