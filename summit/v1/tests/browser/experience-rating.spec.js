// @covers P6
// RATE YOUR EXPERIENCE — the happy / mid / sad box on the probe result screen
// (Taylor, 2026-09-30, CS111 pilot).
//
// ONE BOX, under the report (Taylor, 2026-09-30: the survey "doesn't happen during
// scoring, but only after scoring at the score report"). The scoring-time box that
// shipped first is gone.
//
// Pins, at PHONE and SHORT viewports:
//   - while scoring, no rating box is shown;
//   - once the report renders, the box under it shows, its Send is reachable by
//     WHEEL (the scroll-reachability rule in ../CLAUDE.md), and it posts stage
//     'report';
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

    test('while scoring: no rating box is shown', async ({ page }) => {
      await stubAuth(page);
      await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'results_delayed' } }));
      await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
      await page.goto('/probe.html?sessionId=s1');

      await expect(page.locator('#resultScreen')).toBeVisible();
      await expect(page.locator('#resultState')).not.toBeEmpty();
      await expect(page.locator('.rate-box:visible'), 'the rating is asked only after the report').toHaveCount(0);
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
      await expect(page.locator('.rate-box:visible'), 'only one rating box, under the report').toHaveCount(1);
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
