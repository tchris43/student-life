// SCROLL REACHABILITY — the text review stop (migration 090).
//
// The review screen shows a professor a whole OCR'd chapter and asks him to
// accept it. The Accept button sits BELOW that text. If the page cannot be
// scrolled, the one action the screen exists for is unreachable — and the
// feature's only visible symptom would be "I can't finish creating the probe".
//
// This is written because probe-text-review.html carries exactly the CSS that
// has caused every scroll bug on this project: `height: 100%` on html/body,
// `max-height: 52vh` + `overflow-y: auto` on the text pane. Reading that CSS
// cannot settle whether a human can reach the bottom — only a browser can.
//
// WHEEL, NEVER scrollIntoView. `overflow:hidden` blocks the wheel but still
// accepts programmatic scrollTop, so scrollIntoViewIfNeeded() PASSES on a page
// nobody can scroll. expectBottomReachable drives real wheel events.
//
// Run: npx playwright test tests/browser/text-review-scroll.spec.js

const { test, expect } = require('@playwright/test');
const {
  SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow,
} = require('./helpers/scroll');

// A chapter long enough that it cannot fit a short viewport — which is the
// realistic case: the professor selected pages precisely because there are
// several of them.
const CHAPTER = Array.from({ length: 90 }, (_, i) =>
  `LINE ${i + 1}. A RECURSIVE SOLUTION IS SAID TO HAVE OVERLAPPING SUBPROBLEMS `
  + `WHEN THE SAME SUBPROBLEM IS SOLVED MORE THAN ONCE.`).join('\n');

const REVIEW = {
  materialId: 'm-1',
  title: 'Chapter 4 — Overlapping Subproblems',
  status: 'awaiting_text',
  sourceText: CHAPTER,
  // The first read counts against the ceiling (Taylor ruled 2026-08-28), so a
  // freshly parked material is 1/3, never 0/4 — the server cannot produce 0/4
  // for a material that reached this screen.
  ocrAttempts: 1,
  maxOcrAttempts: 4,
  retriesLeft: 3,
};

/** Paint the review screen with no network and no real session. */
async function openReview(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/material/*/review', (r) => r.fulfill({ json: REVIEW }));
  await page.goto('/probe-text-review.html?material=m-1');
  // Wait for the fetch to land, or we would be measuring an empty box. The
  // textarea holds the whole chapter even while it is folded away.
  await expect(page.locator('#text')).toHaveValue(/LINE 90\./);
  await expect(page.locator('#preview')).toBeVisible();
}

/** Open the escape hatch — the editor and re-read controls live behind it. */
async function showFullText(page) {
  await page.locator('#showAll').click();
  await expect(page.locator('#text')).toBeVisible();
}

// ── the default screen is a GLANCE, not an editor ─────────────────────
//
// The first version of this page showed the whole chapter in a monospace editor
// and Taylor's first real run came back "looks kinda overwhelming" — the spec's
// accept-not-edit divergence being violated by the implementation. These two
// pin the shape of the fix so it cannot quietly regress.
//
// Counter-example: un-hide #full by default (or drop the `hidden` attribute) and
// the first test fails.
test('review: the editor and re-read controls are folded away until asked for', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReview(page);
  await expect(page.locator('#text')).toBeHidden();
  await expect(page.locator('#retryBox')).toBeHidden();
  await expect(page.locator('#accept')).toBeVisible();
});

// Counter-example: raise PREVIEW_LINES to something like 200 and this fails —
// the preview would once again be the whole chapter.
test('review: the preview is a sample, not the whole chapter', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReview(page);
  const shown = (await page.locator('#preview').innerText()).trim().split('\n').length;
  expect(shown, 'the preview should show a dozen-ish lines, not the document').toBeLessThan(25);
  await expect(page.locator('#more')).toHaveText(/more lines/);
});

// ── the accept button must be reachable ───────────────────────────────
// Counter-example (this is what makes the test real): add
//   html, body { overflow: hidden; }
// to probe-text-review.html and this fails — while scrollIntoView() would
// still have "passed".
test('review: the professor can wheel down to the accept button', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReview(page);
  await expectBottomReachable(page, 'body', '#accept');
});

test('review on a phone: the accept button is still reachable', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReview(page);
  await expectBottomReachable(page, 'body', '#accept');
});

// The retry box sits below Accept and is the recovery path when OCR is garbled.
// If it is unreachable, a professor with bad text has no way out but re-upload.
test('review: the re-read controls are reachable once the full text is shown', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReview(page);
  await showFullText(page);
  await expectBottomReachable(page, 'body', '#retry');
});

// ── the text pane is its own scroller and must reach its own end ──────
// Counter-example: change #text's `overflow-y: auto` to `hidden` and the
// professor can never see the end of his own chapter.
test('review: the text pane scrolls to the end of the chapter', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReview(page);
  await showFullText(page);
  const atEnd = await page.evaluate(() => {
    const t = document.getElementById('text');
    t.scrollTop = t.scrollHeight;
    return t.scrollTop > 0 && t.scrollTop + t.clientHeight >= t.scrollHeight - 2;
  });
  expect(atEnd, 'the text pane must scroll to its own end').toBe(true);
});

// ── the other half: nothing runs off the side ─────────────────────────
test('review on a phone: the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openReview(page);
  await expectNoHorizontalOverflow(page);
});
