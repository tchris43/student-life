// A REPORT WITH NO WRONG BELIEF IS STILL A REPORT.
//
// Walk 2026-08-26, blocker 4 — "non-deterministic report quality". Taylor: Run A
// fell back to belief-only prose, no card UI, no problems; Run B on the IDENTICAL
// material got the real card UI. Same material, so it was never about catalog
// coverage.
//
// THE ACTUAL CAUSE, read out of the database on 2026-08-28 rather than the code:
//
//   probe-v2-c60497da (the 08-27 walk)   9 cards, EVERY ONE kind 'gap'   -> prose
//   probe-v2-35f71630                    12 cards, gap/held/no_belief/unprobed -> prose
//   probe-v2-4322be6e                    6 misconceptions, ZERO problems -> card UI
//
// renderReport branched on `cards.filter(kind === 'misconception').length`, so a
// scan where the Scorer found no WRONG BELIEF -- only absences, declines and held
// principles -- threw away nine to twelve perfectly good cards and printed prose.
// The practice problem was never the trigger: 4322be6e proves a misconception card
// with no catalog problem already rendered, reading "No problem authored yet".
//
// Taylor ruled 2026-08-28 (fork 1): render the arrival screen whenever there are
// ANY cards, and hide the "Walk me through them" stepper button when there are no
// notes to step through. A button onto an empty stepper is worse than no button.
//
// Run: npx playwright test tests/browser/report-no-misconception.spec.js
const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable } = require('./helpers/scroll');

// Shaped after probe-v2-c60497da: nine principles, every one an absence. This is
// what a real scan of material the learner simply did not engage with looks like.
// PRODUCTION SHAPE, copied off probe-v2-c60497da rather than invented: a real
// `kind:'gap'` card carries NO `label` and `principle: null`. An earlier version of
// this fixture gave every card a nice label, which quietly exercised `c.label` and
// never the path the real report takes — so the map looked good in the test and
// would have rendered "P1".."P9" for Taylor. Names have to come from the prose.
const GAPS_ONLY = Array.from({ length: 9 }, (_, i) => ({
  kind: 'gap',
  principle_id: 'P' + (i + 1),
  principle: null,
  belief: null,
  explanation: null,
  connection: null,
  problem: null,
  score: [60, 72, 35, 55, 40, 50, 55, 60, 20][i],
  match_status: 'absence',
}));

// The name-bearing report format parseStudentReport CAN read. Used to prove the
// map picks names up out of the prose when the cards carry none.
const NAMED_REPORT = [
  '**P1 — Base case**', 'Nothing produced.', '',
  '**P2 — Merge remainder**', 'Nothing produced.', '',
  '**P3 — Recursive structure**', 'Nothing produced.', '',
  '**P4 — Merge loop**', 'Nothing produced.', '',
  '**P5 — Divide step**', 'Nothing produced.', '',
  '**P6 — Recursion depth**', 'Nothing produced.', '',
  '**P7 — Stability**', 'Nothing produced.', '',
  '**P8 — Space cost**', 'Nothing produced.', '',
  '**P9 — Worst case**', 'Nothing produced.', '',
  '**Advice for closing the gaps:** Start with the base case.',
].join('\n');

// A misconception the catalog has no problem for. This case ALREADY worked before
// the fix (session 4322be6e) -- it is pinned here as a characterisation test so the
// fix cannot quietly take it away while solving the other one.
const MISCONCEPTION_NO_PROBLEM = [
  {
    kind: 'misconception',
    principle_id: 'P7',
    label: 'Deadlock from holding a lock while spinning',
    principle: 'Lock discipline',
    belief: 'You said the sender can spin in place until the buffer drains.',
    explanation: 'The sender holds the lock while it spins, so no receiver can ever drain it.',
    quote: 'it just waits until there is room',
    quote_turn: 1,
    score: 41,
    connection: 'It predicts progress where the system deadlocks on the first full buffer.',
    match_status: 'matched',
    // No `problem` key at all -- the catalog had nothing for this concept.
  },
  { kind: 'gap', principle_id: 'P9', label: 'Global lock ordering', principle: 'Concurrency', score: 22, match_status: 'absence' },
];

