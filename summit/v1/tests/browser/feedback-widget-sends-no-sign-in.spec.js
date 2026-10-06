// @covers A6
//
// FOUND BY REVIEW (2026-10-05): feedbackLimiter was moved to a per-USER key
// (eff1230), but the feedback widget (public/feedback-widget.js) POSTed
// /api/feedback with no Authorization header — so the server never knew who was
// signed in, every report fell back to the shared IP key, and a classroom on one
// campus IP still shared five reports. It also meant signed-in reports arrived
// without the reporter's email.
//
// THE CONTRACT (Taylor, ruling #102): when the student is signed in, the widget
// sends `Authorization: Bearer <token>`; signed out, it still sends (anonymous
// reports are wanted) with no header. It uses the page's authedFetch where one
// exists, and otherwise reads the session the same way the pages do.
//
// RED-BEFORE-GREEN (2026-10-05): against fbbab15 the signed-in send carries no
// Authorization header.
//
// Run: npx playwright test tests/browser/feedback-widget-sends-no-sign-in.spec.js

const { test, expect } = require('@playwright/test');

async function stub(page, { token }) {
  const session = token ? `{ access_token: "${token}", user: { id: "u1" } }` : 'null';
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ` getSession: async () => ({ data: { session: ${session} } }),`
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }) };',
  }));
  await page.route('**/api/me/menu', (r) => r.fulfill({ json: {} }));
  const sent = [];
  await page.route('**/api/feedback', (r) => { sent.push(r.request().headers()); return r.fulfill({ json: { ok: true } }); });
  return sent;
}

async function report(page) {
  await page.evaluate(() => window.openFeedbackBox());
  await page.locator('#sfb-box').fill('The Begin button did nothing on my phone.');
  await page.locator('#sfb-send').click();
  await expect(page.locator('#sfb-note')).toContainText('reached us');
}

test('signed in: the report carries the student\'s sign-in token', async ({ page }) => {
  const sent = await stub(page, { token: 'tok-student-a' });
  await page.goto('/faq.html');
  await report(page);
  expect(sent.length).toBe(1);
  expect(sent[0].authorization).toBe('Bearer tok-student-a');
});

test('signed out: the report still goes, with no Authorization header', async ({ page }) => {
  const sent = await stub(page, { token: null });
  await page.goto('/faq.html');
  await report(page);
  expect(sent.length).toBe(1);
  expect(sent[0].authorization).toBeUndefined();
});
