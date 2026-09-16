// THE PROFESSOR'S FIRST TEN MINUTES, AT SHORT VIEWPORTS.
//
// WHY THIS EXISTS. Taylor created a brand-new professor account on 2026-08-26 and
// walked it, then again on 08-27 (`notes/walk_2026-08-26.md`,
// `notes/walk_2026-08-27.md`). Nothing was broken. What he got was a dashboard for
// a class he did not have, a sidebar he did not want, two stacked nav bars, a
// sample report drawn against an older design pass, and a placeholder "Untitled
// probe" row while the real one built. Prof. Casey and Prof. Reynolds get the same
// ten minutes.
//
// WHAT IT PINS, and only what the walks actually turned up:
//   1. A professor with ZERO materials sees the what-is-a-probe empty state and
//      the "Start with one lecture" heading -- never "How your class is doing".
//   2. A professor WITH materials sees his probe list and NOT the empty state.
//   3. ONE dark identity bar, never two stacked.
//   4. No sidebar, anywhere, at any width.
//   5. No sample/demo report link on the page.
//   6. A decomposing material draws NO placeholder row -- but its card appears the
//      moment the carve lands, which is the half that could silently regress into
//      "the upload vanished".
//   7. Nothing runs off the side, and the bottom of a long list is reachable BY
//      WHEEL at 1280x480 and 390x620.
//
// WHEEL, NEVER scrollIntoView. `overflow:hidden` blocks the wheel but still accepts
// programmatic scrollTop, so `scrollIntoViewIfNeeded()` passes on a page no human
// can scroll. See tests/browser/helpers/scroll.js.
//
// COUNTER-EXAMPLES, every one proven RED by injection -- see the block comment at
// the bottom of this file for what was injected and what failed.
//
// Run: npx playwright test tests/browser/professor-first-run.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll.js');

/** Enough cards that a 480px-tall viewport must scroll to reach the last one. */
const MANY = Array.from({ length: 7 }, (_, i) => ({
  materialId: 'm' + i,
  title: 'Lecture ' + (i + 1) + ' — dynamic programming over trees',
  status: 'published',
  reportMode: 'named_gaps',
  courseId: null,
  createdAt: '2026-08-0' + (i + 1) + 'T10:00:00Z',
}));

/**
 * Everything professor.html talks to on load, stubbed.
 * `materials` is a getter-ish box so a test can swap the payload mid-run (the
 * decompose-lands case) without re-registering routes.
 */
async function stub(page, materials) {
  const box = { mats: materials };
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    // The fake user NEEDS an email: boot reads session.user.email, and a session
    // without one throws before showView ever runs -- which looks exactly like a
    // broken page rather than a broken stub.
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user: '
      + '{ id: "u", email: "prof@example.edu" } } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
  // ORDER MATTERS: Playwright matches most-recently-added first, and
  // '**/api/probe/v2/materials' would otherwise also swallow '/materials/completion'
  // -- the completion poll would get a materials payload and the list would never
  // render. Register the specific one LAST so it wins.
  await page.route('**/api/probe/v2/materials', (r) => r.fulfill({
    json: { materials: box.mats, availableModes: ['gapfinder'] },
  }));
  await page.route('**/api/probe/v2/materials/completion', (r) => r.fulfill({ json: { materials: [] } }));
  await page.route('**/api/probe/v2/material/*/status', (r) => r.fulfill({
    json: { status: (box.mats[0] || {}).status || 'decomposing' },
  }));
  await page.route('**/api/courses**', (r) => r.fulfill({ json: { courses: [] } }));
  return box;
}

