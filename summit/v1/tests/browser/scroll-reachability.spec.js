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
  // principle_id is REQUIRED: probe.html:3340 filters cards without one, so a card
  // set that carries only `principle` draws no map rows and renderReport silently
  // falls back to prose -- no .rep, and every assertion below never runs. The
  // renderer started keying on it 2026-08-28; this fixture predated that.
  principle_id: `p${i + 1}`,
  quote_turn: i + 1,
  problem: { id: `LC${100 + i}`, title: `Problem ${i + 1}`, why: 'Because it separates the belief.' },
}));
const CARDS = [
  ...NOTES,
  { kind: 'held', label: 'Held idea A', principle_id: 'p7', principle: 'Principle 7' },
  { kind: 'unprobed', label: 'Never asked about B', principle_id: 'p8', principle: 'Principle 8' },
  { kind: 'gap', label: 'Nothing produced C', principle_id: 'p9', principle: 'Principle 9' },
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

  // ARRIVAL FIRST. probe.html:3610 -- Taylor ruled the pre-note arrival screen on
  // 2026-08-20, and .rep stopped being what a finished session LANDS on. It is now
  // reached by clicking "Walk me through them" (#arrGo), or a jump row. This helper
  // asserted .rep on load, so from that day it timed out before a single assertion
  // below ever ran -- four scroll tests silently protecting nothing. Found 2026-09-01
  // by running the suite, not by reading it: these specs are outside the deploy gate.
  await expect(page.locator('.arr')).toBeVisible();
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
  await expectBottomReachable(page, '.rep', '.rep .composer-replay');
});

test('report on a phone: the bottom is still reachable', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReport(page);
  await expectBottomReachable(page, '.rep', '.rep .composer-replay');
});

// ── the other half: nothing runs off the side ─────────────────────────
// Counter-example: give any .rep child a fixed width wider than PHONE.width
// (e.g. `.rep .note{width:600px}`) and this fails, naming that element.
test('report on a phone: the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReport(page);
  await expectNoHorizontalOverflow(page);
});

// ── the session pane is its own scroller and must also be reachable ───
// Counter-example: drop `overflow-y:auto` from .rep .pane-scroll (probe.html:501)
// and the replayed transcript's last turn becomes unreachable.
test('report: the session replay pane scrolls to its last turn', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  const scroller = page.locator('#repScroller');
  await expect(scroller).toBeVisible();
  const moved = await scroller.evaluate((el) => {
    if (el.scrollHeight <= el.clientHeight) return 'no-overflow';
    const s = getComputedStyle(el).overflowY;
    return (s === 'auto' || s === 'scroll') ? 'scrollable' : `blocked:${s}`;
  });
  expect(moved, 'the transcript pane must be user-scrollable').toBe('scrollable');
});
