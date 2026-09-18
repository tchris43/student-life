// @covers P4 (seeded from risk_register.md — claim not yet confirmed by a human)
// REPORT OUTCOMES — the report must say what actually happened.
//
// Walk 2026-08-26, blockers 3 and 5. Taylor, reading his own finished report:
//   "wait why does it say 4 nothing produced?"
//   "it says nothing produced for memoized runtime but I did"
//   "why was 1 not probed?"
//
// He HAD produced. Four rows on session probe-v2-6fc4ccd3 said otherwise, because
// two opposite outcomes shared one card kind and probe.html rendered both with the
// same three words. This file pins the words, in a real browser, at a viewport
// short enough that the panel it lives in genuinely overflows.
//
// Run: npx playwright test tests/browser/report-outcomes.spec.js
const { test, expect } = require('@playwright/test');
const { SHORT, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll');

// One card of every kind the report can receive. The names below are what a
// learner reads, so they are asserted verbatim.
const CARDS = [
  {
    kind: 'misconception',
    principle_id: 'P2',
    label: 'Recursion branches two ways',
    principle: 'Recursion tree analysis',
    belief: 'You said the staircase recursion is O(2^n) because each step has 2 options.',
    explanation: 'You already listed three hop sizes yourself, so each call spawns three children.',
    quote: 'well it would be O(2^n)',
    quote_turn: 1,
    score: 52,
    problem: { id: 'LC509', title: 'Fibonacci Number', url: 'https://example.test/lc509' },
    connection: 'It will predict 25 calls where the recursion makes 242,785.',
    match_status: 'matched',
  },
  // THE ONE THIS FILE EXISTS FOR. The matcher found nothing false to correct --
  // and now says WHICH of the three declines it was (Taylor, 2026-08-26).
  {
    kind: 'no_belief',
    decline_reason: 'had_it',
    principle_id: 'P7',
    label: 'Memoized runtime O(n)',
    principle: 'Memoized runtime O(n)',
    score: 62,
    scorer_note: 'Correct answer stated. Reasoning stopped short of the node count.',
    match_status: 'no_misconception',
  },
  {
    kind: 'no_belief',
    decline_reason: 'answer_only',
    principle_id: 'P3',
    label: 'Binary search halving',
    principle: 'Binary search halving',
    score: 58,
    scorer_note: 'Correct O(log n) stated. Halving derivation not produced.',
    match_status: 'no_misconception',
  },
  {
    kind: 'no_belief',
    decline_reason: 'never_reached',
    principle_id: 'P5',
    label: 'Triple Step recurrence',
    principle: 'Triple Step recurrence',
    score: 30,
    scorer_note: 'Never got to it.',
    match_status: 'no_misconception',
  },
  // NO reason at all -- the fail-soft row. It must read the bare phrase that
  // shipped on 2026-08-26, never blank and never a guessed word.
  {
    kind: 'no_belief',
    principle_id: 'P6',
    label: 'Top-down DP',
    principle: 'Top-down DP',
    score: 68,
    scorer_note: 'Described at the conclusion level.',
    match_status: 'no_misconception',
  },
  // The genuine blank — the Scorer recorded that nothing was said.
  {
    kind: 'gap',
    principle_id: 'P10',
    label: 'Binary search halving',
    principle: 'Binary search halving',
    score: 20,
    scorer_note: 'No production. Could not name it.',
    match_status: 'absence',
  },
  { kind: 'held', principle_id: 'P8', label: 'Bottom-up DP', principle: 'Bottom-up DP', score: 78 },
  { kind: 'unprobed', principle_id: 'P11', label: 'Half-and-half approach', principle: 'Half-and-half approach' },
];

const RESULT = {
  status: 'ready',
  studentReport: 'A prose fallback that should not be used.',
  cards: CARDS,
  transfer: { title: 'DFS with memoization' },
  principleGaps: [], gapClasses: [], lectureScore: 68,
};
const TRANSCRIPT = {
  turns: Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: `Turn ${i + 1}. ${'Substantive back and forth about the material. '.repeat(4)}`,
  })),
};

async function openReport(page, cards) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({
    json: cards ? { ...RESULT, cards } : RESULT,
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: TRANSCRIPT }));
  await page.goto('/probe.html?sessionId=s1');
}

/** The arrival screen is what loads first; the stepper is behind its button. */
async function enterStepper(page) {
  await expect(page.locator('#arrGo')).toBeVisible();
  await page.locator('#arrGo').click();
  await expect(page.locator('.rep')).toBeVisible();
  await page.locator('.rep .tab[data-panel="gaps"]').click();
}

