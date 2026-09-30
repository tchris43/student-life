// @covers P6
// RATE YOUR EXPERIENCE — the happy / mid / sad box on the probe result screen
// (Taylor, 2026-09-30, CS111 pilot).
//
// TWO BOXES (second added 2026-09-30, Taylor: "that same feedback input after they
// see the score report"): #rateBox while the report is being scored, and
// #rateBoxReport under the report once it has rendered.
//
// Pins, at PHONE and SHORT viewports:
//   - while scoring, the scoring box shows and posts stage 'scoring';
//   - once the report renders, the box under it shows, its Send is reachable by
//     WHEEL (the scroll-reachability rule in ../CLAUDE.md), and it posts stage
//     'report'; an untouched scoring box is gone by then, so the page never asks
//     twice at once;
//   - Send stays disabled until a face is picked, and a send swaps in a thank-you.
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

function stubAuth(page) {
  return page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
}

async function capturePosts(page, posted) {
  await page.route('**/api/rating', async (r) => {
    posted.push({ url: r.request().url(), body: JSON.parse(r.request().postData() || '{}') });
    await r.fulfill({ json: { success: true } });
  });
}

const inViewport = (loc) => loc.evaluate((e) => {
  const r = e.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.top >= 0;
});

// Reach an element by wheel, never scrollIntoView.
async function wheelTo(page, vp, loc) {
  await page.mouse.move(vp.width / 2, vp.height / 2);
  for (let i = 0; i < 25 && !(await loc.isVisible() && await inViewport(loc)); i++) {
    await page.mouse.wheel(0, 200);
  }
  expect(await inViewport(loc), 'could not be wheeled into view').toBe(true);
}

for (const [name, vp] of [['SHORT', SHORT], ['PHONE', PHONE]]) {
  test.describe(`experience rating @ ${name}`, () => {
    test.use({ viewport: vp });

    test('while scoring: the scoring box sends stage "scoring"', async ({ page }) => {
      const posted = [];
      await stubAuth(page);
      await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'results_delayed' } }));
      await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
      await capturePosts(page, posted);
      await page.goto('/probe.html?sessionId=s1');

      const box = page.locator('#rateBox');
      await expect(box).toBeVisible();
      await expect(page.locator('#rateBoxReport')).toBeHidden();
      const send = box.locator('.rate-send');
      await expect(send).toBeDisabled();
      await box.locator('.rate-face[data-rating="sad"]').click();
      await send.click();
      await expect(box.locator('.rate-done')).toBeVisible();
      expect(posted[0].body).toEqual({ rating: 'sad', text: '', stage: 'scoring' });
    });

    test('after the report: the box under it sends stage "report"', async ({ page }) => {
      const posted = [];
      await stubAuth(page);
      await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
      await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
      await capturePosts(page, posted);
      await page.goto('/probe.html?sessionId=s1');

      const box = page.locator('#rateBoxReport');
      await expect(box).toBeVisible();
      await expect(page.locator('#rateBox'), 'the untouched scoring box should be gone once the report is up').toBeHidden();
      const send = box.locator('.rate-send');
      await expect(send).toBeDisabled();
      await wheelTo(page, vp, send);
      await box.locator('.rate-face[data-rating="mid"]').click();
      await expect(send).toBeEnabled();
      await box.locator('.rate-text').fill('too many questions');
      await send.click();

      await expect(box.locator('.rate-done')).toBeVisible();
      await expect(box.locator('.rate-faces')).toBeHidden();
      expect(posted).toHaveLength(1);
      expect(posted[0].url).toMatch(/\/api\/rating$/);
      expect(posted[0].body).toEqual({ rating: 'mid', text: 'too many questions', stage: 'report' });
    });
  });
}