/** The structural rules the two walks turned into requirements. */
async function assertFirstRunShape(page, where) {
  // ONE DARK IDENTITY BAR. professor.html carried `header.dashboard-header`
  // directly above `.su-band`, both dark navy, both saying SUMMIT / Instructor.
  //
  // ⚠ The sibling spec (instructor-screens.spec.js) counts `header.header, .su-band`
  // and therefore NEVER SAW THIS ONE -- the bespoke bar matched neither selector.
  // This counts by SHAPE instead: any full-width strip at the top of the page with
  // a dark background. That is what "a redundant nav bar" actually looks like, and
  // it cannot be dodged by renaming a class.
  const bars = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.height < 10 || r.height > 140) continue;
      if (r.width < window.innerWidth * 0.9) continue;
      if (r.top > 160) continue;
      const bg = getComputedStyle(el).backgroundColor;
      const m = bg.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
      if (!m) continue;
      // TRANSPARENT IS NOT DARK. rgba(0,0,0,0) is what an unpainted element
      // reports, and it sums to 0 -- without this guard .su-pagehead (which paints
      // nothing) counted as a second navy bar and the assertion failed on a page
      // that has exactly one.
      if (m[4] !== undefined && parseFloat(m[4]) < 0.5) continue;
      const [r8, g8, b8] = [+m[1], +m[2], +m[3]];
      if (r8 + g8 + b8 > 300) continue;                 // not a dark strip
      // Keep only the outermost: a dark bar's children inherit nothing, but a
      // wrapper painted the same colour would double-count.
      if (out.some((o) => o.el.contains(el))) continue;
      out.push({ el, sel: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '') });
    }
    return out.map((o) => o.sel);
  });
  expect(bars, `${where}: ${bars.length} dark nav bars stacked at the top, expected exactly one`).toHaveLength(1);

  // THE SIDEBAR IS GONE. Taylor, twice: "I don't want side bar to have to exist"
  // / "that useless sidebar". Checked by class AND by the ids it owned, so a
  // partial revert (markup back, CSS not) still fails.
  const sidebar = await page.evaluate(() => ({
    aside: document.querySelectorAll('.sidebar, #sidebar, .sidebar-item, #sidebar-toggle').length,
    lists: document.querySelectorAll('#sidebar-courses-list, #sidebar-probes-list').length,
  }));
  expect(sidebar, `${where}: the sidebar is back`).toEqual({ aside: 0, lists: 0 });

  // NO SAMPLE REPORT. Both links pointed at /class-gap-map.html with no
  // materialId, which renders the built-in demo. A LIVE report link always
  // carries a materialId, so the query string is what tells them apart.
  const demoLinks = await page.evaluate(() => [...document.querySelectorAll('a[href*="class-gap-map"]')]
    .map((a) => a.getAttribute('href'))
    .filter((h) => !/materialId=/.test(h)));
  expect(demoLinks, `${where}: a sample/demo report link is still on the page`).toEqual([]);

  await expectNoHorizontalOverflow(page);
}

test.describe('professor first run — zero materials', () => {
  for (const [name, vp] of [['1280x480', SHORT], ['390x620', PHONE]]) {
    test(`a professor with no probes gets the empty state, not a class dashboard (${name})`, async ({ page }) => {
      await page.setViewportSize(vp);
      await stub(page, []);
      await page.goto('/professor.html');

      // THE ONE THAT MATTERS. "I just created an account, but I immediately see
      // 'How your class is doing'" -- and, minutes later, "I don't know what a
      // probe is" / "What even is a probe?".
      await expect(page.locator('#prof-firstrun'),
        'a brand-new account must be told what a probe IS').toBeVisible();
      await expect(page.locator('#prof-firstrun')).toContainText('where their reasoning breaks');
      await expect(page.locator('#home-title')).toHaveText('Start with one lecture');
      await expect(page.locator('body'),
        'the page must not claim a class he does not have').not.toContainText('How your class is doing');
      // "Welcome back" on an account created ninety seconds ago.
      await expect(page.locator('body')).not.toContainText('Welcome back');

      // ONE create action, not a menu of them.
      await expect(page.locator('#open-new-probe')).toBeVisible();

      await assertFirstRunShape(page, `zero materials @ ${name}`);
    });
  }
});

