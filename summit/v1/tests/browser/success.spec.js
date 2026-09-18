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
//      (CTA enabled, balance shows "Unlimited access")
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
// Test 3: bypass user → ready state, in learner-facing words
// =====================================================
// Reading the <strong> alone is what let the sentence bug below survive: it
// never sees the sentence the <strong> sits inside. Kept anyway, because it is
// the only test pinning WHICH word this branch puts in the balance slot.
//
// Taylor ruled 2026-09-18 that "bypass" — the internal name of the grant —
// never reaches learner-facing copy. This branch is read by comped professors
// and pilot participants, so the assertion is both halves: the right words are
// there, and the plumbing word is not.
//
// COUNTER-EXAMPLE: restoring `$readyBalance.textContent = '∞ (bypass)'` in the
// isBypass branch turns this red on both assertions.

test('success page shows unlimited access, not plumbing, for a bypass user', async ({ page }) => {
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
  await expect(page.locator('#ready-balance')).toHaveText('Unlimited access');
  await expect(page.locator('#state-ready .subtitle')).not.toContainText('bypass');
});

// =====================================================
// Test 3b: BYPASS → the whole sentence, not just the number
// =====================================================
// Same defect class as test 6, one branch over. The ready state's sentence is
// built from two nodes — #ready-balance and #ready-balance-tail — and the tail
// carries the credit-pack wording as its markup default. The subscriber branch
// rewrites BOTH; the bypass branch rewrote only the first, so an account on
// grant_bypass read "∞ (bypass) credits in your account." — a bypass grant is
// not credits, and the account holds zero of them. The wording is now
// "Unlimited access is active on your account." per Taylor's 2026-09-18 ruling
// that the internal word "bypass" stays out of learner-facing copy.
//
// This is the assertion test 3 was missing: it reads the SENTENCE. A bypass
// account is Taylor's, Scott's, a Reynolds-forwarded prof's or a pilot
// participant's, so this is the wording those accounts see.
//
// COUNTER-EXAMPLE: deleting the $readyBalanceTail assignment from the isBypass
// branch in success.html restores "∞ (bypass) credits in your account." and
// turns this red.

test('success page never tells a BYPASS account it has "credits", or says "bypass"', async ({ page }) => {
  await page.route('**/api/me/credits', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        creditBalance: 0,      // LOAD-BEARING: a bypass grant adds no credits
        isBypass: true,
        subscription: null,    // and carries no subscription either
      }),
    });
  });

  await seedSession(page);
  await page.goto('/onboarding/success.html');

  await expect(page.locator('#state-ready')).toBeVisible({ timeout: 5000 });

  // The whole sentence, not just the strong — the bug lives in the TAIL.
  const subtitle = page.locator('#state-ready .subtitle');
  await expect(subtitle).not.toContainText('credits');
  await expect(subtitle).not.toContainText('bypass');
  // Pinned to the WHOLE bypass sentence. The tail alone no longer distinguishes
  // the branches — since the rewording, bypass and subscriber share the tail
  // " is active on your account." and differ only in the balance slot
  // ("Unlimited access" vs "Full access"). Asserting the tail by itself would
  // stay green if this branch fell through to the subscriber wording, which is
  // exactly the looseness the 3b/test-6 defect class is about.
  await expect(subtitle).toHaveText('Unlimited access is active on your account.');

  const cta = page.locator('#state-ready .cta');
  await expect(cta).toBeVisible();
});

// =====================================================
// Test 3c: BYPASS OUTRANKS A CREDIT BALANCE
// =====================================================
// The fix replaced the ternary `isBypass ? '∞ (bypass)' : creditBalance` with
// an `else if (isBypass)` placed BEFORE the credit branch. That reordering is
// what preserves the old precedence, and success.html carries an AUDIT comment
// asserting it — but every other bypass case in this file uses creditBalance 0,
// so nothing actually held the ordering down.
//
// Why it matters: an account that bought credits and was LATER comped would,
// if the branches were reordered, be told "3 credits in your account." while
// actually holding unlimited access — understating what it can do.
//
// COUNTER-EXAMPLE: moving the `else if (credits.isBypass)` branch BELOW the
// credit branch in success.html turns this red while leaving tests 3 and 3b
// green.

test('success page lets BYPASS win over a non-zero credit balance', async ({ page }) => {
  await page.route('**/api/me/credits', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        creditBalance: 3,     // LOAD-BEARING: non-zero, and must NOT be shown
        isBypass: true,
        subscription: null,
      }),
    });
  });

  await seedSession(page);
  await page.goto('/onboarding/success.html');

  await expect(page.locator('#state-ready')).toBeVisible({ timeout: 5000 });

  const subtitle = page.locator('#state-ready .subtitle');
  await expect(subtitle).toContainText('Unlimited access');
  await expect(subtitle).not.toContainText('credits');
  await expect(subtitle).not.toContainText('3');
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