const BASE = {
  status: 'ready',
  studentReport: '# What surfaced\n\nProse that must NOT be what the learner lands on.',
  transfer: { title: 'CS452 concurrency' },
  principleGaps: [], gapClasses: [], lectureScore: 34,
};

async function openWith(page, cards, studentReport) {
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
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({
    json: { ...BASE, cards, ...(studentReport ? { studentReport } : {}) },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({
    json: { turns: [{ role: 'user', content: 'it just waits until there is room', id: 1 }] },
  }));
  await page.goto('/probe.html?sessionId=s1');
}

for (const [name, vp] of [['SHORT', SHORT], ['PHONE', PHONE]]) {
  test.describe(`no-misconception report @ ${name}`, () => {
    test.use({ viewport: vp });

    test('renders the card UI, not prose', async ({ page }) => {
      await openWith(page, GAPS_ONLY);
      await expect(page.locator('#report .arr'),
        'a scan with nine gap cards fell back to prose and threw all nine away')
        .toBeVisible({ timeout: 10_000 });
      // Every principle is on the map, by name.
      await expect(page.locator('#report .a-row')).toHaveCount(GAPS_ONLY.length);
      // The fixture carries no labels, because real gap cards carry none — so the
      // names come from the prose or fall back to the id. Assert the ROWS, and
      // assert the names separately in the prose-names test below.
      await expect(page.locator('#report .a-map')).toContainText('P9');
      // The Scorer's raw markdown heading is NOT what they are reading.
      await expect(page.locator('#report > h1')).toHaveCount(0);
    });

    test('offers no way into an empty stepper', async ({ page }) => {
      await openWith(page, GAPS_ONLY);
      await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('#arrGo'),
        'the "Walk me through them" button is on screen with no notes behind it')
        .toHaveCount(0);
      // ...nor a row that pretends to jump somewhere.
      await expect(page.locator('#report .a-row.jump')).toHaveCount(0);
      // And it must not claim beliefs are doing damage when none were found.
      await expect(page.locator('#report')).not.toContainText(/things? to check|beliefs? (is|are) doing the damage/i);
    });

    test('the whole report is still reachable', async ({ page }) => {
      await openWith(page, GAPS_ONLY);
      await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
      await expectBottomReachable(page, '#resultScreen', '#emailCta');
    });

    // CHARACTERISATION (this already worked -- session 4322be6e). Counter-example:
    // reinstating a `notes.length &&`-style guard that also required c.problem would
    // redden this. Pinned so the fix above cannot take it away.
    test('a misconception with no catalog problem still gets its card and its stepper', async ({ page }) => {
      await openWith(page, MISCONCEPTION_NO_PROBLEM);
      await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
      // One note exists, so the way in is offered.
      await expect(page.locator('#arrGo')).toBeVisible();
      await page.locator('#arrGo').click();
      await expect(page.locator('#report .rep')).toBeVisible();
      await expect(page.locator('#report')).toContainText('holds the lock while it spins');
      // The missing problem is a state INSIDE the card, not a reason to hide it,
      // and it never invents one.
      await expect(page.locator('#report')).toContainText('No problem authored yet');
    });
  });
}

// THE FALLBACK STILL HAS A JOB — but it is NOT the legacy sessions.
//
// The first version of this test asserted that the four pre-`kind` sessions kept
// their prose because their cards had no principle_id. Queried 2026-08-28: FALSE.
// Every card in probe-v2-f67dd65b / 98d2824f / ae8994b0 / 6b802f26 carries a
// principle_id AND a real `principle` name, so they render the map like anything
// else — and lose nothing, because the write-up rides below it. The fallback now
// fires only for a card set that genuinely cannot draw a map.
test('cards that draw no map row still fall back to prose', async ({ page }) => {
  await openWith(page, [
    { belief: 'A card with no principle_id at all.', score: 40 },
    { belief: 'Another one.', score: 55 },
  ]);
  await expect(page.locator('#report')).toContainText('What surfaced', { timeout: 10_000 });
  await expect(page.locator('#report .arr'),
    'an arrival screen was rendered with nothing to put on its map').toHaveCount(0);
  // ...and it fell back, rather than CRASHING into it. renderReport's catch branch
  // also prints md with no .arr, so without this the test is green on a thrown
  // arrBuild — the same shape of bug as the fallback that started all this.
  await expect(page.locator('#report .mc-err'),
    'the report did not fall back, it threw').toHaveCount(0);
});