test.describe('professor first run — with materials', () => {
  test('the probe list replaces the empty state and the last card is reachable by wheel (1280x480)', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, MANY);
    await page.goto('/professor.html');

    await expect(page.locator('#probe-m0')).toBeVisible();
    await expect(page.locator('#home-title')).toHaveText('Your probes');
    await expect(page.locator('#prof-firstrun'),
      'the what-is-a-probe block is for a first run only').toBeHidden();

    // The probe he just built has to be findable IN THE MAIN COLUMN. It used to
    // exist only in the sidebar: "in that useless sidebar I see the untitled probe
    // but I would prefer it in the main part of the screen."
    await expect(page.locator('#materials')).toContainText('Lecture 7');

    // COUNTER-EXAMPLE (proven by injection, 2026-08-28): flip .dashboard-container
    // to overflow-y:hidden and this goes red. It is the only scroller on the page,
    // so that one rule is the whole ancestor chain.
    await expectBottomReachable(page, 'body', '#probe-m6');
    await assertFirstRunShape(page, 'with materials @ 1280x480');
  });

  test('nothing runs off the side at 390x620', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stub(page, MANY);
    await page.goto('/professor.html');
    await expect(page.locator('#probe-m0')).toBeVisible();
    await assertFirstRunShape(page, 'with materials @ 390x620');
    await expectBottomReachable(page, 'body', '#probe-m6');
  });

  test('#probes still resolves to the list — the deep link every other spec uses', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, MANY);
    await page.goto('/professor.html#probes');
    await expect(page.locator('#materials')).toContainText('Lecture 1');
    await expect(page.locator('#view-home')).toBeVisible();
  });
});

test.describe('professor first run — a probe that is still building', () => {
  test('no placeholder row while decomposing, and the card appears when it lands', async ({ page }) => {
    await page.setViewportSize(SHORT);
    const box = await stub(page, [{
      materialId: 'd1', title: null, status: 'decomposing',
      reportMode: 'named_gaps', courseId: null, createdAt: new Date().toISOString(),
    }]);
    await page.goto('/professor.html');

    // Taylor's own proposal: "I would rather there not be a placeholder probe, I
    // just want to see it once it finishes."
    await expect(page.locator('#decomposing'),
      'the spinner IS the progress report and must be showing').toBeVisible();
    await expect(page.locator('.mat'),
      'a decomposing probe must not draw a placeholder card').toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Untitled probe');

    // THE HALF THAT COULD SILENTLY REGRESS. Hiding the row is only safe if the
    // watch still runs; filter before the watch and the carve is never polled, the
    // list never reloads, and the upload appears to have vanished forever.
    box.mats = [{
      materialId: 'd1', title: 'Recursion — base cases', status: 'ready',
      reportMode: 'named_gaps', courseId: null, createdAt: new Date().toISOString(),
    }];
    await expect(page.locator('#probe-d1'),
      'the card must appear on its own once the carve lands').toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#materials')).toContainText('Recursion');
    await expect(page.locator('#decomposing')).toBeHidden();
  });

  // FOUND BY THE INTENT-CHECK, not by the walk. Hiding the decomposing row made
  // the heading count a probe that is not on screen, so a professor's very first
  // upload flipped the page to "Your probes" over an empty column and took the
  // what-is-a-probe block with it -- at the exact moment he wrote "What even is a
  // probe?", which in the 2026-08-26 walk he said WHILE waiting on the decompose.
  test('the first carve keeps the explainer up and does not claim probes he cannot see', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, [{
      materialId: 'd1', title: null, status: 'decomposing',
      reportMode: 'named_gaps', courseId: null, createdAt: new Date().toISOString(),
    }]);
    await page.goto('/professor.html');

    await expect(page.locator('#prof-firstrun'),
      'the explainer must survive the wait it was written for').toBeVisible();
    await expect(page.locator('#home-title')).toHaveText('Building your first probe');
    // Not "Start with one lecture" -- he already did. The duration was "a couple of
    // minutes" until 2026-09-16, when it was corrected to the measured one: the
    // median real carve is 304s, so a professor promised two minutes was being set
    // up to read the page as broken at minute three. The number now lives in
    // TYPICAL_CARVE_WORDS and tests/unit/decompose-elapsed-copy.test.js keeps every
    // sentence that quotes it in step.
    await expect(page.locator('#home-lead')).toContainText('about five minutes');
    await expect(page.locator('body'),
      'nothing may promise a student link for a probe that does not exist yet')
      .not.toContainText('Each probe carries its own student link');
  });

  test('a failed load promises nothing', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, MANY);
    // Registered last so it wins over the stub's materials route.
    await page.route('**/api/probe/v2/materials', (r) => r.fulfill({ status: 500, json: { error: 'boom' } }));
    await page.goto('/professor.html');

    await expect(page.locator('#probe-state')).toContainText('Could not load your probes');
    await expect(page.locator('#home-lead'),
      'the lead must not describe probes the page failed to fetch').toHaveText('');
    await expect(page.locator('#prof-firstrun'),
      'a fetch failure is not a first run').toBeHidden();
  });
});

