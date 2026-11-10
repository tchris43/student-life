// @covers P6 (seeded from risk_register.md — claim not yet confirmed by a human)
// THE FALLBACK REPORT MUST FIT ON THE SCREEN.
//
// Walk 2026-08-26, blocker 5 (re-observed on the 2026-08-27 walk):
//   "Report text is clipped off the right edge"
//   "I wish this would have rendered as code or a better layout"
//
// WHICH VIEW. Not the card report (.rep / .arr) — the FALLBACK. renderReport
// (probe.html:3435) takes the else-branch whenever the Scorer returns no
// misconception card, and drops the Scorer's raw markdown into #report. On CS452
// material with zero catalog coverage that is the NORMAL path, not an edge case.
//
// WHY IT CLIPPED. probe.html sets `body{overflow:hidden}`, so a child that
// overflows to the right is not merely off-screen — it is UNREACHABLE. Markdown
// from the Scorer contains fenced code (the closing-problem answer) and tables,
// and theme.css only styles <pre> under `.message.*`, never under `.report`. An
// unstyled <pre> is `white-space:pre`: it does not wrap, it takes the width of its
// longest line, and `overflow-wrap:break-word` on the parent cannot touch it.
//
// WHEEL, NEVER scrollIntoView — see helpers/scroll.js. And a SHORT viewport: a
// full-height window hides overflow by construction.
//
// Run: npx playwright test tests/browser/report-fallback-layout.spec.js
const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll');

// The Scorer's own prose, in the shape it actually arrives in. The long code line
// and the wide table are the two overflow producers; the long URL is the third
// (an unbreakable inline token). Nothing here is invented — a closing-problem
// answer is exactly this shape.
const FALLBACK_MD = [
  '# What surfaced',
  '',
  'You held the bounded-buffer invariant but the lock discipline came apart under',
  'the interleaving. Below is the correct version of the sender.',
  '',
  '```c',
  'void send(struct bounded_buffer *bb, void *message) {',
  '    acquire(&bb->lock); while (bb->count == BUFFER_SIZE) { release(&bb->lock); yield(); acquire(&bb->lock); }  /* the release-yield-reacquire is the whole point: a sender that spins while HOLDING the lock deadlocks every receiver */',
  '    bb->buf[bb->in % BUFFER_SIZE] = message; bb->in = bb->in + 1; bb->count = bb->count + 1;',
  '    release(&bb->lock);',
  '}',
  '```',
  '',
  '| Principle | What you produced | What was missing |',
  '| --- | --- | --- |',
  '| P7 Deadlock from holding a lock while spinning | You named the spin | You did not name that the sender holds the lock while spinning, so no receiver can ever drain the buffer |',
  '| P12 Hardware atomicity / XCHG | You named XCHG | You did not produce what XCHG guarantees that a load-then-store pair does not |',
  // An unbreakable cell. The Scorer quotes code inline in these tables, and a
  // backticked expression is one token no wrapping rule can split — the case a
  // wrapping-only fix does not survive.
  '| P9 Global lock ordering | `acquire(&bb->lock);release(&other->lock);acquire(&other->lock);release(&bb->lock);` | You did not order the two locks globally |',
  '',
  'Reference: https://example.edu/courses/cs452/lectures/concurrency/bounded-buffer-and-lock-ordering-notes-part-two.pdf',
].join('\n');

const RESULT = {
  status: 'ready',
  studentReport: FALLBACK_MD,
  // EMPTY ON PURPOSE. `notes.length` is 0, so renderReport takes the prose branch.
  cards: [],
  transfer: { title: 'CS452 concurrency' },
  principleGaps: [], gapClasses: [], lectureScore: 61,
};

