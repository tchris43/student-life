// @covers C4, P5 (seeded from risk_register.md — claim not yet confirmed by a human)
// THE CLASS'S MISCONCEPTIONS, ON THE GAP MAP (walk 2026-08-26, blocker 7).
//
// Taylor, walking the pilot: "It is cool to see these principles, but it would
// also be helpful to actually see the specific misconceptions that the class has
// if they opt in to share."
//
// WHY A BROWSER AND NOT A DIFF. Two reasons, and only one of them is layout.
//
//  1. CLAUDE.md's layout rule: this adds a full-width block BETWEEN rows of a
//     3-column grid whose columns are set by CSS vars and re-templated under a
//     700px media query. Whether the page still scrolls to its bottom, and
//     whether it now runs off the side on a phone, is something the browser
//     COMPUTES. Short viewports only — a tall one hides overflow by definition.
//
//  2. THE CONSENT HALF, which matters more. lib/probe-v2.js withholds the
//     learner's verbatim quote from the payload, and the unit tests pin that.
//     These tests pin the OTHER end: that nothing on the rendered page shows a
//     quote even when one is present in the response. A future edit that "helpfully"
//     reads a richer field would pass every unit test and still put a student's
//     own words on their professor's screen.
//
// Run: npx playwright test tests/browser/class-misconceptions.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable } = require('./helpers/scroll.js');

// The verbatim string that must NEVER reach the page. It is planted in the stub
// response on fields the shaper does not emit, so if the frontend ever starts
// reading raw cards the tests below go red immediately.
const VERBATIM = 'i just did the same work over and over again lol';

const CONCEPTS = [
  { principleId: 'p1', label: 'The memo key must identify the state', meanScore: 31, n: 6 },
  { principleId: 'p2', label: 'Recursion as a tree of subproblems', meanScore: 48, n: 4 },
  { principleId: 'p3', label: 'Base cases as a general rule', meanScore: 84, n: 4 },
];

const REPORT = {
  mode: 'aggregate_gaps',
  // SIX completers — the response must clear MIN_MISCONCEPTION_CLASS_SIZE or the
  // server would have withheld the whole block (see the withheld test at the end).
  roster: Array.from({ length: 6 }, (_, i) => ({ sessionId: 's' + i, name: 'Anonymous', status: 'completed' })),
  aggregate: CONCEPTS,
  misconceptionFloor: 2,
  misconceptions: [
    {
      principleId: 'p1',
      label: 'The memo key must identify the state',
      studentCount: 3,
      beliefs: [
        'One index is enough to key the memo',
        'Repeated work alone triggers DP',
      ],
      // NOT emitted by the real shaper — planted to prove the page ignores it.
      quote: VERBATIM,
      explanation: 'You said "' + VERBATIM + '" and that is not enough.',
    },
    {
      principleId: 'p2',
      label: 'Recursion as a tree of subproblems',
      studentCount: 2,
      beliefs: ['Recursive Fibonacci is O(n)'],
    },
    // p3 is deliberately absent — most students held it, so nothing is reported.
  ],
};

async function stub(page, report = REPORT) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u", email: "prof@example.edu" } } } }) } }) };',
  }));
  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (u.includes('/reports')) return r.fulfill({ json: report });
    if (u.includes('/me/role')) return r.fulfill({ json: { instructor: true } });
    return r.fulfill({ json: {} });
  });
}

const open = async (page) => {
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('.belief-block').first()).toBeVisible();
};