// A REAL LEGACY CARD SET (pre-`kind`, with principle names) gets the map.
test('a pre-kind legacy card set renders the map, and keeps its write-up', async ({ page }) => {
  await openWith(page, [
    { principle_id: 'P1', principle: 'Recognizing recursive problem structure', score: 72, problem: null, match_status: 'no_coverage' },
    { principle_id: 'P2', principle: 'Base case', score: 55, problem: null, match_status: 'no_coverage' },
  ]);
  await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#report')).toContainText('Recognizing recursive problem structure');
  await expect(page.locator('#arrGo')).toHaveCount(0);
  await expect(page.locator('#report .a-prose')).toBeVisible();
});

// NAMES. A gap card carries none, so without a fallback the map reads "P1".."P9" —
// which is what Taylor's own session would have shown.
test('the map takes principle names from the prose when the cards carry none', async ({ page }) => {
  await openWith(page, GAPS_ONLY, NAMED_REPORT);
  await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#report .a-map')).toContainText('Base case');
  await expect(page.locator('#report .a-map')).toContainText('Worst case');
});

// THE OTHER NAME SHAPE, and the one that actually matters: this is what the Scorer
// wrote on probe-v2-c60497da. parseStudentReport does NOT match it, so without a
// second pattern the map rendered "P1".."P9" — screenshotted, on Taylor's own
// session, after the first fix was called done.
test('the map reads names out of the inline "Name (P2):" shape too', async ({ page }) => {
  const REAL = [
    '**Placement scan complete.**', '',
    '- **Base case (P2):** You produced this cleanly and unprompted.',
    '- **Merge remainder (P4, partial):** You gave the right intuition.',
    '- **Divide step (P3):** Never produced.',
  ].join('\n');
  await openWith(page, GAPS_ONLY, REAL);
  await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
  const map = page.locator('#report .a-map');
  await expect(map).toContainText('Base case');
  await expect(map, 'the ", partial" variant was not handled').toContainText('Merge remainder');
  await expect(map).toContainText('Divide step');
  // A principle the prose never names still falls back to its id rather than blank.
  await expect(map).toContainText('P9');
});

// NOTHING THE LEARNER HAD MAY BE LOST. probe-v2-c60497da's report is written as
// "**Base case (P2):** ..." prose, which parseStudentReport does NOT match — so
// parsed.principles and parsed.advice are both empty and the map alone would be
// nine rows and nothing else. The full write-up has to survive.
test('with no stepper, the full write-up rides below the map', async ({ page }) => {
  const REAL_SHAPE = [
    '**Placement scan complete.**', '',
    '**What you clearly have:**', '',
    '- **Base case (P2):** You produced this cleanly and unprompted.',
    '- **Merge remainder (P4, partial):** You gave the right intuition.',
    '', '```c', 'void merge(int *a, int lo, int mid, int hi) { int i = lo, j = mid, k = 0; while (i < mid && j < hi) tmp[k++] = (a[i] <= a[j]) ? a[i++] : a[j++]; }', '```',
  ].join('\n');
  await openWith(page, GAPS_ONLY, REAL_SHAPE);
  await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
  const prose = page.locator('#report .a-prose');
  await expect(prose, 'the map replaced the write-up instead of leading it').toBeVisible();
  await expect(prose).toContainText('You produced this cleanly and unprompted');
  // And it is not clipped — it is the same markdown as the fallback view.
  const m = await page.locator('#resultScreen').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  expect(m.sw, 'the write-up drags the screen sideways').toBeLessThanOrEqual(m.cw + 1);
  // The write-up is the SAME markdown as the fallback view, so it carries the same
  // fenced code blocks. Its <pre> has to scroll ITSELF, or the clipping bug just
  // moved to a new home.
  const pre = await page.locator('#report .a-prose pre').first()
    .evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, ox: getComputedStyle(e).overflowX }));
  expect(pre.sw, 'fixture code block is not wide enough to test anything').toBeGreaterThan(pre.cw + 1);
  expect(pre.ox, 'the write-up code block is wider than its box and does not scroll')
    .toMatch(/auto|scroll/);
});
