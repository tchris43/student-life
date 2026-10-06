// EVERY PROBE SCREEN, AT ONE VIEWPORT.
//
// WHY THIS EXISTS (2026-08-21). Three layout regressions shipped in two days, and
// all three had the same shape: a SHARED rule changed under a page nobody opened.
// `.card` is used by the boot, start and result screens — a full-bleed change was
// checked on the start screen only, and the result screen went out as an 800px
// block pinned to the left edge with dead grey beside it. Taylor found each one by
// looking; the suite was green every time.
//
// So this walks the whole probe: boot, start, session, the closing problem,
// scoring, incomplete, and the finished report. It asserts the few invariants that
// actually keep breaking, and it writes a screenshot of each screen so a human
// sweep takes ten seconds instead of seven manual sessions.
//
// THE VIEWPORT IS DELIBERATE. 1297x530 is Taylor's own window — wide enough to
// take every desktop branch, short enough that height bugs surface. A tall
// viewport hides this entire class of bug, which is why they all shipped.
//
// WHERE THE SCREENSHOTS GO, AND WHY NOT qa-reports/<date>/ (fixed 2026-09-09).
// This spec runs on EVERY deploy-gate run, not just on a deliberate QA pass, so
// it must not write into a dated qa-reports folder: that folder is a RECORD of
// what the product looked like on its date. This spec pointed at
// qa-reports/2026-08-21/screens/ and had been quietly overwriting August's record
// with today's rendering ever since — every gate run left seven modified PNGs in
// the tree, which is how it was noticed. Shots now land in test-results/ (already
// gitignored) and the dated folders stay immutable. A real QA pass still follows
// the CLAUDE.md convention: copy the shots you want to keep into
// qa-reports/<today>/ deliberately.
//
// Run: npx playwright test tests/browser/probe-screens.spec.js

const { test, expect } = require('@playwright/test');
// The stubbed student is signed in but has no probe on file. Without this the real
// /my-session answers 401 to the stub token, and since the 2026-10-06 review a 401
// (server refused the login) shows the signed-out card instead of the start screen.
// A spec that stubs my-session itself registers later, and the later route wins.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
});
const { beginNamed } = require('./helpers/probe-start.js');
const path = require('path');

const VP = { width: 1297, height: 530 };
const SHOTS = path.join(__dirname, '../../test-results/screens');

const sse = (events) => ({
  status: 200,
  contentType: 'text/event-stream',
  body: events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
});

const CARDS = [
  {
    kind: 'misconception', principle_id: 'P4', principle: 'The memo key must identify the state',
    label: 'One index is enough to key the memo',
    belief: 'You said the position alone is enough to look the answer up.',
    quote: 'I\'d memo on i', quote_turn: 't3',
    explanation: 'Position is only the whole state when nothing else changes the answer. '
      + 'The moment a budget or a direction matters, two different situations collide on one key.',
    problem: { id: 'LC62', title: 'Unique Paths', url: 'https://leetcode.com/problems/unique-paths/' },
    connection: 'Say how many states there are before writing it.',
    match_status: 'matched', score: 28,
  },
  { kind: 'held', principle_id: 'P1', label: 'Recursion as a tree of subproblems', score: 82 },
  { kind: 'unprobed', principle_id: 'P8', label: 'Memoization on graphs with cycles', score: null },
];

const READY = {
  status: 'ready',
  studentReport: '**Probe Results — DFS with Memoization**\n\n**Advice for closing the gaps:**\n'
    + 'Fix the memo key first; it is the one that makes the others readable.',
  principleGaps: [
    { principle_id: 'P4', score: 28, name: 'The memo key must identify the state' },
    { principle_id: 'P1', score: 82, name: 'Recursion as a tree of subproblems' },
  ],
  gapClasses: null, cards: CARDS, transfer: null, lectureScore: 58,
  headline: 'You can build the recursion. You can\'t yet say what the memo is keyed on.',
  projectId: null, shareMode: 'named_gaps',
};

/** Everything the page talks to, stubbed. `chat` and `result` vary per screen. */
async function stub(page, { chat, result } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: { ok: true, sessionId: 's1', disclosure: { mode: 'named_gaps', notice: 'Your instructor will see which ideas you found hardest.' } },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({
    json: { turns: [
      { id: 't1', role: 'assistant', content: 'Walk me through how you would count the ways.' },
      { id: 't3', role: 'user', content: 'I\'d memo on i — that is the position I am at.' },
    ] },
  }));
  if (result) await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: result }));
  if (chat) await page.route('**/api/chat', (r) => r.fulfill(sse(chat)));
}

/**
 * The invariants that keep breaking. Deliberately few: this is a sweep, not a
 * pixel test, and an assertion nobody can act on is noise.
 */
