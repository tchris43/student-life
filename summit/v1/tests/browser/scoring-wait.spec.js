// THE SCORING WAIT MUST NOT READ AS A HANG.
//
// Walk 2026-08-26 blocker 6, re-raised on the 2026-08-27 walk. Taylor remarked on
// the wait twice, unprompted: "it takes a while to generate the report" / "it takes
// a really long time to score". Sharper the first time round: "This is taking so
// long! Is it broken?" and "I wish I knew how long this was gonna take."
//
// WHAT THIS PINS, AND WHY IT IS NOT COSMETIC. Scoring really does take about a
// minute (token_usage, endpoint 'probe-score', latency_ms, is_test=false, n=22:
// p50 67.3s, p90 72.8s, p95 73.3s, max 94.9s). Nothing here makes it faster. What
// it pins is that the copy TELLS THE TRUTH about that minute:
//   - an estimate is on screen from the first second, and
//   - the "longer than usual" line does NOT fire during a normal wait. The old
//     table said it at 45s, which is BEFORE the median -- so most learners were
//     told their normal scan was going wrong. That is the regression to hold shut.
//
// THE CLOCK IS SCALED, THE THRESHOLDS ARE NOT. window.__SCORING_CLOCK_SCALE makes
// the page's own elapsed clock run fast; the stage table under test is the shipped
// one. A spec that injected its own thresholds would pass against the 45s table
// too, and would have caught nothing.
//
// Run: npx playwright test tests/browser/scoring-wait.spec.js
const { test, expect } = require('@playwright/test');

const LONG_WAIT = /taking longer than usual/i;
// The whole apology family, not just the one phrase. The 45s stage this replaces
// never said "longer than usual" -- it said "Still working ... Hang tight", which
// lands on a learner as exactly the same claim: something is wrong. A regex that
// only matched the literal phrase let the shipped bug through.
const APOLOGY = /still working|longer than usual|hang tight/i;
// token_usage 'probe-score', latency_ms, is_test=false, n=22.
const P95_S = 73.3;

// Hold the result endpoint open so the page stays on the scoring screen, exactly
// as it does while the Scorer is running.
async function openScoring(page, { scale = 1, hidden = false } = {}) {
  await page.addInitScript((s) => { window.__SCORING_CLOCK_SCALE = s; }, scale);
  // No seam for this one: the page reads document.hidden directly, so the test
  // redefines document.hidden itself. Playwright cannot genuinely background a tab.
  if (hidden) {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    });
  }
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  // Timestamps, not a count. A COUNT over a fixed window cannot tell a poll that
  // slowed down from a poll that DIED — both score low — and it also can't help
  // catching one straggler request that was already in flight before the window
  // opened. Gaps between consecutive polls answer both questions directly.
  const hits = { at: [] };
  await page.route('**/api/probe/v2/*/result', (r) => {
    hits.at.push(Date.now());
    return r.fulfill({ json: { status: 'results_delayed' } });   // scoring in flight
  });
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#resultSpinner')).toBeVisible();
  return hits;
}

const stateText = (page) => page.locator('#resultState').innerText();

test('the very first thing on screen carries a time estimate', async ({ page }) => {
  await openScoring(page);
  // Not "eventually" -- at second zero. "Is it broken?" is asked early.
  await expect(page.locator('#resultState')).toContainText(/about a minute/i);
  await expect(page.locator('#resultState')).not.toContainText(LONG_WAIT);
});

