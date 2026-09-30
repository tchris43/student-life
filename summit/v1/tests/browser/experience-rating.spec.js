// @covers P6
// RATE YOUR EXPERIENCE — the happy / mid / sad box on the probe result screen
// (Taylor, 2026-09-30, CS111 pilot).
//
// Pins, at PHONE and SHORT viewports:
//   - the box is on the result screen and its Send button is reachable by WHEEL
//     (the scroll-reachability rule in ../CLAUDE.md — a box nobody can scroll to is
//     not shipped);
//   - Send stays disabled until a face is picked;
//   - a send posts {rating, text} to /api/rating and swaps the box for a thank-you.
//
// COUNTER-EXAMPLES: drop the `.rate-box [hidden]` rule and the faces stay on screen
// after sending (display:flex beats the hidden attribute); wire the button to
// /api/feedback and the posted-URL assertion fails.
//
// Run: npx playwright test tests/browser/experience-rating.spec.js
const { test, expect } = require('@playwright/test');
const { SHORT, PHONE } = require('./helpers/scroll');

const RESULT = {
  status: 'ready',
  studentReport: '# What surfaced\n\nA short fallback report.',
  cards: [],
  transfer: { title: 'CS111' },
  principleGaps: [], gapClasses: [], lectureScore: 61,
};

async function openResult(page, posted) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.route('**/api/rating', async (r) => {
    posted.push({ url: r.request().url(), body: JSON.parse(r.request().postData() || '{}') });
    await r.fulfill({ json: { success: true } });
  });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#rateBox')).toBeVisible();
}

for (const [name, vp] of [['SHORT', SHORT], ['PHONE', PHONE]]) {
  test.describe(`experience rating @ ${name}`, () => {
    test.use({ viewport: vp });

    test('pick a face, send, see the thank-you', async ({ page }) => {
      const posted = [];
      await openResult(page, posted);
      const send = page.locator('#rateSend');
      await expect(send).toBeDisabled();

      // Reach the box by wheel, never scrollIntoView.
      await page.mouse.move(vp.width / 2, vp.height / 2);
      for (let i = 0; i < 20 && !(await send.isVisible() && await send.evaluate((e) => {
        const r = e.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.top >= 0;
      })); i++) {
        await page.mouse.wheel(0, 200);
      }
      const inView = await send.evaluate((e) => {
        const r = e.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.top >= 0;
      });
      expect(inView, 'Send could not be wheeled into view').toBe(true);

      await page.locator('.rate-face[data-rating="mid"]').click();
      await expect(send).toBeEnabled();
      await page.locator('#rateText').fill('too many questions');
      await send.click();

      await expect(page.locator('#rateDone')).toBeVisible();
      await expect(page.locator('.rate-faces')).toBeHidden();
      expect(posted).toHaveLength(1);
      expect(posted[0].url).toMatch(/\/api\/rating$/);
      expect(posted[0].body).toEqual({ rating: 'mid', text: 'too many questions' });
    });
  });
}
