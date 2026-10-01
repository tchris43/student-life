// @covers M1
// Sales closed: no surface offers payment; an access code is the only way in.
//
// Taylor, 2026-09-30: "everywhere the paid version is advertised, it is just
// gated behind the access code and does not have the option to pay for it."
// The switch is SELLING in public/lib/pricing.js. The open-sales behavior is
// pinned in paywall.spec.js and pricing-single-source.spec.js against an
// opened copy; this file pins the default — closed.
//
// COUNTER-EXAMPLE (proven by running it): flipping `var SELLING = false;` to
// true in pricing.js turns the paywall and probe tests red (visible
// #stripe-card / visible price). The fail-closed test stays green by design —
// it blocks pricing.js, so the switch never runs; its counter-example is
// dropping the `hidden` attribute from #hero-subtitle.

const { test, expect } = require('@playwright/test');

const CURRENCY = /\$\d/;

// What a person can actually SEE. toContainText reads textContent, which
// includes hidden nodes — the price is in the DOM, just not on screen.
const shown = (page, sel) => page.locator(sel).evaluate((el) => el.innerText);

test('paywall offers only the access code — no Subscribe, no price', async ({ page }) => {
  await page.goto('/onboarding/paywall.html');

  await expect(page.locator('#redeem-card')).toBeVisible();
  await expect(page.locator('#redeem-code')).toBeVisible();
  await expect(page.locator('#stripe-card')).toBeHidden();
  await expect(page.locator('#add-payment-btn')).toBeHidden();
  await expect(page.locator('#hero-subtitle')).toBeHidden();
  await expect(page.locator('#hero-subtitle-closed')).toBeVisible();
  await expect(page.locator('#hero-subtitle-closed')).toContainText('access code');
  expect(await shown(page, 'body')).not.toMatch(CURRENCY);
});

test('paywall fails CLOSED when pricing.js does not load', async ({ page }) => {
  await page.route('**/lib/pricing.js', (route) => route.abort());
  await page.goto('/onboarding/paywall.html');

  await expect(page.locator('#redeem-card')).toBeVisible();
  await expect(page.locator('#stripe-card')).toBeHidden();
  await expect(page.locator('#hero-subtitle')).toBeHidden();
  await expect(page.locator('#hero-subtitle-closed')).toBeVisible();
});

test('probe report CTA names the access code, never a price', async ({ page }) => {
  await page.goto('/probe.html');
  // The CTA sits inside the result screen, hidden until a report renders, so
  // innerText can't tell shown from hidden here. Instead read the copy blocks
  // the sales switch left un-hidden — that is exactly what renders once the
  // report appears.
  await page.waitForFunction(() => !!window.SummitPricing);
  const text = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#emailCta [data-su-selling]'))
      .filter((el) => !el.hidden)
      .map((el) => el.textContent)
      .join(' '));
  expect(text).toContain('access code');
  expect(text).not.toMatch(CURRENCY);
  expect(text).not.toContain('Cancel anytime');
});