async function openFallbackReport(page) {
  // Projects are locked by default (2026-11-09), which hides #emailCta. This spec
  // measures the TALLER, unlocked page -- the worst case for reaching the bottom.
  await page.route('**/api/me/menu', (r) => r.fulfill({
    json: { isPaying: false, projectsEnabled: true, menu: [], settings: [] },
  }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.goto('/probe.html?sessionId=s1');
  // The prose branch, not the card branch: no .rep and no .arr on the screen.
  await expect(page.locator('#report pre')).toBeVisible();
  await expect(page.locator('#report .rep, #report .arr')).toHaveCount(0);
}

for (const [name, vp] of [['SHORT', SHORT], ['PHONE', PHONE]]) {
  test.describe(`fallback report @ ${name}`, () => {
    test.use({ viewport: vp });

    // ⚠ NOT `expectNoHorizontalOverflow` HERE. probe.html sets
    // `body{height:100vh; overflow:hidden}`, so document.scrollingElement can never
    // report sideways scroll on this page no matter how broken the layout is —
    // that helper is decoration here and cannot go red on any build. It stayed in
    // the first draft of this file until the intent-check named it. The honest
    // check is the next test, which measures the element that actually scrolls.

    // THE READING MEASURE MUST BE ALIVE. It was not: the CSS rule carrying it was
    // swallowed by a comment with no opening `/*` (probe.html, repaired 2026-08-28),
    // so a fallback report ran the full width of the window — 1518px of prose at a
    // 1600px viewport, measured. A dead rule is silent, which is exactly why it
    // needs an assertion rather than a comment.
    test('the prose is held to a reading measure', async ({ page }) => {
      await openFallbackReport(page);
      const mw = await page.locator('#report').evaluate((e) => getComputedStyle(e).maxWidth);
      expect(mw, 'the 70ch measure on the fallback prose is not applying — a CSS rule '
        + 'above it is probably swallowed by an unterminated comment').not.toBe('none');
    });

    // THE REAL INVARIANT, and it is not the one this file was first written to.
    //
    // The first draft of this spec assumed `body{overflow:hidden}` made an
    // over-wide code block unreachable. Measured, that is FALSE: `.screen` carries
    // `overflow-y:auto`, which computes overflow-x to `auto` too, so #resultScreen
    // itself slid sideways — scrollLeft reached 1394 of 1784 at PHONE. The content
    // was reachable; what was broken is that reaching it drags the ENTIRE REPORT
    // off the screen, headings and all. That is what "clipped off the right edge"
    // looks like from the chair: at rest the line is gone, and getting it back
    // takes the rest of the page away.
    //
    // So the thing to pin is that a wide child never makes the SCREEN scroll
    // sideways. Fixed: 390 of 390. Broken: 390 of 1784.
    test('a wide code block never drags the whole screen sideways', async ({ page }) => {
      await openFallbackReport(page);
      const m = await page.evaluate(() => {
        const rs = document.getElementById('resultScreen');
        const rp = document.getElementById('report');
        return { screenSW: rs.scrollWidth, screenCW: rs.clientWidth,
                 reportSW: rp.scrollWidth, reportCW: rp.clientWidth };
      });
      expect(m.screenSW, `#resultScreen scrolls sideways (${m.screenSW} of ${m.screenCW}) — `
        + `something in the report is wider than the screen and is not scrolling itself. `
        + `#report is ${m.reportSW} of ${m.reportCW}.`).toBeLessThanOrEqual(m.screenCW + 1);
      expect(m.reportSW, `#report itself overflows (${m.reportSW} of ${m.reportCW}).`)
        .toBeLessThanOrEqual(m.reportCW + 1);
    });

    // The other half: content wider than the measure has to go SOMEWHERE. Pinning
    // only "nothing overflows" would be satisfied by an overflow-x:hidden clipper,
    // which is the original defect wearing a green test. So every wide block must
    // be its own scroller, and it must actually scroll when wheeled.
    test('an over-wide block scrolls itself instead of being cut off', async ({ page }) => {
      await openFallbackReport(page);
      const pre = page.locator('#report pre').first();
      const wide = await pre.evaluate((e) => ({
        sw: e.scrollWidth, cw: e.clientWidth, ox: getComputedStyle(e).overflowX,
      }));
      expect(wide.sw, 'fixture is not wide enough to test anything').toBeGreaterThan(wide.cw + 1);
      expect(wide.ox, 'the code block is wider than its box but does not scroll — it is cut off')
        .toMatch(/auto|scroll/);
      // Wheel it for real. A computed `overflow-x:auto` on a box some ancestor has
      // already clipped would still read as "auto" while moving nothing.
      const box = await pre.boundingBox();
      const vp = page.viewportSize();
      await page.mouse.move(Math.min(box.x + box.width / 2, vp.width - 1),
                            Math.min(box.y + 10, vp.height - 1));
      for (let i = 0; i < 40; i++) await page.mouse.wheel(600, 0);
      await page.waitForTimeout(150);
      const after = await pre.evaluate((e) => ({ left: e.scrollLeft, max: e.scrollWidth - e.clientWidth }));
      expect(after.left, 'the code block did not move under a horizontal wheel').toBeGreaterThan(0);
      // And the end of the line is genuinely on screen once scrolled there.
      const codeRight = await page.locator('#report code').first()
        .evaluate((e) => Math.round(e.getBoundingClientRect().right));
      expect(codeRight, 'scrolled to the end and the line still runs past the window')
        .toBeLessThanOrEqual(vp.width + 1);
    });

    test('the learner can wheel to the bottom of the prose', async ({ page }) => {
      await openFallbackReport(page);
      await expectBottomReachable(page, '#resultScreen', '#emailCta');
    });
  });
}

// THE OTHER HALF OF THAT RULE, and the reason it is written with two :not()s.
// Its comment records a same-day regression from 2026-08-21: a first version
// scoped as `#resultScreen:not(:has(.rep)) .report` capped the ARRIVAL screen too,
// squeezing the score, the read and the whole principle map into 70ch with half
// the window empty beside it. Reviving the rule revives that risk, so the
// exclusion is pinned here rather than trusted.
test('the card report is NOT squeezed into the prose measure', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({
    json: {
      ...RESULT,
      cards: [{
        kind: 'misconception', principle_id: 'P7', label: 'Deadlock from spinning under a lock',
        principle: 'Lock discipline', belief: 'You said the sender can spin in place.',
        explanation: 'The sender holds the lock while spinning, so no receiver can drain.',
        quote: 'it just waits until there is room', quote_turn: 1, score: 41,
        match_status: 'matched',
      }],
    },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#report .arr, #report .rep')).toHaveCount(1, { timeout: 10_000 });
  const w = await page.locator('#report').evaluate((e) => ({
    maxWidth: getComputedStyle(e).maxWidth, width: Math.round(e.getBoundingClientRect().width),
  }));
  expect(w.maxWidth, 'the card report is being capped at the prose measure — the '
    + ':not(:has(.arr)) / :not(:has(.rep)) guard is not holding').toBe('none');
  expect(w.width, 'the card report is rendering in a narrow column on a 1600px window')
    .toBeGreaterThan(900);
});
