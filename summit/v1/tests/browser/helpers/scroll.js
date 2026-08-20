// Reachability helpers — "can a human actually get to the bottom of this?"
//
// WHY THIS EXISTS. Every scroll bug on this project has been found the same way:
// Taylor opened the page, could not scroll, and told me. I had already said it was
// fixed. Reading CSS cannot settle it — scrolling is what the browser COMPUTES from
// a whole ancestor chain (html/body/.screen/#resultScreen/.rep here), and any one
// link can silently swallow the rest. See probe.html:39, :43, :250, :252.
//
// THE TRAP THESE HELPERS AVOID. `overflow:hidden` blocks the WHEEL but still accepts
// `scrollTop = n`. So Playwright's `scrollIntoViewIfNeeded()` / `locator.scrollIntoView()`
// happily reach an element on a page no human can scroll — they would PASS on the exact
// bug (b48673b) this file was written to catch. Everything below drives the page with
// real wheel events instead, which is the only thing a learner has.

const { expect } = require('@playwright/test');

/** Viewports short enough that any real page overflows. Height is the point. */
const SHORT = { width: 1280, height: 480 };
const PHONE = { width: 390, height: 620 };

/**
 * Wheel the page downward the way a user would, under the pointer at `overSelector`
 * (wheel events go to whatever is under the cursor — scrolling the wrong container is
 * itself a bug class here). Stops early once nothing moves.
 */
async function wheelToBottom(page, overSelector, { steps = 60, delta = 300 } = {}) {
  const box = await page.locator(overSelector).first().boundingBox();
  if (!box) throw new Error(`wheelToBottom: ${overSelector} has no box — is it rendered?`);
  const vp = page.viewportSize();
  // Aim inside BOTH the element and the viewport; a fixed/tall element can extend past it.
  await page.mouse.move(
    Math.min(Math.max(box.x + box.width / 2, 1), vp.width - 1),
    Math.min(Math.max(box.y + box.height / 2, 1), vp.height - 1),
  );
  for (let i = 0; i < steps; i++) await page.mouse.wheel(0, delta);
  await page.waitForTimeout(150);   // let smooth-scroll / sticky settle
}

/**
 * Assert the bottom of the content is REACHABLE BY WHEEL.
 *
 * @param page
 * @param scroller   the element the user puts the cursor over (the visual surface)
 * @param lastSel    the element that is structurally last inside it
 */
async function expectBottomReachable(page, scroller, lastSel) {
  const last = page.locator(lastSel).first();
  await expect(last, `${lastSel} should exist before checking reachability`).toBeAttached();
  await wheelToBottom(page, scroller);
  await expect(
    last,
    `Cannot wheel to ${lastSel}. Some ancestor of ${scroller} is swallowing the scroll `
      + `(overflow:hidden / fixed height / a pinned parent). NOTE: scrollIntoView() would `
      + `have "passed" here — overflow:hidden still accepts programmatic scrollTop.`,
  ).toBeInViewport();
}

/**
 * Assert the page does not scroll SIDEWAYS. The other half of "why is my page
 * unviewable" — one over-wide child and every line runs off the screen on a phone.
 * 1px of slack for subpixel rounding.
 */
async function expectNoHorizontalOverflow(page) {
  const over = await page.evaluate(() => {
    const d = document.scrollingElement || document.documentElement;
    if (d.scrollWidth <= d.clientWidth + 1) return null;
    // Name the widest offender so the failure is actionable, not just "something is wide".
    let worst = null;
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > d.clientWidth + 1 && (!worst || r.right > worst.right)) {
        worst = { right: Math.round(r.right), sel: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '') };
      }
    }
    return { scrollWidth: d.scrollWidth, clientWidth: d.clientWidth, worst };
  });
  expect(over, over ? `Page scrolls sideways: ${JSON.stringify(over)}` : '').toBeNull();
}

module.exports = { SHORT, PHONE, wheelToBottom, expectBottomReachable, expectNoHorizontalOverflow };
