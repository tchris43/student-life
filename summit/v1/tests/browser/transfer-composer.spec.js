// THE CLOSING-PROBLEM ANSWER BOX — probe.html, data-mode="transfer".
//
// The last thing a probe asks a learner to do is answer one closing problem. The
// composer for that answer rendered broken below 860px: the row collapsed to 22px
// and the composer to 4px, the placeholder was clipped mid-sentence, the "+"
// button fell out of the box, and "Submit my answer" drew on top of the label.
// A learner reaching the most important turn of the session found nowhere to type.
//
// THE CAUSE. Above 860px the answer box is the right-hand pane of a grid, so
// `.input-row { flex: 1 1 auto; min-height: 0 }` and `.composer { min-height: 0 }`
// are right — they fill a tall column. Below 860px a media query drops the grid,
// and those same rules leave the composer with no floor. A second, quieter bug sat
// underneath: the problem pane was `flex: 0 0 auto` and the answer area
// `flex: 1 1 auto`, so on a short screen the ANSWER BOX absorbed every missing
// pixel (34px at a 480px viewport).
//
// ⚠ IT DRIVES THE REAL FLOW, and that is not incidental. The first version of this
// spec set data-mode="transfer" and the label text by hand — and PASSED against
// the broken page, because the hand-built state was missing the consent box that
// sits above the messages and eats 160px of the column. A synthetic repro that
// skips real content does not measure the real layout. Mock the stream, click
// Begin, let probe.html do its own work.
//
// Run: npx playwright test tests/browser/transfer-composer.spec.js

const { test, expect } = require('@playwright/test');
// The stubbed student is signed in but has no probe on file. Without this the real
// /my-session answers 401 to the stub token, and since the 2026-10-06 review a 401
// (server refused the login) shows the signed-out card instead of the start screen.
// A spec that stubs my-session itself registers later, and the later route wins.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
});
const { beginNamed } = require('./helpers/probe-start.js');

// 860 is the breakpoint itself; 771 is where Taylor's screenshot came from; the
// short heights are real laptops. A full-height desktop viewport hides this bug
// by definition, which is why it shipped.
const WIDE = { width: 1280, height: 860 };
// ⚠ WIDE-BUT-SHORT is the case that shipped broken twice. It is ABOVE the 860px
// breakpoint, so it takes the grid branch — the branch the first fix never
// touched — and Taylor's own window is this shape. A tall desktop viewport hides
// it, which is exactly why it survived a passing test suite.
const WIDE_SHORT = { width: 1297, height: 530 };
const LAPTOP = { width: 1280, height: 620 };
const NARROW = { width: 771, height: 560 };
const SHORT = { width: 771, height: 480 };
const AT_BREAK = { width: 860, height: 600 };

const PROBLEM = 'You are given a staircase of n steps and may climb 1, 2, or 3 at a '
  + 'time. Write a function that counts the distinct ways to reach the top, then say '
  + 'what the memo is keyed on and why that key is sufficient.';

const sse = (events) => ({
  status: 200,
  contentType: 'text/event-stream',
  body: events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
});

/** Walk the real probe into the closing-problem turn. */
async function openTransfer(page, viewport) {
  await page.setViewportSize(viewport);
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: { ok: true, sessionId: 's1', disclosure: { mode: 'named_gaps', notice: 'Your instructor will see which ideas you found hardest.' } },
  }));
  await page.route('**/api/chat', (r) => r.fulfill(sse([
    { type: 'token', content: 'That covers the scan. Nice work.' },
    { type: 'transfer_problem', problem: PROBLEM },
    { type: 'done' },
  ])));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await page.waitForSelector('#chatScreen[data-mode="transfer"]');
  // The reveal is animated; measure after it settles or the numbers are mid-flight.
  await page.waitForTimeout(350);
}

const box = (page, sel) => page.locator(sel).boundingBox();