test.describe('professor first run — the course dropdown', () => {
  test('no course picker is offered while there is no way to create a course here', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, MANY);
    await page.goto('/professor.html');
    await expect(page.locator('#probe-m0')).toBeVisible();

    // "There is an option to tie it to a course, but that is weird since I didn't
    // see anywhere to create courses."
    await expect(page.locator('#materials select'),
      'the per-material course picker must be gone').toHaveCount(0);

    await page.locator('#open-new-probe').click();
    await expect(page.locator('#new-probe-modal')).toBeVisible();
    await expect(page.locator('#new-probe-form details.adv'),
      'Advanced options held only the course picker — it must not open onto nothing').toBeHidden();
    await expectNoHorizontalOverflow(page);
  });
});

/*
 * COUNTER-EXAMPLES, RUN AND SEEN RED (2026-08-28). A layout test that has never
 * failed is decoration, so each of these was injected into public/professor.html,
 * the suite was run, the named test went red, and the injection was reverted.
 *
 *  1. `.dashboard-container` overflow-y flipped from `auto` to `hidden`
 *       -> "the probe list replaces the empty state and the last card is reachable
 *          by wheel" FAILS: cannot wheel to #probe-m6.
 *       This is the injection that proves the wheel assertion is doing work.
 *       .dashboard-container is now the ONLY scroller on the page (body is a
 *       100vh flex column with overflow:hidden and .dashboard-body went with the
 *       sidebar), so this is the whole chain in one rule.
 *
 *       ALSO TRIED AND IT STAYED GREEN: deleting `min-height: 0` from the same
 *       rule. The page still scrolled, so that property is defensive, not tested.
 *       Recorded here rather than dropped, so nobody re-derives it.
 *
 *  2. `.su-firstrun[hidden] { display: none; }` deleted
 *       -> "the probe list replaces the empty state..." FAILS: #prof-firstrun is
 *          visible on an account that has seven probes. (summit-ui.css sets
 *          display:flex, which beats the UA's [hidden] rule -- the same trap the
 *          page already documents for .modal-content label[hidden].)
 *
 *  3. `setHomeHeading` reverted to the fixed string 'How your class is doing'
 *       -> both zero-material tests FAIL on the not-toContainText assertion.
 *
 *  4. The `.filter((m) => m.status !== 'decomposing')` removed from loadMaterials
 *       -> "no placeholder row while decomposing" FAILS: .mat count is 1 and the
 *          body contains "Untitled probe".
 *
 *  5. The filter moved BEFORE the watch loop (`all` -> `visible` on the last line
 *     of loadMaterials)
 *       -> "no placeholder row while decomposing" FAILS on the second half: the
 *          card never appears, because nothing is polling. This is the regression
 *          the second half of that test exists for.
 *
 *  6. `header.dashboard-header` restored above the band
 *       -> every assertFirstRunShape call FAILS: 2 dark nav bars.
 *
 *  7. `setHomeHeading(visible.length, ...)` reverted to `setHomeHeading(all.length)`
 *       -> "the first carve keeps the explainer up" FAILS. Found by the
 *          intent-check, not by the walk.
 *
 *  8. `clearHomeHeading()` dropped from the !res.ok branch
 *       -> "a failed load promises nothing" FAILS: the lead still describes probes
 *          the page could not fetch.
 *
 * WHAT THIS SPEC DOES NOT COVER, stated so it is not mistaken for coverage:
 *   * A material stranded at 'decomposing' by a restart. It renders nothing here,
 *     where it used to render a card. That window is bounded by server.js's
 *     stranded-decompose sweep (20-min cutoff, re-run every 5 min) flipping it to
 *     'failed', at which point its card returns with Try again -- so ~25 min, self-
 *     healing, on a single instance. NOT exercised by this spec; it lives on the
 *     server.
 *   * Anything about courses. COURSES_ENABLED is false, so the pickers are absent
 *     and the Courses screen is only reachable from the menu.
 *
 * THE HONEST FLOOR. This catches reachability, horizontal overflow, and the
 * presence/absence of specific structures. It does NOT catch "it looks wrong" --
 * spacing, alignment, rhythm, whether the copy reads like a product a professor
 * would trust. That still needs Taylor's eyes.
 */
