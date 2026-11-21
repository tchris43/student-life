// @covers L45
//
// EVERY STUDENT PROBE REPORT CARRIES THE "CAN CONTAIN MISTAKES" NOTICE.
//
// Batch 2026-11-20 A1 (Taylor approved 16:20). An audit of the 18 CS 111 pilot reports
// found six that misstated what the student answered (dbarnum, cyrenad, joface02,
// glance3, wandyw, samvel). Until the verifier (Part B) exists, the report says out loud
// that it is machine-written. The line lives in the PAGE, never the prompt or the stored
// report, so it cannot vary or go missing on a bad generation.
//
// Both render paths a student can land on are pinned: the arrival map (any cards) and
// the prose fallback (no cards). Taylor 2026-11-20 17:04: the same notice ALSO sits at the
// top, under the results headline, "to make sure they don't miss it" — so both copies are
// pinned, and the top one must sit above the report.
//
// Counter-example: delete #reportNotice or #reportNoticeTop from probe.html, or stop
// renderReport from un-hiding either, and both tests go red.
//
// Run: npx playwright test tests/browser/report-mistakes-notice.spec.js
const { test, expect } = require('@playwright/test');

const NOTICE = 'This report is generated automatically and can contain mistakes. If something here '
  + "doesn't match what you remember answering, check it against your course materials or ask your instructor.";

const CARDS = [
  { kind: 'gap', principle_id: 'P1', label: 'Base case', principle: 'Recursion', score: 40, match_status: 'absence' },
];

async function openWith(page, cards) {
  await page.route('**/api/me/menu', (r) => r.fulfill({
    json: { isPaying: false, projectsEnabled: false, menu: [], settings: [] },
  }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({
    json: {
      status: 'ready',
      studentReport: '**P1 — Base case**\nNothing produced.',
      transfer: { title: 'CS111' },
      principleGaps: [], gapClasses: [], lectureScore: null,
      cards,
    },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.goto('/probe.html?sessionId=s1');
}


async function expectBothNotices(page) {
  const bottom = page.locator('#reportNotice');
  await expect(bottom, 'no "can contain mistakes" notice under the report').toBeVisible();
  await expect(bottom).toHaveText(NOTICE);
  const top = page.locator('#reportNoticeTop');
  await expect(top, 'no "can contain mistakes" notice at the top of the page').toBeVisible();
  await expect(top).toHaveText(NOTICE);
  const topBox = await top.boundingBox();
  const reportBox = await page.locator('#report').boundingBox();
  expect(topBox.y, 'the top notice must sit above the report, not inside or below it').toBeLessThan(reportBox.y);
}

test('given a report with cards, when it renders, then the mistakes notice shows at the top and under it', async ({ page }) => {
  await openWith(page, CARDS);
  await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
  await expectBothNotices(page);
});

test('given a report with no cards, when the prose renders, then the mistakes notice shows at the top and under it', async ({ page }) => {
  await openWith(page, []);
  await expect(page.locator('#report')).toContainText('Nothing produced', { timeout: 10_000 });
  await expectBothNotices(page);
});