// ── the box has to be a box ───────────────────────────────────────────
// COUNTER-EXAMPLE, verified by running it: delete the `.input-row` / `.composer`
// overrides from the `@media (max-width: 860px)` block in probe.html and this goes
// red at NARROW and SHORT with the composer at 4px.
for (const [name, vp] of [['wide', WIDE], ['wide but short', WIDE_SHORT], ['laptop', LAPTOP],
  ['at the breakpoint', AT_BREAK], ['narrow', NARROW], ['short', SHORT]]) {
  test(`transfer (${name}): there is somewhere to type`, async ({ page }) => {
    await openTransfer(page, vp);
    const row = await box(page, '.chat-screen[data-mode="transfer"] .input-row');
    const composer = await box(page, '#input');

    expect(composer.height, 'the composer collapsed — nowhere to type').toBeGreaterThanOrEqual(50);
    expect(composer.width, 'the composer has no width').toBeGreaterThan(180);
    expect(row.height, 'the answer row collapsed').toBeGreaterThanOrEqual(60);
  });

  // The reported symptom: two boxes drawn on top of each other.
  test(`transfer (${name}): submit does not overlap the label`, async ({ page }) => {
    await openTransfer(page, vp);
    const label = await box(page, '.chat-screen[data-mode="transfer"] .answer-label');
    const btn = await box(page, '#sendBtn');
    expect(btn.y, 'the submit button is drawn over the answer label')
      .toBeGreaterThanOrEqual(label.y + label.height - 1);
  });

  // Submit is the point of the screen. Off the bottom edge = the turn cannot be
  // completed, which is the expensive version of this bug.
  test(`transfer (${name}): submit is on screen`, async ({ page }) => {
    await openTransfer(page, vp);
    const btn = await box(page, '#sendBtn');
    expect(btn.y + btn.height, 'submit is below the fold').toBeLessThanOrEqual(vp.height);
  });
}

// "+" (add a code block) belongs INSIDE the bordered row. In the bug it fell out
// of the bottom-left corner — the most visible part of "totally broken".
test('transfer: the add-code button stays inside the answer box', async ({ page }) => {
  await openTransfer(page, NARROW);
  const row = await box(page, '.chat-screen[data-mode="transfer"] .input-row');
  const add = await box(page, '.cmp-add-wrap');
  expect(add.y, '+ escaped above the row').toBeGreaterThanOrEqual(row.y - 1);
  expect(add.y + add.height, '+ escaped below the row').toBeLessThanOrEqual(row.y + row.height + 1);
});

// The answer box must not be the thing that shrinks. Counter-example: swap the
// flex values back (messages `0 0 auto`, input-area `1 1 auto`) and the area drops
// to ~34px at SHORT while its own row overflows it.
test('transfer: the problem pane shrinks, not the answer box', async ({ page }) => {
  await openTransfer(page, SHORT);
  const area = await box(page, '.chat-screen[data-mode="transfer"] .input-area');
  const row = await box(page, '.chat-screen[data-mode="transfer"] .input-row');
  expect(area.height, 'the answer area absorbed the shortfall').toBeGreaterThanOrEqual(100);
  expect(row.y + row.height, 'the row overflows its own container')
    .toBeLessThanOrEqual(area.y + area.height + 2);
});

// THE STRUCTURAL CAUSE, pinned directly. .chat-col holds five children; only
// .messages and .input-area used to name a column, so auto-placement pushed the
// problem pane into an implicit row and left the answer box in a row that
// collapsed to 0px. Counter-example: drop the explicit `grid-row` on either pane
// (or the `auto minmax(0,1fr)` rows) and this goes red.
//
// UPDATED 2026-08-27, and this file was RED before it. Both banners that used to
// claim rows here are gone from this column — the privacy notice moved to the start
// screen and the share ask moved to the result screen — so the work is back in row 2,
// which is what these expectations always said. The 2026-08-24 change that added the
// notice pushed everything down a row and nobody updated this test, so it had been
// failing on 2/2/1-vs-3/3/2 since then. The banner assertion is now an ABSENCE: there
// is no banner left in this column to place.
test('transfer: the problem and the answer share one row, with no banner above them', async ({ page }) => {
  await openTransfer(page, WIDE_SHORT);
  const placed = await page.evaluate(() => {
    const cs = (sel, p) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el)[p] : null;
    };
    return {
      msgRow: cs('.chat-screen[data-mode="transfer"] .messages', 'gridRowStart'),
      areaRow: cs('.chat-screen[data-mode="transfer"] .input-area', 'gridRowStart'),
      banners: document.querySelectorAll('.chat-screen[data-mode="transfer"] .chat-col .disclosure').length,
    };
  });
  expect(placed.msgRow, 'the problem pane is not explicitly placed').toBe('2');
  expect(placed.areaRow, 'the answer box is not in the same row as the problem').toBe('2');
  expect(placed.banners, 'a banner is back in the closing-problem column').toBe(0);
});

test('transfer: no horizontal overflow', async ({ page }) => {
  await openTransfer(page, NARROW);
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(1);
});
