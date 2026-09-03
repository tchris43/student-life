// ONBOARDING GATE CONTRACTS — the net that has to exist BEFORE these pages are restyled.
//
// WHY THIS FILE EXISTS (2026-09-01). welcome, signin and signup were the three
// onboarding pages with NO browser coverage at all, and they are the three whose
// GATES LIVE IN THEIR MARKUP: a class name is the only store of the instructor
// flag, of which step is showing, and of which card the flow is on. Per CLAUDE.md's
// boundary-in-disguise rule, a "restyle" of those pages is not safely Delegated —
// the correctness boundary hides inside the cosmetic 95%. Rename `.role-tile` while
// composing su- classes and instructor provisioning stops silently, with nothing
// red anywhere.
//
// These tests pin BEHAVIOUR, not styling. They say nothing about how a page looks
// and everything about whether its gate still works, so a restyle is free to change
// every colour and rule in these files and must not change any of this.
//
// COUNTER-EXAMPLES (what makes them real — each is the edit that turns one red):
//   * signup: rename `.role-tile`, or drop `.selected` from the click handler
//       -> "clicking a role tile moves .selected" fails.
//   * signup: remove the `acceptTerms.checked` guard on #create-btn
//       -> "Create is closed until terms are accepted" fails.
//   * signin: drop `.hidden` off #step-sent
//       -> "the magic-link step stays hidden" fails.
//   * welcome: drop `.active` off #card-role, or add a second .active
//       -> "the flow starts on the role card" fails.
//   * welcome: delete the localStorage guard in <head>
//       -> "no stored session bounces to signin" fails.
const { test, expect } = require('@playwright/test');

const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;

function mockSession() {
  return {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
      + '.eyJzdWIiOiJtb2NrLW9uYm9hcmRpbmctY29udHJhY3RzIiwiaXNzIjoic3VtbWl0LXRlc3QiLCJleHAiOjk5OTk5OTk5OTl9'
      + '.summit-onboarding-contracts-fake-signature',
    refresh_token: 'mock-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-user-onboarding', email: 'contracts@summit-test.local' },
  };
}

const seedSession = (page) => page.addInitScript(
  ({ key, session }) => { try { localStorage.setItem(key, JSON.stringify(session)); } catch (_) {} },
  { key: AUTH_KEY, session: mockSession() },
);

// Supabase is stubbed at the CDN so nothing here can reach the real project.
async function stubSupabase(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: ' + JSON.stringify(mockSession()) + ' } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signInWithPassword: async () => ({ data: {}, error: null }),'
      + ' signInWithOtp: async () => ({ data: {}, error: null }),'
      + ' signUp: async () => ({ data: { user: { id: "u" } }, error: null }),'
      + ' signOut: async () => ({}) } }) };',
  }));
}

// ─────────────────────────────────────────────────────────────────────
// signup.html — the two expensive gates on this page
// ─────────────────────────────────────────────────────────────────────

test.describe('signup: the role tiles ARE the instructor flag', () => {
  test('Create is closed until terms are accepted, and closes again if unticked', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/onboarding/signup.html');
    const create = page.locator('#create-btn');
    await expect(create).toBeDisabled();
    await page.locator('#accept-terms').check();
    await expect(create).toBeEnabled();
    // A gate that only opens is not a gate.
    await page.locator('#accept-terms').uncheck();
    await expect(create).toBeDisabled();
  });

  test('clicking a role tile moves .selected, which is the only store of the choice', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/onboarding/signup.html');
    const instructor = page.locator('.role-tile[data-role="instructor"]');
    const student = page.locator('.role-tile[data-role="student"]');
    await expect(instructor).toHaveCount(1);
    await instructor.click();
    await expect(instructor).toHaveClass(/selected/);
    await expect(student).not.toHaveClass(/selected/);
    await student.click();
    await expect(student).toHaveClass(/selected/);
    await expect(instructor).not.toHaveClass(/selected/);
  });

  test('exactly one tile is selected at a time, and the DOM says which', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/onboarding/signup.html');
    const instructor = page.locator('.role-tile[data-role="instructor"]');
    await instructor.click();
    // The choice must be readable from the DOM alone — that IS the contract a
    // restyle breaks. selectedRole (and therefore POST /api/me/role {instructor:true}
    // and the /professor.html redirect) is derived from exactly this.
    await expect(page.locator('.role-tile.selected')).toHaveCount(1);
    await expect(page.locator('.role-tile.selected')).toHaveAttribute('data-role', 'instructor');
  });
});

// ─────────────────────────────────────────────────────────────────────
// signin.html — every step state is `.hidden`
// ─────────────────────────────────────────────────────────────────────

test.describe('signin: the step states are class-driven', () => {
  test('the login step shows and the magic-link step stays hidden until asked for', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/onboarding/signin.html');
    await expect(page.locator('#step-login')).toBeVisible();
    await expect(page.locator('#step-sent')).toBeHidden();
  });

  test('a ?reason= bounce is explained rather than dropping the learner on a bare form', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/onboarding/signin.html?reason=session_lost');
    const notice = page.locator('#session-notice');
    await expect(notice).toBeVisible();
    await expect(notice).not.toBeEmpty();
  });

  test('with no reason, no notice is shown', async ({ page }) => {
    await stubSupabase(page);
    await page.goto('/onboarding/signin.html');
    await expect(page.locator('#session-notice')).toBeHidden();
  });
});

// ─────────────────────────────────────────────────────────────────────
// welcome.html — the markup IS the state machine, behind a pre-paint guard
// ─────────────────────────────────────────────────────────────────────

test.describe('welcome: the card flow and its auth guard', () => {
  test('no stored session bounces to signin before anything paints', async ({ page }) => {
    // Deliberately NO seedSession — this is the guard in <head> at welcome.html:14.
    await stubSupabase(page);
    await page.goto('/onboarding/welcome.html');
    await page.waitForURL('**/onboarding/signin.html', { timeout: 5000 });
    expect(page.url()).toContain('/onboarding/signin.html');
  });

  test('with a session, the flow starts on the role card and only one card is active', async ({ page }) => {
    await seedSession(page);
    await stubSupabase(page);
    await page.route('**/api/**', (r) => r.fulfill({ json: { ok: true, courses: [] } }));
    await page.goto('/onboarding/welcome.html');
    await expect(page.locator('#card-role')).toHaveClass(/active/);
    await expect(page.locator('.card.active')).toHaveCount(1);
  });
});
