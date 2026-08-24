// THE LEARNER IS ACTUALLY TOLD — driven in a real browser (2026-08-24).
//
// The unit test beside this (tests/unit/probe-disclosure-notice.test.js) proves the
// SERVER hands over the right sentence for the right mode. It cannot prove a human
// sees it, and "the server sends it" was true for months while every learner saw
// nothing: public/probe.html read `disclosure.mode` and dropped `.notice`. So this
// opens the page and looks.
//
// SHORT VIEWPORTS ON PURPOSE (CLAUDE.md, the layout rule). A banner added to the top
// of a column is exactly the change that pushes the work off the bottom of a laptop
// window, and a full-height viewport hides that by definition.
//
// WHEEL, NEVER scrollIntoView (helpers/scroll.js): overflow:hidden blocks the wheel
// but still accepts programmatic scrollTop, so scrollIntoViewIfNeeded() passes on a
// page no human can scroll.
//
// COUNTER-EXAMPLES (all run 2026-08-24 — counts are what actually came back):
//   - Delete the two `renderDisclosureNotice()` calls in public/probe.html (begin()
//     and resume()) -> 6 red / 1 green. The one that stays green is the 'none' case,
//     which is right: it asserts the banner is ABSENT. This is the original bug,
//     re-injected.
//   - Hide the notice during the close
//     (`.chat-screen[data-mode="transfer"] #disclosureNotice { display: none }`)
//     -> 1 red, the transfer test alone. That is the ruled decision — it stays
//     visible through the close — pinned as a test rather than as a comment.
//   - Move the notice into the problem pane's row (`grid-row: 3`) -> 1 red, the
//     transfer test alone, on the overlap check.
//
// WHAT THIS FILE DOES *NOT* CATCH, stated plainly rather than implied. Reverting
// `.chat-col`'s transfer grid to its old two rows, or letting `#disclosureNotice`
// auto-place, leaves all 7 GREEN. The 2026-08-21 composer-collapse class is no
// longer reachable through that door — the `min-height: 96px` / `62px` floors added
// after that bug hold the answer box up whatever the rows do — and explicit
// placements win the auto-placement race, so nothing lands on top of anything. The
// row this change adds is therefore correct-by-construction, NOT test-defended;
// asserting the composer's height here would be decoration. What the transfer test
// really pins is that the notice is present, sized, and above both banners.
//
// Run: npx playwright test tests/browser/probe-disclosure.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, wheelToBottom } = require('./helpers/scroll.js');

// The ruled wording (lib/probe-v2.js DISCLOSURE_NOTICES.completion). Duplicated here
// deliberately: this spec's job is to check what a HUMAN reads, so importing the
// constant would let a silent reword pass on both sides at once.
const COMPLETION_NOTICE =
  "Your professor will see that you completed this scan. They won't see your answers or your results.";
const NAMED_NOTICE =
  'Your instructor will see that you completed this and which specific ideas you found hardest — so they know where to help.';
const FALLBACK =
  'Your professor will see information about this scan, including that you completed it.';

const sse = (events) => ({
  status: 200,
  contentType: 'text/event-stream',
  body: events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
});

/** Everything the page talks to, stubbed. */
async function stub(page, { start, result, chat } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: start || { ok: true, sessionId: 's1', resumed: false },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({
    json: { turns: [{ id: 't1', role: 'assistant', content: 'Walk me through how you would count the ways.' }] },
  }));
  if (result) await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: result }));
  await page.route('**/api/chat', (r) => r.fulfill(sse(chat || [
    { type: 'token', content: 'Before any code — what is the smallest version of this you would know the answer to?' },
    { type: 'done' },
  ])));
}

const notice = (page) => page.locator('#disclosureNotice');

// ── DOOR 1: MINT. The notice is on screen BEFORE the first question. ─────────
test('mint: the notice is visible at probe start, before the first question', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    start: {
      ok: true, sessionId: 's1', resumed: false,
      disclosure: { mode: 'completion', notice: COMPLETION_NOTICE },
    },
  });
  await page.goto('/probe.html?materialId=m1');
  await page.locator('#beginBtn').click();

  // Visible without waiting for the question — being told must not depend on the
  // model answering. This is the assertion the whole change exists for.
  await expect(notice(page), 'the learner is never told what the professor will see')
    .toBeVisible();
  await expect(notice(page)).toHaveText(COMPLETION_NOTICE);

  // ...and it is still there once the scan is under way. Decision: it does not
  // collapse and cannot be dismissed — the collapse machinery next to it gates on
  // "the learner answered", and a notice has no answer.
  await expect(page.locator('#messages')).toContainText('smallest version');
  await expect(notice(page), 'the notice must survive the first turn').toBeVisible();
});

test('mint under none: nothing is shared, so nothing is claimed', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { start: { ok: true, sessionId: 's1', resumed: false } });   // no disclosure
  await page.goto('/probe.html?materialId=m1');
  await page.locator('#beginBtn').click();
  await expect(page.locator('#messages')).toContainText('smallest version');
  await expect(notice(page), 'a probe that shares nothing must not show a privacy banner')
    .toBeHidden();
});