// ── BLOCKER 3 ────────────────────────────────────────────────────────────────
// Counter-example, proven by injection before this landed: in repBuild, fold
// `noBelief` back into `gapsOnly`. The "No wrong belief" tile disappears, the
// "Nothing produced" tile reads 2, and both assertions below fail.
test('a matcher decline reads "no wrong belief", not "nothing produced"', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  await enterStepper(page);

  const stat = (label) => page.locator('.rep .stat', { has: page.locator(`.k:text-is("${label}")`) });

  await expect(stat('No wrong belief').locator('.n')).toHaveText('4');
  await expect(stat('Nothing produced').locator('.n')).toHaveText('1');
  await expect(stat('Not probed').locator('.n')).toHaveText('1');

  // The chips are the sentence-level version of the same claim.
  await expect(page.locator('.rep .chip', { hasText: 'Memoized runtime O(n)' }))
    .not.toContainText('nothing produced');
  await expect(page.locator('.rep .chip', { hasText: 'Bottom-up DP' }))
    .not.toContainText('nothing produced');
  // The one genuine blank still says so.
  await expect(page.locator('.rep .chip', { hasText: 'Binary search halving' }).first())
    .toBeVisible();
});

// WHICH DECLINE (Taylor, 2026-08-26): "I would rather know if it is because it was
// not probed or because I was correct." Three buckets, ruled -- two would force
// "produced the answer but not the reasoning" into "you had it".
//
// COUNTER-EXAMPLE (proven red before this landed): point every chip back at the
// bare 'no wrong belief' string and the first three assertions fail.
//
// THIS TESTS THE RENDERER, NOT PRODUCTION. In prod the reason is DARK --
// DECLINE_REASON_ENABLED is off, because the replay over the two real walk
// sessions came back 5 of 6 wrong (experiments/misconception/replay_decline_reason.js).
// Every live card therefore carries no reason and takes the fallback row below,
// which is exactly what the last assertion pins.
test('each decline says WHICH of the three it was, and a missing one falls back', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  await enterStepper(page);

  const chip = (name) => page.locator('.rep .chip', { hasText: name }).first();

  await expect(chip('Memoized runtime O(n)')).toContainText('you had it');
  await expect(chip('Binary search halving')).toContainText('answer, not the reasoning');
  await expect(chip('Triple Step recurrence')).toContainText('never came up');

  // No reason on the card => the wording that shipped on 2026-08-26, not a blank
  // and not a guess. This is the row that keeps a model omission cheap.
  await expect(chip('Top-down DP')).toContainText('no wrong belief');
  await expect(chip('Top-down DP')).not.toContainText('undefined');

  // The tile still counts all four together -- one number, the reason on the chip.
  const stat = (label) => page.locator('.rep .stat', { has: page.locator(`.k:text-is("${label}")`) });
  await expect(stat('No wrong belief').locator('.n')).toHaveText('4');
});

// The tile is suppressed rather than rendered as a zero — a fourth number that
// always reads 0 is a number the learner has to decide to ignore.
// Counter-example: render the tile unconditionally and this finds it.
test('with no genuine blank, the "Nothing produced" tile is absent, not zero', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page, CARDS.filter((c) => c.kind !== 'gap'));
  await enterStepper(page);

  await expect(page.locator('.rep .stat .k', { hasText: 'No wrong belief' })).toBeVisible();
  await expect(page.locator('.rep .stat .k', { hasText: 'Nothing produced' })).toHaveCount(0);
});

// ── BLOCKER 5 ────────────────────────────────────────────────────────────────
// Not probing everything is the DESIGN — a scan asks a set number of questions.
// The defect was that neither surface said so, which is why Taylor asked.
// Counter-example: delete the `.cov` paragraph from repBuild and this fails.
test('the report explains WHY a concept went unprobed, on both surfaces', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);

  // Arrival screen first — its foot already existed and now carries the reason.
  await expect(page.locator('.arr .a-foot')).toContainText('A probe samples');
  await expect(page.locator('.arr .a-foot')).toContainText('never came up');

  await enterStepper(page);
  await expect(page.locator('.rep .cov')).toContainText('A probe samples');
  await expect(page.locator('.rep .cov')).toContainText('a blank there isn’t a zero');
});

// ── the layout half ──────────────────────────────────────────────────────────
// The coverage paragraph was ADDED to a panel inside .rep, which is a fixed
// full-viewport layout. Per CLAUDE.md, a layout claim needs a browser at a short
// viewport, driven by wheel — `overflow:hidden` accepts scrollTop but blocks the
// wheel, so scrollIntoView would pass on a page no human can scroll.
// Counter-example: set `.rep .panels{overflow:hidden}` and this goes red.
test('the gaps panel still reaches its bottom by wheel at a short viewport', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await openReport(page);
  await enterStepper(page);

  await expectBottomReachable(page, '.rep .panel[data-panel="gaps"]', '.rep .cov');
  await expectNoHorizontalOverflow(page);
});
