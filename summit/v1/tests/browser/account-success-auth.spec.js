// @covers A1 (seeded from risk_register.md — claim not yet confirmed by a human)
// Regression tests for the magic-link callback guard on account-success.html.
//
// Why this exists (2026-07-25 auth bug):
//   A magic link ALWAYS verified fine server-side, but the user landed logged in
//   as a DIFFERENT, pre-existing account — or the page showed a stale session as
//   "signed in". Two mechanisms, both fixed on account-success.html:
//     - Clobber: all pages share one localStorage key (sb-<ref>-auth-token).
//       supabase-js auto-refreshes whatever is in that key on init, overwriting
//       the freshly-minted magic-link session. Fix: purge the stored session
//       BEFORE createClient, but ONLY when a real callback is arriving.
//     - Masking: the page used to call getSession() and show whatever was in
//       localStorage. Fix: it now requires a fresh credential in the URL and
//       routes to signin with a reason otherwise — never falls back to a stale
//       session.
//
// What it covers (the invalid-session paths + the clobber purge):
//   1. error in the hash            → signin?reason=link_expired  + stale purged
//   2. error in the query string    → signin?reason=link_expired  (decision 2)
//   3. bare visit, no credential    → signin?reason=no_link  + session PRESERVED
//                                      (decision 1 — the gate must not log out a
//                                       legit user on refresh/back-nav)
//   4. token-bearing callback with a different account already stored → the old
//      account is purged from the shared key (the clobber fix)
//
// supabase-js is served from the local install (not the CDN) so the suite is
// hermetic and deterministic.

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const SUPABASE_AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;

const SUPABASE_UMD = fs.readFileSync(
  path.join(__dirname, '..', '..', 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js'),
  'utf8',
);

// Serve the supabase-js bundle from the local install instead of jsDelivr, so the
// `supabase` global always loads without external network.
async function stubSupabaseCdn(page) {
  await page.route('**/cdn.jsdelivr.net/**/supabase-js**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: SUPABASE_UMD });
  });
}

function staleSession(email) {
  return {
    access_token: 'stale-access-token',
    refresh_token: 'stale-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'stale-user-id', email },
  };
}

// Seed a stale session ONCE. We deliberately do NOT use addInitScript here — it
// re-runs on every navigation (including the redirect to signin.html), which
// would re-seed the session after the purge and mask the very behavior under
// test. Instead we land on a same-origin page and write the key directly, so
// what survives the redirect reflects account-success.html's action alone.
async function seedStale(page, email) {
  await page.goto('/onboarding/signin.html');
  await page.evaluate(
    ({ key, session }) => {
      try { localStorage.setItem(key, JSON.stringify(session)); } catch (_) {}
    },
    { key: SUPABASE_AUTH_KEY, session: staleSession(email) },
  );
}

// =====================================================
// 1. Expired/used link (error in hash) → link_expired, stale purged
// =====================================================
// Counter-example: fails if the error branch fell through to no_link, or if the
// purge were skipped on the error path (stale would survive).

test('error in the hash routes to link_expired and purges the stale session', async ({ page }) => {
  await stubSupabaseCdn(page);
  await seedStale(page, 'stale@old.local');

  await page.goto('/onboarding/account-success.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');

  await page.waitForURL(/\/onboarding\/signin\.html\?reason=link_expired/);
  const stored = await page.evaluate((k) => localStorage.getItem(k), SUPABASE_AUTH_KEY);
  expect(stored).toBeNull();
});

// =====================================================
// 2. Error in the query string → link_expired (decision 2)
// =====================================================
// Counter-example: fails if hasError only inspected location.hash.

test('error in the query string also routes to link_expired', async ({ page }) => {
  await stubSupabaseCdn(page);

  await page.goto('/onboarding/account-success.html?error=access_denied&error_code=otp_expired');

  await page.waitForURL(/\/onboarding\/signin\.html\?reason=link_expired/);
});

// =====================================================
// 3. Bare visit (no credential) → no_link, session PRESERVED (decision 1)
// =====================================================
// This is the logout-trap regression guard: an unconditional purge would wipe a
// legit user's own session on a refresh/back-nav. The gate must spare it.
// Counter-example: fails if the purge were unconditional (stored would be null).

test('bare visit routes to no_link without destroying an existing session', async ({ page }) => {
  await stubSupabaseCdn(page);
  await seedStale(page, 'keepme@user.local');

  await page.goto('/onboarding/account-success.html');

  await page.waitForURL(/\/onboarding\/signin\.html\?reason=no_link/);
  const stored = await page.evaluate((k) => localStorage.getItem(k), SUPABASE_AUTH_KEY);
  expect(stored).not.toBeNull();
  expect(stored).toContain('keepme@user.local');
});

// =====================================================
// 4. Token-bearing callback purges a DIFFERENT pre-existing account (clobber fix)
// =====================================================
// The load-bearing fix: a fresh magic-link session must not be shadowed by a
// different account already sitting in the shared storage key. removeItem runs
// synchronously before createClient, so whatever the page does next, the OLD
// account must be gone from the key.
// Counter-example: fails if the purge were removed — the old account would still
// occupy the key and supabase-js's auto-refresh could re-establish it.

test('a token-bearing callback purges a different pre-existing account', async ({ page }) => {
  await stubSupabaseCdn(page);
  // Keep supabase from making real auth network calls on the token path.
  await page.route('**/auth/v1/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await seedStale(page, 'olduser@clobber.local');

  await page.goto('/onboarding/account-success.html#access_token=fake.header.payload&refresh_token=newB&expires_at=9999999999&expires_in=3600&token_type=bearer&type=magiclink');

  await page.waitForFunction(
    (k) => {
      const v = localStorage.getItem(k);
      return v === null || !v.includes('olduser@clobber.local');
    },
    SUPABASE_AUTH_KEY,
    { timeout: 5000 },
  );
});
