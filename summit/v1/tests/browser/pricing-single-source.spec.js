// The other half of the price single-source contract.
//
// tests/unit/pricing-single-source.test.js pins that no billing page SPELLS OUT
// a price. On its own that is a dangerous test: the cheapest way to pass it is
// to render no price at all. This spec pins the other side — the price is
// actually on the screen, in the two places a student reads before deciding to
// pay.
//
// Together they say: exactly one source, and it reaches the page.

const { test, expect } = require('@playwright/test');
const { openSales } = require('./helpers/sales');

// The price only renders while sales are open (pricing.js SELLING, closed
// 2026-09-30), so this plumbing check runs against an opened copy.
test.beforeEach(async ({ page }) => { await openSales(page); });

// Currency-shaped, not the literal figure. Pinning "$7.99" here would make a
// legitimate price change fail a test that is about plumbing, and the first
// instinct on a red test is to edit the test.
const CURRENCY = /\$\d/;

test('paywall renders a real price in the hero and on the Subscribe button', async ({ page }) => {
  await page.goto('/onboarding/paywall.html');

  // COUNTER-EXAMPLE (proven by running it): deleting the
  // <script src="/lib/pricing.js"> tag from paywall.html leaves both of these
  // empty and turns both tests in this file red.
  //
  // Note what does NOT turn it red: removing the explicit
  // window.SummitPricing.apply() call, because the module also auto-applies on
  // DOMContentLoaded. That call is there to beat FIRST PAINT, not to make the
  // price appear at all — so this spec cannot catch its removal, and a
  // one-frame empty headline would ship silently. Catching that needs a paint
  // -timing assertion, which Playwright does not give cheaply.
  await expect(page.locator('#hero-subtitle')).toContainText(CURRENCY);
  await expect(page.locator('#add-payment-btn')).toContainText(CURRENCY);

  // The button must still say what pressing it does. A price alone is not a verb.
  await expect(page.locator('#add-payment-btn')).toContainText('Subscribe');
});

test('paywall keeps the price on the button through an error reset', async ({ page }) => {
  // The three failure paths in the click handler all restore the button label.
  // They used to restore it from three separate literals; they now share one
  // constant, so a mistake there blanks the button a student just pressed.
  await page.route('**/api/stripe/create-checkout', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'payment_not_configured' }),
    });
  });

  await page.goto('/onboarding/paywall.html');
  await page.waitForFunction(() => typeof window.authedFetch === 'function', { timeout: 5000 });
  await page.click('#add-payment-btn');

  await expect(page.locator('#stripe-error')).toContainText('Payment system', { timeout: 5000 });
  await expect(page.locator('#add-payment-btn')).toBeEnabled();
  await expect(page.locator('#add-payment-btn')).toContainText('Subscribe');
  await expect(page.locator('#add-payment-btn')).toContainText(CURRENCY);
});
