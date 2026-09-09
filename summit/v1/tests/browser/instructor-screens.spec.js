// EVERY INSTRUCTOR SCREEN, AT ONE VIEWPORT.
//
// The sibling of probe-screens.spec.js, and it exists for the same reason. The
// student side went onto summit-ui.css in one pass; the instructor side got only
// its HOME screen, so every other professor page kept the old coral primaries,
// grey chips and 10px cards. Taylor found four of them one screenshot at a time —
// "this page does not match the vibe", four times — which is a slow way for a
// human to do what a browser can do in four seconds.
//
// WHAT IT ASSERTS is deliberately narrow: the things that were actually wrong.
//   * one nav bar, not two stacked (class-gap-map had both)
//   * no control left unstyled (probe-text-review used .btn, which nothing defined)
//   * no horizontal overflow
//   * the primary action of each screen is visible
// Anything subtler is taste, and taste needs Taylor's eyes, not an assertion.
//
// VIEWPORT: 1297x530, Taylor's own window — wide enough for every desktop branch,
// short enough that height bugs surface.
//
// SCREENSHOTS GO TO test-results/, NOT qa-reports/<date>/ (fixed 2026-09-09).
// Same reason as probe-screens.spec.js, which carries the long version: this runs
// on every deploy-gate run, and a dated qa-reports folder is a RECORD of its date,
// not a scratch output dir. Pointing here at qa-reports/2026-08-21/instructor/ had
// been overwriting August's record on every run. test-results/ is gitignored.
//
// Run: npx playwright test tests/browser/instructor-screens.spec.js

const { test, expect } = require('@playwright/test');
const path = require('path');

const VP = { width: 1297, height: 530 };
const SHOTS = path.join(__dirname, '../../test-results/instructor');

const MATERIALS = {
  materials: [
    {
      materialId: 'm1', title: 'DFS with Memoization', status: 'published',
      reportMode: 'named_gaps', courseId: null, createdAt: '2026-08-20T10:00:00Z',
    },
    {
      materialId: 'm2', title: 'Recursion — base cases', status: 'ready',
      reportMode: 'aggregate_gaps', courseId: null, createdAt: '2026-08-19T10:00:00Z',
    },
  ],
  availableModes: ['gapfinder'],
};

const REPORT = {
  mode: 'named_gaps',
  roster: [
    { sessionId: 'a', name: 'Alex Chen', status: 'completed' },
    { sessionId: 'b', name: 'Bo Diaz', status: 'completed' },
  ],
  aggregate: [
    { principleId: 'p1', label: 'The memo key must identify the state', meanScore: 31, n: 2 },
    { principleId: 'p2', label: 'Recursion as a tree of subproblems', meanScore: 84, n: 2 },
  ],
  students: [
    {
      sessionId: 'a', name: 'Alex Chen', status: 'completed',
      gaps: 'Stalled on what the memo is keyed on.',
      principleGaps: [{ principleId: 'p1', label: 'The memo key must identify the state', score: 31 }],
    },
  ],
};

const REVIEW = {
  materialId: 'm-1', title: 'Chapter 4 — Overlapping Subproblems',
  status: 'awaiting_text',
  sourceText: Array.from({ length: 30 }, (_, i) =>
    `LINE ${i + 1}. A RECURSIVE SOLUTION IS SAID TO HAVE OVERLAPPING SUBPROBLEMS.`).join('\n'),
  // The first read counts against the ceiling (Taylor ruled 2026-08-28), so a
  // freshly parked material is 1/3, never 0/4 — the server cannot produce 0/4
  // for a material that reached this screen. Keep this mock in step with the
  // real shape or the screenshot documents a state that does not exist.
  ocrAttempts: 1, maxOcrAttempts: 4, retriesLeft: 3,
};