// ── DOOR 2: RESUME. The half that was silent even after /start was wired. ────
// A learner re-opening the professor's link never sees /start's disclosure — the
// page routes through /result instead. The mode here is the SESSION's locked
// disclosed_mode; the unit test proves the server reads it off the session row.
test('resume: re-opening the link still tells the learner what their session shares', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    result: { status: 'in_progress', shareMode: 'named_gaps', shareLevel: null, disclosureNotice: NAMED_NOTICE },
  });
  await page.goto('/probe.html?sessionId=probe-v2-abc');
  await expect(notice(page), 'a resumed learner is told nothing').toBeVisible();
  await expect(notice(page)).toHaveText(NAMED_NOTICE);
});

// ── FAIL CLOSED on a mode this build has no copy for. ───────────────────────
// completion is the FLOOR of REPORT_MODE_ORDER, so any future mode shares at least
// that. Showing nothing because the key was unfamiliar would put us straight back
// in the original bug through a newer door.
test('a mode the frontend has no copy for falls back to the floor sentence, not to silence', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    start: { ok: true, sessionId: 's1', resumed: false, disclosure: { mode: 'per_question_scores' } },
  });
  await page.goto('/probe.html?materialId=m1');
  await page.locator('#beginBtn').click();
  await expect(notice(page), 'an unrecognised mode must not fail open').toBeVisible();
  await expect(notice(page)).toHaveText(FALLBACK);
});

// ── LAYOUT: the banner must not cost the learner the page. ──────────────────
for (const [name, vp] of [['laptop 1280x480', SHORT], ['phone 390x620', PHONE]]) {
  test(`${name}: the scan is still reachable and does not scroll sideways`, async ({ page }) => {
    await page.setViewportSize(vp);
    await stub(page, {
      start: {
        ok: true, sessionId: 's1', resumed: false,
        disclosure: { mode: 'named_gaps', notice: NAMED_NOTICE },
      },
    });
    await page.goto('/probe.html?materialId=m1');
    await page.locator('#beginBtn').click();
    await expect(page.locator('#messages')).toContainText('smallest version');
    await expect(notice(page)).toBeVisible();

    // The composer is the bottom of this screen — if the banner pushed it out of
    // reach the learner cannot answer, which is worse than not being told.
    await expectBottomReachable(page, '#chatScreen', '#input');
    await wheelToBottom(page, '#messages');
    const over = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, 'the page scrolls sideways').toBeLessThanOrEqual(1);
  });
}

// THE GRID REGRESSION. In transfer mode .chat-col is an explicit grid and every
// child must name its row; an auto-placed one lands in a zero-height implicit row
// and the composer collapses with it (probe.html's own note, 2026-08-21). The
// notice is a new child of that column, so it gets its own row — and it stays on
// screen through the close, compacted rather than hidden.
test('closing problem at 1280x480: the notice holds its row and the answer box keeps its height', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    start: {
      ok: true, sessionId: 's1', resumed: false,
      disclosure: { mode: 'named_gaps', notice: NAMED_NOTICE },
    },
    chat: [
      { type: 'token', content: 'That covers the scan.' },
      { type: 'transfer_problem', problem: 'Write uniquePaths(grid). A robot starts at the top-left of an m x n grid with obstacles and may move only RIGHT or DOWN. Return the number of distinct paths. State your base cases explicitly.' },
      { type: 'done' },
    ],
  });
  await page.goto('/probe.html?materialId=m1');
  await page.locator('#beginBtn').click();
  await page.waitForSelector('#chatScreen[data-mode="transfer"]');
  await page.waitForTimeout(350);

  await expect(notice(page), 'the notice must not vanish at the close').toBeVisible();

  // THE ASSERTION THAT ACTUALLY BITES. Two children sharing one grid row are drawn
  // ON TOP OF EACH OTHER — the notice over the consent control, which is the worst
  // possible pair to stack: one says what happens and the other is the choice about
  // it. Checking the composer's height does NOT catch this; the min-height floors
  // added after 2026-08-21 hold it up whatever the rows do, so that assertion is
  // green under both injections and pins nothing.
  const boxes = await page.evaluate(() => {
    const r = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: b.height }; };
    const m = document.querySelector('#chatScreen .messages').getBoundingClientRect();
    return { notice: r('disclosureNotice'), ask: r('shareAsk'), messagesTop: m.top };
  });
  expect(boxes.notice.h, 'the notice collapsed to nothing').toBeGreaterThan(10);
  expect(
    boxes.notice.bottom,
    'the notice is drawn over the consent control — both are auto-placing into one row',
  ).toBeLessThanOrEqual(boxes.ask.top + 1);
  expect(boxes.ask.bottom, 'the banners overlap the problem pane')
    .toBeLessThanOrEqual(boxes.messagesTop + 1);

  // And the answer box still has somewhere to type. Kept as a floor, not as the
  // grid check — see above for why it cannot be the grid check.
  const c = await page.locator('#input').boundingBox();
  expect(c.height, 'nowhere to type at the close').toBeGreaterThan(50);
});
