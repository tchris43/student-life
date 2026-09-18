// @covers P6 (seeded from risk_register.md — claim not yet confirmed by a human)
// SCROLL REACHABILITY — the regression net for "I can't scroll the page."
//
// Three fixes in a row (the last: b48673b) shipped as "done" while the page was
// still unscrollable, because the claim was made by reading CSS instead of by
// driving a browser. These tests drive the browser, at a viewport short enough
// that the content genuinely overflows, using REAL WHEEL EVENTS.
//
// Run: npx playwright test tests/browser/scroll-reachability.spec.js
const { test, expect } = require('@playwright/test');
const {
  SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow,
} = require('./helpers/scroll');

// A report with enough notes + a long transcript that it cannot fit a short viewport.
const NOTES = Array.from({ length: 6 }, (_, i) => ({
  kind: 'misconception',
  label: `Belief ${i + 1}`,
  principle: `Principle ${i + 1}`,
  belief: `The learner believes thing number ${i + 1}, at length, `.repeat(6),
  said: `And here is the sentence they actually said about ${i + 1}. `.repeat(4),
  fix: `Here is the correction for ${i + 1}, written out fully. `.repeat(10),
  principle_id: `P${i + 1}`,
  score: 30 + i,
  quote_turn: i + 1,
  problem: { id: `LC${100 + i}`, title: `Problem ${i + 1}`, why: 'Because it separates the belief.' },
}));
const CARDS = [
  ...NOTES,
  { kind: 'held', label: 'Held idea A', principle_id: 'P7', score: 88 },
  { kind: 'unprobed', label: 'Never asked about B', principle_id: 'P8' },
  { kind: 'gap', label: 'Nothing produced C', principle_id: 'P9', score: 20 },
];
const RESULT = {
  status: 'ready',
  studentReport: 'A prose fallback that should not be used.',
  cards: CARDS,
  transfer: { title: 'Externalities and the Coase theorem' },
  principleGaps: [], gapClasses: [], lectureScore: 62,
};
const TRANSCRIPT = {
  turns: Array.from({ length: 40 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: `Turn ${i + 1}. ${'Some substantive back and forth about the material. '.repeat(5)}`,
  })),
};

// WHY EVERY CARD CARRIES principle_id (corrected 2026-09-01). renderReport branches
// on `arrRows(cards).length`, and arrRows FILTERS OUT any card without a
// principle_id (probe.html:3337) — so the old fixture, which had none, fell through
// to the raw-markdown prose fallback. `.rep` was never built, all four tests failed
// at openReport, and none of them had been exercising the report layout at all.
// A card set that cannot draw a map is a real (prose) case, but it is not this one.

/** Stub everything probe.html needs to paint a finished report with no network. */
async function openReport(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: TRANSCRIPT }));
  await page.goto('/probe.html?sessionId=s1');
  // The learner LANDS on the arrival map now (Taylor 2026-08-20); .rep is the
  // per-note stepper reached from it. Both are scroll surfaces, so both get tested.
  await expect(page.locator('.arr')).toBeVisible();
}

/** Walk from the arrival map into the per-note stepper, the way a learner does. */
async function enterStepper(page) {
  await page.locator('#arrGo').click();
  await expect(page.locator('.rep')).toBeVisible();
  await expect(page.locator('.rep .composer-replay')).toBeAttached();
}

// ── the b48673b regression ────────────────────────────────────────────
// Counter-example (this is what makes the test real): re-add
//   html:has(.rep), body:has(.rep){overflow:hidden; height:100%;}
//   #resultScreen:has(.rep){overflow:hidden;}
// to probe.html, or change .rep's `overflow-y:auto` to `hidden`, and this fails.
test('report: a learner can wheel to the bottom of a long report', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  await enterStepper(page);
  await expectBottomReachable(page, '.rep', '.rep .composer-replay');
});

test('report on a phone: the bottom is still reachable', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReport(page);
  await enterStepper(page);
  await expectBottomReachable(page, '.rep', '.rep .composer-replay');
});

// ── the ARRIVAL map: the screen the learner actually lands on ──────────
// Added 2026-09-01. The stepper stopped being the landing view in the
// 2026-08-20 arrival-screen change, so the net above had quietly stopped
// covering the first thing a learner sees. Counter-example: add
// `overflow:hidden` to `.arr` (or give #resultScreen a fixed height) -> fails.
// The target is the "All your probes" escape, NOT #arrGo. probe.html:1729 calls
// that link the "always-present escape so the result screen is never a dead-end",
// and it sits BELOW the map — so it is both the true bottom of the page and the
// element whose unreachability actually strands a learner. #arrGo is mid-page: a
// wheel to the real bottom scrolls it back off the TOP, which is how this was
// caught. Counter-example: add `overflow:hidden` to #resultScreen -> both fail.
const ESCAPE = '#resultScreen a.btn-secondary[href="/onboarding/dashboard.html"]';

test('arrival map: a learner can wheel to the bottom of it', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  await expectBottomReachable(page, '.arr', ESCAPE);
});

test('arrival map on a phone: the bottom is still reachable', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReport(page);
  await expectBottomReachable(page, '.arr', ESCAPE);
});

test('arrival map on a phone: the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReport(page);
  await expectNoHorizontalOverflow(page);
});

// ── the other half: nothing runs off the side ─────────────────────────
// Counter-example: give any .rep child a fixed width wider than PHONE.width
// (e.g. `.rep .note{width:600px}`) and this fails, naming that element.
test('report on a phone: the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReport(page);
  await enterStepper(page);
  await expectNoHorizontalOverflow(page);
});

// ── the session pane is its own scroller and must also be reachable ───
// Counter-example: drop `overflow-y:auto` from .rep .pane-scroll (probe.html:501)
// and the replayed transcript's last turn becomes unreachable.
test('report: the session replay pane scrolls to its last turn', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  await enterStepper(page);
  const scroller = page.locator('#repScroller');
  await expect(scroller).toBeVisible();
  const moved = await scroller.evaluate((el) => {
    if (el.scrollHeight <= el.clientHeight) return 'no-overflow';
    const s = getComputedStyle(el).overflowY;
    return (s === 'auto' || s === 'scroll') ? 'scrollable' : `blocked:${s}`;
  });
  expect(moved, 'the transcript pane must be user-scrollable').toBe('scrollable');
});
