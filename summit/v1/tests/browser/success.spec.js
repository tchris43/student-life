// Playwright smoke test for success.html polling UX (post-Stripe purchase).
//
// Why this exists:
//   After a Stripe Checkout completes, the user is redirected to success.html.
//   The webhook fires in parallel — credits land in the DB anywhere from ~1s
//   to ~10s after Checkout completes. The page polls /api/me/credits every
//   1.5s for up to 15s, showing "Activating…" until credits land OR the
//   timeout fires (then a "still processing" graceful state).
//
// What it covers:
//   1. Page loads in PENDING state by default (spinner + disabled CTA)
//   2. When /api/me/credits returns balance > 0 → transitions to READY state
//      (enabled CTA + balance shown)
//   3. When /api/me/credits returns isBypass=true → transitions to READY
//      (CTA enabled, balance shows "∞ (bypass)")
//   4. When /api/me/credits keeps returning balance=0 → transitions to
//      TIMEOUT state after 15s with CTA enabled (graceful degradation)
//   5. Page never gets stuck in PENDING — guarantees user can always proceed

const { test, expect } = require('@playwright/test');

const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const SUPABASE_AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;

function mockSession() {
  const access_token =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
    '.eyJzdWIiOiJtb2NrLXVzZXItc3VjY2Vzcy1zcGVjIiwiaXNzIjoic3VtbWl0LXRlc3QiLCJleHAiOjk5OTk5OTk5OTl9' +
    '.summit-success-spec-fake-signature';
  return {
    access_token,
    refresh_token: 'mock-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-user-id-success', email: 'test@summit-test.local' },
  };
}

function seedSession(page) {
  return page.addInitScript(
    ({ key, session }) => {
      try { localStorage.setItem(key, JSON.stringify(session)); } catch (_) {}
    },
    { key: SUPABASE_AUTH_KEY, session: mockSession() },
  );
}

// =====================================================
// Test 1: page renders pending state on load
// =====================================================

test('success page loads in pending state with disabled CTA', async ({ page }) => {
  // Stall the credits endpoint so we observe the pending state
  await page.route('**/api/me/credits', async (route) => {
    // Hold the response indefinitely
    await new Promise(() => {}); // never resolves
  });

  await seedSession(page);
  await page.goto('/onboarding/success.html');

  await expect(page.locator('#state-pending')).toBeVisible();
  await expect(page.locator('#state-ready')).toBeHidden();
  await expect(page.locator('#state-timeout')).toBeHidden();

  // CTA in pending state is the disabled span, not an anchor
  await expect(page.locator('#state-pending .cta.disabled')).toBeVisible();
});

// =====================================================
// Test 2: credits land → transitions to ready state
// =====================================================

test('success page transitions to ready when credit_balance > 0', async ({ page }) => {
  // Return balance=5 on first poll
  await page.route('**/api/me/credits', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ creditBalance: 5, isBypass: false }),
    });
  });

  await seedSession(page);
  await page.goto('/onboarding/success.html');

  // Wait for transition to ready (poll runs every 1.5s, should land on first poll)
  await expect(page.locator('#state-ready')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#state-pending')).toBeHidden();
  await expect(page.locator('#ready-balance')).toContainText('5');

  // CTA in ready state is an enabled anchor
  const cta = page.locator('#state-ready .cta');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/');
});

// =====================================================
// Test 3: bypass user → ready state with ∞ display
// =====================================================

test('success page shows infinity for bypass user', async ({ page }) => {
  await page.route('**/api/me/credits', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ creditBalance: 0, isBypass: true }),
    });
  });

  await seedSession(page);
  await page.goto('/onboarding/success.html');

  await expect(page.locator('#state-ready')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#ready-balance')).toContainText('∞');
});

// =====================================================
// Test 4: balance stays 0 → graceful timeout state
// =====================================================
// Uses Playwright's clock control to fast-forward through the 15s poll
// timeout without actually waiting 15s of real time.

test('success page transitions to timeout state if credits never land', async ({ page }) => {
  // Always return balance=0
  await page.route('**/api/me/credits', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ creditBalance: 0, isBypass: false }),
    });
  });

  await seedSession(page);

  // Use Playwright's virtual clock — runs at much higher speed than wall time
  await page.clock.install();
  await page.goto('/onboarding/success.html');

  // Advance virtual time past the 15s polling timeout (16s to be safe)
  await page.clock.fastForward(16000);

  await expect(page.locator('#state-timeout')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#state-pending')).toBeHidden();

  // CTA in timeout state is still enabled (graceful — user can proceed)
  const cta = page.locator('#state-timeout .cta');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAttribute('href', '/');
});

// =====================================================
// Test 6: SUBSCRIBER → ready state says subscription, not credits
// =====================================================
// A subscription grants ZERO credits by design (migration 099), and it is the
// only thing Summit sells. The ready state was written for credit packs: the
// subscriber branch set #ready-balance to "Full access" and left the sentence's
// tail alone, so the screen a paying student saw immediately after checkout read
// "Full access credits in your account." — wrong about what they just bought, on
// the first screen after their card was charged.
//
// COUNTER-EXAMPLE: deleting the $readyBalanceTail assignment from the subActive
// branch in success.html restores the old sentence and turns this red.

test('success page tells a SUBSCRIBER they are subscribed, never "credits"', async ({ page }) => {
  await page.route('**/api/me/credits', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        creditBalance: 0,            // LOAD-BEARING: a subscriber holds no credits
        isBypass: false,
        subscription: { status: 'active', isActive: true },
      }),
    });
  });

  await seedSession(page);
  await page.goto('/onboarding/success.html');

  await expect(page.locator('#state-ready')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('#ready-title')).toContainText('subscribed');

  // The whole sentence, not just the strong — the bug lived in the TAIL.
  const subtitle = page.locator('#state-ready .subtitle');
  await expect(subtitle).toContainText('Full access is active on your account.');
  await expect(subtitle).not.toContainText('credits');

  const cta = page.locator('#state-ready .cta');
  await expect(cta).toBeVisible();
});