async function stub(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    // ⚠ THE FAKE USER NEEDS AN EMAIL. professor.html's boot does
    // `session.user.email.split("@")`, so a session without one throws before
    // showView ever runs and every view stays hidden — which looks exactly like a
    // broken page rather than a broken stub. Cost two failing runs to find.
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u", email: "prof@example.edu" } } } }) } }) };',
  }));
  // ONE catch-all, matched on the URL. Separate glob routes looked right and were
  // not: `**/api/probe/v2/materials` also caught `/materials/completion`, so the
  // completion poll got a materials payload and the list never rendered. Matching
  // on the string is harder to get subtly wrong.
  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (u.includes('/probe/v2/materials/completion')) return r.fulfill({ json: {} });
    if (u.includes('/probe/v2/materials')) return r.fulfill({ json: MATERIALS });
    if (u.includes('/reports')) return r.fulfill({ json: REPORT });
    if (u.includes('/review')) return r.fulfill({ json: REVIEW });
    if (u.includes('/me/role')) return r.fulfill({ json: { instructor: true } });
    return r.fulfill({ json: {} });
  });
}

/** The failures that actually happened, stated as rules. */
async function assertSane(page, screen) {
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${screen}: the page scrolls sideways`).toBeLessThanOrEqual(1);

  // TWO STACKED NAVS. class-gap-map carried the old .header directly above the
  // su-band — same wordmark, twice, in two dark bars.
  const navs = await page.evaluate(() => {
    const bars = [...document.querySelectorAll('header.header, .su-band')]
      .filter((el) => el.getBoundingClientRect().height > 8);
    return bars.map((el) => Math.round(el.getBoundingClientRect().y));
  });
  expect(navs.length, `${screen}: ${navs.length} nav bars stacked, expected at most one`)
    .toBeLessThanOrEqual(1);

  // AN UNSTYLED CONTROL. probe-text-review used .btn / .btn-primary and nothing
  // defined them, so every control rendered as a raw browser default. A button
  // with the UA's own border is the tell.
  const unstyled = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('button, a.btn').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return;                 // hidden
      const cs = getComputedStyle(el);
      // The UA default is buttonface / a 2px outset border. Nothing in this
      // product should be wearing it.
      if (cs.borderStyle === 'outset' || cs.backgroundColor === 'buttonface') {
        out.push((el.id || el.className || el.textContent.trim().slice(0, 24)));
      }
    });
    return out;
  });
  expect(unstyled, `${screen}: controls with no styling at all`).toEqual([]);
}

const shoot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test.beforeEach(async ({ page }) => { await page.setViewportSize(VP); });

test('instructor: home', async ({ page }) => {
  await stub(page);
  await page.goto('/professor.html');
  await expect(page.locator('#view-home')).toBeVisible();
  await page.waitForTimeout(400);
  await assertSane(page, 'home');
  await shoot(page, '1-home');
});

test('instructor: your probes', async ({ page }) => {
  await stub(page);
  await page.goto('/professor.html#probes');
  await expect(page.locator('#materials')).toContainText('DFS with Memoization');
  await page.waitForTimeout(300);
  await assertSane(page, 'your probes');
  await shoot(page, '2-your-probes');
});

test('instructor: create-probe modal', async ({ page }) => {
  await stub(page);
  await page.goto('/professor.html#probes');
  await page.locator('#open-new-probe').click();
  await expect(page.locator('#new-probe-modal')).toBeVisible();
  await page.waitForTimeout(250);

  // The mode picker holds ONE option, so it must not be asking. Counter-example:
  // un-hide #pProbeModeBlock and this fails.
  await expect(page.locator('#pProbeModeBlock'),
    'a required choice with one answer is friction, not a decision').toBeHidden();
  await assertSane(page, 'create probe');
  await shoot(page, '3-create-probe');
});

test('instructor: class report', async ({ page }) => {
  await stub(page);
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('#concepts')).toContainText('memo key');
  await page.waitForTimeout(400);
  await assertSane(page, 'class report');
  // The escape moved into the band when the doubled nav went; it must survive.
  await expect(page.locator('.gm-back'), 'no way back to Materials').toBeVisible();
  await shoot(page, '4-class-report');
});

test('instructor: text review', async ({ page }) => {
  await stub(page);
  await page.goto('/probe-text-review.html?material=m-1');
  await expect(page.locator('#accept')).toBeVisible();
  await page.waitForTimeout(300);
  await assertSane(page, 'text review');
  await shoot(page, '5-text-review');
});