test.describe('class gap map — the class\'s misconceptions', () => {
  test('the beliefs render under the concept they belong to', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    await expect(page.locator('.belief-block')).toHaveCount(2);
    const first = page.locator('.belief-block').first();
    await expect(first).toContainText('One index is enough to key the memo');
    await expect(first).toContainText('Repeated work alone triggers DP');
    // The count is STUDENTS, not beliefs — 3 students, 2 beliefs listed.
    await expect(first).toContainText('3 students missed this concept');
    await expect(first).toContainText('shown without names');
  });

  // THE CONSENT ASSERTION. The response above CARRIES the verbatim quote on
  // fields the shaper never emits; the page must render none of it.
  // Counter-example (proven red by running it, 2026-08-26): change renderBeliefs
  // to append `m.quote` alongside the beliefs → this test fails.
  test('NO verbatim learner text reaches the page, even when the payload has it', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    const body = await page.evaluate(() => document.body.innerText);
    expect(body, 'a learner\'s own words must never render at an anonymous rung')
      .not.toContain(VERBATIM);
    expect(body, 'nor the second-person belief written for the learner').not.toContain('You said');
  });

  // A concept nobody misconceived must show no block at all — not an empty one.
  // An empty "What students got wrong here" heading under a concept the class
  // HELD is a false claim about the class.
  test('a concept below the reporting floor renders no block', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);

    const labelsWithBeliefs = await page.evaluate(() =>
      [...document.querySelectorAll('.belief-block')].map((b) => {
        // walk back to the concept row this block sits under
        let el = b.previousElementSibling;
        while (el && !el.classList.contains('cmap-row')) el = el.previousElementSibling;
        return el ? el.querySelector('.cmap-name .t').textContent : null;
      }));
    expect(labelsWithBeliefs).toEqual([
      'The memo key must identify the state',
      'Recursion as a tree of subproblems',
    ]);
    expect(labelsWithBeliefs).not.toContain('Base cases as a general rule');
  });

  // The flag is off by default, so the field is simply absent from the response.
  // The page must render exactly as it did before blocker 7.
  test('no misconceptions field (flag off) → the map renders unchanged', async ({ page }) => {
    await page.setViewportSize(SHORT);
    const { misconceptions, misconceptionFloor, ...dark } = REPORT;
    await stub(page, dark);
    await page.goto('/class-gap-map.html?materialId=m1');
    await expect(page.locator('.cmap-row').first()).toBeVisible();
    await expect(page.locator('.belief-block')).toHaveCount(0);
  });

  // ---- LAYOUT: the browser computes this, CSS cannot settle it ----

  test('SHORT viewport: the bottom of the map is reachable by WHEEL', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page);
    await open(page);
    await expectBottomReachable(page, 'body', '#concepts > div:last-child');
  });

  test('PHONE viewport: reachable, and the page does not run off the side', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stub(page);
    await open(page);

    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'the belief block must not widen the page sideways').toBeLessThanOrEqual(1);

    await expectBottomReachable(page, 'body', '#concepts > div:last-child');
  });

  // ---- THE COHORT GATE, on the page ----
  //
  // The server withholds the block below MIN_MISCONCEPTION_CLASS_SIZE and says so.
  // The page must SAY WHY. An empty beliefs section on a class too small to
  // anonymise reads as a broken feature and sends a professor hunting a bug that is
  // not there — the same failure the "nobody opted in yet" branch already avoids.
  // Counter-example (proven red 2026-08-26): delete the withheld branch in
  // renderLive → red.
  test('a class too small to anonymise gets an explanation, not silence', async ({ page }) => {
    await page.setViewportSize(SHORT);
    await stub(page, {
      ...REPORT,
      roster: [
        { sessionId: 'a', name: 'Anonymous', status: 'completed' },
        { sessionId: 'b', name: 'Anonymous', status: 'completed' },
      ],
      misconceptions: [],
      misconceptionsWithheld: { reason: 'cohort_too_small', need: 5, have: 2 },
    });
    await page.goto('/class-gap-map.html?materialId=m1');
    await expect(page.locator('.belief-withheld')).toBeVisible();
    await expect(page.locator('.belief-withheld')).toContainText('5 have shared');
    await expect(page.locator('.belief-withheld')).toContainText('2 so far');
    await expect(page.locator('.belief-block')).toHaveCount(0);

    // The concept map itself is UNAFFECTED — F8, no small-class suppression of scores.
    await expect(page.locator('.cmap-row').first()).toBeVisible();
  });
});