async function assertSane(page, screen) {
  // 1. Nothing may push the page sideways.
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${screen}: the page scrolls sideways`).toBeLessThanOrEqual(1);

  // 2. THE REGRESSION THIS FILE EXISTS FOR. A content region that is capped but
  // not centred leaves dead space against one edge. Either fill the width or be
  // centred in it — an 800px block pinned left is the thing Taylor saw.
  const bad = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    // .arr is on this list because the FIRST run of this sweep caught it capped
    // at 70ch by a prose rule meant for the markdown fallback. A layout that is
    // not prose must not inherit a reading measure.
    document.querySelectorAll('.screen:not([style*="display: none"]) > .card, .su-cell, '
      + '.gapmap-card, .arr, .arr .a-map, .rep .shell-inner')
      .forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 20) return;          // hidden / collapsed
        const gapRight = vw - (r.x + r.width);
        // Off-centre by more than 80px while leaving a big gap on one side.
        if (gapRight > 120 && r.x < 40) out.push(el.className + ' x=' + Math.round(r.x)
          + ' w=' + Math.round(r.width) + ' gapRight=' + Math.round(gapRight));
      });
    return out;
  });
  expect(bad, `${screen}: a region is capped but anchored left, leaving dead space`).toEqual([]);
}

async function shoot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

test.beforeEach(async ({ page }) => { await page.setViewportSize(VP); });

test('screen: start', async ({ page }) => {
  await stub(page);
  await page.goto('/probe.html?materialId=m1');
  await expect(page.locator('#beginBtn')).toBeVisible();
  await assertSane(page, 'start');
  await shoot(page, '1-start');
});

test('screen: session', async ({ page }) => {
  await stub(page, { chat: [
    { type: 'token', content: 'Before any code — what is the smallest version of this you would know the answer to?' },
    { type: 'done' },
  ] });
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#messages')).toContainText('smallest version');
  await page.waitForTimeout(300);
  await assertSane(page, 'session');
  // The composer is the point of this screen.
  const c = await page.locator('#input').boundingBox();
  expect(c.height, 'session: nowhere to type').toBeGreaterThan(30);
  await shoot(page, '2-session');
});

test('screen: closing problem', async ({ page }) => {
  await stub(page, { chat: [
    { type: 'token', content: 'That covers the scan.' },
    { type: 'transfer_problem', problem: 'Write uniquePaths(grid). A robot starts at the top-left of an m x n grid with obstacles and may move only RIGHT or DOWN. Return the number of distinct paths. State your base cases explicitly.' },
    { type: 'done' },
  ] });
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await page.waitForSelector('#chatScreen[data-mode="transfer"]');
  await page.waitForTimeout(350);
  await assertSane(page, 'closing problem');
  const c = await page.locator('#input').boundingBox();
  expect(c.height, 'closing problem: nowhere to type').toBeGreaterThan(50);
  await shoot(page, '3-closing-problem');
});

test('screen: scoring', async ({ page }) => {
  await stub(page, {
    chat: [{ type: 'token', content: 'That covers it.' }, { type: 'phase_transition', to: 'scoring' }, { type: 'done' }],
    result: { status: 'scoring' },
  });
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#resultScreen')).toBeVisible();
  await page.waitForTimeout(500);
  await assertSane(page, 'scoring');
  await shoot(page, '4-scoring');
});

test('screen: incomplete', async ({ page }) => {
  await stub(page, { result: { status: 'incomplete' } });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#resultScreen')).toBeVisible();
  await page.waitForTimeout(400);
  await assertSane(page, 'incomplete');
  await shoot(page, '5-incomplete');
});

// A FINISHED REPORT MUST NOT BE A DEAD END. The card's escape link is painted
// over by .rep (position:fixed, full viewport), so "there is a link in the DOM" was
// not the same as "a learner can leave". Counter-example: remove .rep-back from
// either header and this fails — including the click, which is what proves the
// link is reachable rather than merely present.
test('screen: report is not a dead end', async ({ page }) => {
  await stub(page, { result: READY });
  await page.goto('/probe.html?sessionId=s1');
  await page.waitForTimeout(700);

  const back = page.locator('.arr .rep-back');
  await expect(back, 'no way back from the arrival screen').toBeVisible();

  // And it survives the hand-off into the note stepper, which is the screen that
  // covers everything else.
  await page.locator('#arrGo').click();
  await page.waitForTimeout(400);
  const stepperBack = page.locator('.rep .rep-back');
  await expect(stepperBack, 'no way back from the note stepper').toBeVisible();
  await stepperBack.click();
  await expect(page).toHaveURL(/onboarding\/dashboard\.html$/);
});

test('screen: report', async ({ page }) => {
  await stub(page, { result: READY });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#resultScreen')).toBeVisible();
  await page.waitForTimeout(700);
  await assertSane(page, 'report');
  await shoot(page, '6-report');
});