// The BEHAVIOURAL half. The exact p95 invariant is asserted on the shipped table
// at the bottom of this file, where it is not subject to timing jitter; this one
// checks that the running page actually behaves the way the table promises.
//
// IT COVERS THE FIRST ~60 SIMULATED SECONDS, deliberately. That is under p50
// (67.3s), so it is unambiguously a normal wait, and it is 20s clear of the first
// apology stage at 80s, so jitter cannot walk it into a false red. The OLD table
// apologised from 45s, which sits inside this window -- so this goes red on the
// shipped bug with margin on both sides rather than racing a boundary.
test('a normal wait is never apologised for while it is still normal', async ({ page }) => {
  const SCALE = 20;
  await openScoring(page, { scale: SCALE });
  const seen = [];
  const t0 = Date.now();
  // MEASURE THE SIMULATED CLOCK, DO NOT ASSUME IT (fixed 2026-09-01). This used to
  // compute coverage as 20 iterations x 150ms x scale and trust it. waitForTimeout
  // is a FLOOR, not a promise: once the browser tier joined the deploy gate, 215
  // specs run in parallel workers and a 150ms sleep can land at 300ms+. At scale 20
  // that overshoot walks the sample window past the 80s apology stage, the apology
  // legitimately appears, and the test goes red on a page that is behaving
  // correctly -- roughly one run in three.
  // So sample against the real elapsed clock and stop at 70 simulated seconds:
  // still well past the 45s the OLD table apologised at (so the shipped bug is
  // still caught with margin), and 10s clear of 80s (so jitter cannot reach it).
  const STOP_AT_SIMULATED_MS = 70_000;
  while ((Date.now() - t0) * SCALE < STOP_AT_SIMULATED_MS && seen.length < 60) {
    seen.push(await stateText(page));
    await page.waitForTimeout(100);
  }
  const coveredS = (Date.now() - t0) * SCALE / 1000;
  const offenders = seen.filter((t) => APOLOGY.test(t));
  expect(offenders,
    `the copy apologised for the wait ${Math.round(coveredS)}s in, and p50 is 67.3s — `
    + `most learners would see this on a perfectly normal scan. `
    + `Saw: ${JSON.stringify([...new Set(offenders)])}`).toEqual([]);
  // And it was saying something new as it went, not frozen on one line. A frozen
  // line is what "This is taking so long! Is it broken?" was actually about.
  expect(new Set(seen).size, 'the status line never changed — a frozen line reads as hung')
    .toBeGreaterThan(1);
  // The estimate stays reachable rather than scrolling past in the first second.
  expect(seen.filter((t) => /about a minute/i.test(t)).length,
    'the time estimate was on screen for only an instant').toBeGreaterThan(3);
});

test('an ABNORMAL wait admits it, in the decompose spinner voice', async ({ page }) => {
  // 20x: past 90 simulated seconds, which is past p95 (73.3s) and nearly the
  // slowest scoring call ever recorded (94.9s). (Not faster than that:
  // the same seam scales the six-minute give-up budget, so an aggressive scale
  // races the retry screen.)
  await openScoring(page, { scale: 20 });
  await expect(page.locator('#resultState')).toContainText(LONG_WAIT, { timeout: 15_000 });
  // RULING #175 (Taylor 2026-11-09) replaced "still working… don't refresh" here:
  // the long wait now tells them their answers are saved and they may leave, because
  // the report reaches the dashboard without the tab (stranded-scoring recovery).
  // The give-up line is pinned separately: tests/trusted/scoring-keeps-failing.spec.js.
  await expect(page.locator('#resultState')).toContainText(/answers are saved/i);
  await expect(page.locator('#resultState')).toContainText(/you can leave this page/i);
  // The spinner is still turning: the scan is still being scored.
  await expect(page.locator('#resultSpinner')).toBeVisible();
});

test('the poll slows down once the wait is long, instead of hammering', async ({ page }) => {
  // 12x on the COPY clock only. The give-up budget is deliberately real time, so
  // nothing here races it (it is six real minutes away).
  const hits = await openScoring(page, { scale: 12 });
  await expect(page.locator('#resultState')).toContainText(LONG_WAIT, { timeout: 20_000 });
  // setTimeout is NOT scaled, so the gaps below are the real cadence the browser
  // runs at. Wait for two polls that BOTH land after the threshold, then measure
  // the gap between them.
  const mark = hits.at.length;
  await expect.poll(() => hits.at.length - mark, {
    message: 'fewer than two polls in 40s after the wait went long — the loop STOPPED '
      + 'rather than slowed. A rate-over-a-window check scores a dead poll and a slow '
      + 'poll the same; this does not.',
    timeout: 40_000, intervals: [500],
  }).toBeGreaterThanOrEqual(2);
  const tail = hits.at.slice(mark);
  const gap = (tail[1] - tail[0]) / 1000;
  expect(gap,
    `consecutive polls ${gap.toFixed(1)}s apart during a long wait; the slow tier is `
    + `10s and the previous tier was 5s, so anything under ~7s means the drop never `
    + `happened`).toBeGreaterThan(7);
});

