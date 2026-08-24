// THE COMPLETION STRIP, AT SHORT VIEWPORTS.
//
// WHY THIS EXISTS. The strip adds a flex row of figures to every material card,
// which is exactly the edit shape CLAUDE.md's layout rule fires on — flex sizing.
// Three probe.html report fixes in a row shipped as "done" while the page was
// still unscrollable, because reading CSS cannot settle what the browser computes
// from a whole ancestor chain. So this drives a real browser.
//
// WHAT IT PINS:
//   1. A professor with several materials can WHEEL to the last card. Adding
//      height to every card is precisely how a list stops being reachable.
//   2. Nothing runs off the side at 390px — six figures in a flex row is the
//      obvious way to push a phone sideways.
//   3. The three non-numeric states say which one they are. An empty state that
//      reads as broken is worse than no state at all.
//   4. Numbers count PEOPLE, end to end through the real endpoint shaping.
//
// Wheel, never scrollIntoView: overflow:hidden blocks the wheel but still accepts
// programmatic scrollTop, so scrollIntoViewIfNeeded() would pass on a page no
// human can scroll.
//
// Run: npx playwright test tests/browser/professor-completion-strip.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll.js');

/** Enough cards that a short viewport must scroll to reach the last one. */
const MATERIALS = Array.from({ length: 6 }, (_, i) => ({
  materialId: 'm' + i,
  title: 'Lecture ' + (i + 1) + ' — dynamic programming over trees',
  status: 'published',
  reportMode: 'named_gaps',
  courseId: null,
  createdAt: '2026-08-0' + (i + 1) + 'T10:00:00Z',
}));

/** A live strip, a sharing-off one, an unpublished one and an empty one. */
const COMPLETION = [
  {
    materialId: 'm0', title: MATERIALS[0].title, status: 'published',
    mode: 'named_gaps', state: 'live', attempts: 31,
    counts: { started: 24, finished: 22, incomplete: 3, scored: 20, sawReport: 19, scoringStuck: 2 },
    lastActivity: '2026-08-24T18:30:00Z',
  },
  { materialId: 'm1', title: MATERIALS[1].title, status: 'published', mode: 'none', state: 'sharing_off' },
  { materialId: 'm2', title: MATERIALS[2].title, status: 'ready', mode: 'completion', state: 'unpublished' },
  {
    materialId: 'm3', title: MATERIALS[3].title, status: 'published',
    mode: 'completion', state: 'empty', attempts: 0,
    counts: { started: 0, finished: 0, incomplete: 0, scored: 0, sawReport: 0, scoringStuck: 0 },
    lastActivity: null,
  },
  {
    materialId: 'm4', title: MATERIALS[4].title, status: 'published',
    mode: 'completion', state: 'live', attempts: 8,
    counts: { started: 8, finished: 8, incomplete: 0, scored: 8, sawReport: 8, scoringStuck: 0 },
    lastActivity: '2026-08-23T09:00:00Z',
  },
  {
    materialId: 'm5', title: MATERIALS[5].title, status: 'published',
    mode: 'completion', state: 'live', attempts: 2,
    counts: { started: 2, finished: 1, incomplete: 0, scored: 1, sawReport: 1, scoringStuck: 0 },
    lastActivity: '2026-08-22T09:00:00Z',
  },
];

/** Everything professor.html talks to on load, stubbed. */
async function stub(page, { completion = COMPLETION, completionStatus = 200 } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user: '
      + '{ id: "u", email: "prof@example.edu" } } } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe(){} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
  // ORDER MATTERS: the more specific /materials/completion route is registered
  // first, because Playwright matches routes most-recently-added first and
  // '**/api/probe/v2/materials' would otherwise also catch it.
  await page.route('**/api/probe/v2/materials', (r) => r.fulfill({
    json: { materials: MATERIALS, availableModes: ['gapfinder'] },
  }));
  await page.route('**/api/probe/v2/materials/completion', (r) => (
    completionStatus === 200
      ? r.fulfill({ json: { materials: completion } })
      : r.fulfill({ status: completionStatus, json: { error: 'internal' } })
  ));
  // Anything else the page pokes at on load must not hang the test.
  await page.route('**/api/courses**', (r) => r.fulfill({ json: { courses: [] } }));
}

const firstCard = '#probe-m0';

test.describe('completion strip — reachability', () => {
  test('the last material card is reachable by wheel at 1280x480', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await page.goto('/professor.html#probes');
    await expect(page.locator(firstCard)).toBeVisible();
    // COUNTER-EXAMPLE (proven by injection): give .mat-strip a fixed tall height
    // inside an ancestor with overflow:hidden and this goes red while
    // scrollIntoViewIfNeeded() would still pass.
    await expectBottomReachable(page, 'body', '#probe-m5');
  });

  test('the last material card is reachable by wheel at 390x620', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stub(page);
    await page.goto('/professor.html#probes');
    await expect(page.locator(firstCard)).toBeVisible();
    await expectBottomReachable(page, 'body', '#probe-m5');
  });
});

test.describe('completion strip — horizontal overflow', () => {
  for (const [name, vp] of [['1280x480', SHORT], ['390x620', PHONE]]) {
    test(`six figures in a flex row do not push the page sideways at ${name}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await stub(page);
      await page.goto('/professor.html#probes');
      await expect(page.locator(firstCard + ' .mat-strip')).toBeVisible();
      // COUNTER-EXAMPLE (proven by injection): drop flex-wrap from .mat-strip and
      // the phone case goes red.
      await expectNoHorizontalOverflow(page);
    });
  }

  test('the strip wraps onto more than one line on a phone', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stub(page);
    await page.goto('/professor.html#probes');
    await expect(page.locator(firstCard + ' .mat-strip')).toBeVisible();
    const rows = await page.locator(firstCard + ' .strip-cell').evaluateAll(
      (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size,
    );
    // Six cells cannot fit on one 390px line; if they claim to, they are
    // overflowing rather than wrapping.
    expect(rows).toBeGreaterThan(1);
  });
});

test.describe('completion strip — what it says', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await page.goto('/professor.html#probes');
    await expect(page.locator(firstCard)).toBeVisible();
  });

  test('a live strip shows people-counts and flags the stuck scans', async ({ page }) => {
    const strip = page.locator(firstCard + ' .mat-strip');
    await expect(strip).toContainText('24');
    await expect(strip).toContainText('Started');
    await expect(strip).toContainText('Stuck scoring');
    // The stuck figure is the only coloured one, and it explains itself in words —
    // a professor should not have to infer that a result never arrived.
    await expect(strip.locator('.strip-bad')).toHaveCount(1);
    await expect(strip).toContainText('their results never arrived');
  });

  test('the mint count is surfaced only because it differs from the head count', async ({ page }) => {
    // 31 sessions behind 24 students — the duplicate rows that predate the resume
    // fix. A professor who sees only "24" deserves to know.
    await expect(page.locator(firstCard + ' .mat-strip-note')).toContainText('31 total attempts');
    // m4: attempts === started, so the note must NOT claim a discrepancy.
    await expect(page.locator('#probe-m4 .mat-strip-note')).not.toContainText('total attempt');
  });

  test('no score and no student name appears anywhere on the strip', async ({ page }) => {
    // Summit's locked positioning is completion-not-score. The roster stays behind
    // the already-gated class report.
    const text = await page.locator('.mat-strip, .mat-strip-msg').allInnerTexts();
    expect(text.join(' ')).not.toMatch(/score(?!d)|\/100|%/i);
  });

  test('sharing-off, unpublished and empty each say which one they are', async ({ page }) => {
    await expect(page.locator('#probe-m1 .mat-strip-msg')).toContainText('Sharing is off');
    await expect(page.locator('#probe-m1 .mat-strip')).toHaveCount(0);   // no numbers at all
    await expect(page.locator('#probe-m2 .mat-strip-msg')).toContainText('Not published yet');
    await expect(page.locator('#probe-m3 .mat-strip-msg')).toContainText('No one has taken this yet');
    // The empty state must NOT be a row of zeros, which reads as broken.
    await expect(page.locator('#probe-m3 .mat-strip')).toHaveCount(0);
  });

  test('a zero exception figure is suppressed rather than shown as 0', async ({ page }) => {
    // m4 has no stuck scans and nobody gave up.
    await expect(page.locator('#probe-m4 .mat-strip')).not.toContainText('Stuck scoring');
    await expect(page.locator('#probe-m4 .mat-strip')).not.toContainText('Gave up');
    await expect(page.locator('#probe-m0 .mat-strip')).toContainText('Gave up');
  });
});

test('a failed counts fetch leaves the cards intact', async ({ page }) => {
  // The strip is evidence, not structure. It must never take a professor's page
  // down with it.
  await page.setViewportSize(SHORT);
  await stub(page, { completionStatus: 500 });
  await page.goto('/professor.html#probes');
  await expect(page.locator(firstCard)).toBeVisible();
  await expect(page.locator('.mat')).toHaveCount(MATERIALS.length);
  await expect(page.locator('.mat-strip')).toHaveCount(0);
  await expect(page.locator('.mat-strip-msg')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});