// THE THRESHOLD INVARIANT, read off the shipped table rather than raced against a
// wall clock. This is the regression that actually shipped: the old table put
// "Still working ... Hang tight" at 45s, and p50 is 67.3s, so the majority of
// normal scans were told something was wrong. Asserting it on the numbers is exact
// where a timing test is approximate -- and it is the assertion that goes red the
// instant someone retunes a stage downward without re-reading the data.
test('no stage apologises for the wait before p95', async ({ page }) => {
  await openScoring(page);
  const stages = await page.evaluate(() => window.__SCORING_STAGES.map((s) => ({ at: s.at, text: s.text })));
  expect(stages.length, 'the stage table is not exposed — did the seam get removed?').toBeGreaterThan(1);
  const early = stages.filter((s) => APOLOGY.test(s.text) && s.at <= P95_S);
  expect(early,
    `these stages call a NORMAL wait unusual (p95 is ${P95_S}s): ${JSON.stringify(early)}`).toEqual([]);
  // ...and one of them must eventually admit it, or a genuinely stuck scan says nothing.
  expect(stages.some((s) => LONG_WAIT.test(s.text)),
    'no stage ever admits an abnormal wait').toBe(true);
  // The estimate is on the first stage, not buried three stages deep.
  expect(stages[0].text, 'the first thing shown carries no time estimate').toMatch(/about a minute/i);
});

// THE GIVE-UP BUDGET DOES NOT RUN WHILE THE LEARNER IS NOT LOOKING.
//
// This is the half of the count -> wall-clock move that could have gone wrong
// silently. A poll COUNT survived a locked phone by accident: a throttled tab
// polls slowly, so 80 tries still spanned the whole scan. A naive wall clock does
// not — a phone locked mid-scan hits six minutes of real time while the browser
// has fired four timers, and the learner unlocks to "taking longer than expected"
// on a scan that finished ninety seconds in. Surfaced by the 2026-08-28
// intent-check; nothing else would have caught it before a pilot did.
//
// The budget is shortened here rather than waiting six real minutes. That is the
// one number this spec supplies; everything the fix is about (that hidden time is
// not counted) is the shipped code.
test('a hidden tab does not burn the give-up budget', async ({ page }) => {
  await page.addInitScript(() => { window.__TEST_SHORT_BUDGET_MS = 1500; });
  const hits = await openScoring(page, { hidden: true });
  // Well past a 1.5s budget in real time, and still polling.
  const mark = hits.at.length;
  await expect.poll(() => hits.at.length - mark, { timeout: 20_000, intervals: [400] })
    .toBeGreaterThanOrEqual(2);
  await expect(page.locator('#resultState'),
    'a hidden tab was told to give up — the budget counted time the learner never spent waiting')
    .not.toContainText(/taking longer than expected/i);
  await expect(page.locator('#resultSpinner')).toBeVisible();
});

// ...and the same budget DOES still fire for a learner who is actually sitting
// there. Without this the test above is satisfied by a budget that never fires at
// all, which is a different bug wearing the same green.
test('a visible tab still gives up eventually, and offers a retry', async ({ page }) => {
  await page.addInitScript(() => { window.__TEST_SHORT_BUDGET_MS = 1500; });
  await openScoring(page);
  await expect(page.locator('#resultState')).toContainText(/taking longer than expected/i, { timeout: 20_000 });
  await expect(page.locator('#retryPoll')).toBeVisible();
  // The retry must not restart the copy at "usually about a minute" — this learner
  // has already waited out the whole budget.
  await page.locator('#retryPoll').click();
  await expect(page.locator('#resultState')).not.toContainText(/about a minute/i);
  await expect(page.locator('#resultState')).toContainText(LONG_WAIT);
});
