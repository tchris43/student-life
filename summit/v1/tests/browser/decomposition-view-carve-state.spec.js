// THE REVIEW SCREEN MUST NOT TELL A FAILED CARVE TO KEEP WAITING.
//
// WHY THIS EXISTS. decomposition-view.html had exactly one sentence for every
// status that arrives without a payload:
//
//     if (!payload) { setState('This material hasn't finished decomposing yet.'); }
//
// Four different situations, one sentence, and for one of them the sentence is
// FALSE. A carve that exhausted its retry ceiling is `failed` — it is not going to
// finish, there is nothing to wait for, and the professor was being told to wait.
// A scanned upload parked on OCR review is `awaiting_text` — it is waiting on HIM,
// and he was told the opposite. A live carve is `decomposing` — and the screen said
// nothing about attempts, elapsed time, or whether it was still alive at all.
//
// Upload now BLOCKS the session until the carve succeeds (the decompose-gate work),
// so this screen is where a professor is STUCK, not a page he wandered onto.
//
// WHAT IT PINS:
//   1. A failed carve says failed, and does NOT say "hasn't finished decomposing".
//      The old copy is asserted absent by name — softening the failure back into
//      "still working" is the regression this file is here to catch.
//   2. A failed carve does NOT poll. A spinner over a dead job is the same lie in
//      a different costume.
//   3. A live carve shows a clock and the honest expectation ("usually about five
//      minutes"), which is derived from real token_usage medians, not invented.
//   4. A RETRY is visible: "attempt 2 of 3" appears once the server reports pass 2,
//      and does NOT appear on pass 1 (which would invent a worry on a healthy carve).
//   5. Hitting the retry CEILING mid-watch flips the panel from working to failed
//      without a refresh. This is the exact moment the Momentum row is about.
//   6. A carve that lands mid-watch resolves — the page reloads and renders the
//      real decomposition. Never giving up must not mean never landing.
//   7. Past the long-wait threshold the copy changes and polling CONTINUES, matching
//      Taylor's 2026-08-25 fork-A ruling on professor.html's indicator.
//   8. awaiting_text points at the text review rather than at a wait.
//   9. The panel forces no horizontal scroll at a short viewport or on a phone.
//      (No VERTICAL scroll claim — see the layout block at the bottom for why.)
//
// TEST SEAM: window.__CARVE_POLL_OVERRIDE, read at watch START (mirrors
// professor.html's __DZ_POLL_OVERRIDE). The production cadence stays the real path.
//
// Run: npx playwright test tests/browser/decomposition-view-carve-state.spec.js

const { test, expect } = require('@playwright/test');

const FAST = 120;
const SLOW = 600;
const SLOW_AFTER_MS = 600;

const OLD_COPY = 'finished decomposing';
const LONG_WAIT = 'taking longer than usual';
const MATERIAL_ID = 'mat-carve-1';

/** A minimal but real-shaped payload, so the landed case renders something checkable. */
const PAYLOAD = {
  principle_hierarchy: [
    { id: 'P1', label: 'Amortized analysis — the aggregate method', depends_on: [], kind: 'conceptual' },
  ],
  seeds: [],
  depth_target: 'Students must be able to amortize a sequence of operations.',
};

/**
 * Stub everything decomposition-view.html touches.
 *
 * `box` is mutable so a spec can flip the carve's outcome mid-flight — which is the
 * only way to test the retry-ceiling moment, since it is a TRANSITION and not a
 * state the page can be loaded into.
 */
async function stub(page, { status = 'decomposing', attempt = null, maxAttempts = 3, slowAfterMs = SLOW_AFTER_MS } = {}) {
  const box = { status, attempt, maxAttempts, payload: null, statusPolls: 0, payloadFetches: 0, elapsedMs: null, httpStatus: 0, createdAgoMs: 0 };

  await page.addInitScript(([fastMs, slowMs, slowAfterMs]) => {
    window.__CARVE_POLL_OVERRIDE = { fastMs, slowMs, slowAfterMs };
  }, [FAST, SLOW, slowAfterMs]);

  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user:'
      + ' { id: "u", email: "prof@example.edu" } } } }) } }) };',
  }));

  // The running panel dates its clock from the material's createdAt, which only the
  // LIST endpoint carries (/payload does not return it). Stamped at stub time, not
  // hardcoded: a fixed past date would trip the long-wait threshold on the first
  // paint and erase the fast phase these tests measure.
  await page.route('**/api/probe/v2/materials', (r) => r.fulfill({
    json: {
      materials: [{
        materialId: MATERIAL_ID,
        title: 'Lecture 7',
        status: box.status,
        createdAt: new Date(Date.now() - (box.createdAgoMs || 0)).toISOString(),
      }],
      availableModes: ['gapfinder'],
    },
  }));

  // ORDER MATTERS: Playwright matches most-recently-added first, and the payload
  // glob would otherwise also swallow /status.
  await page.route('**/api/probe/v2/material/*/payload', (r) => {
    box.payloadFetches += 1;
    return r.fulfill({ json: { payload: box.payload, status: box.status, designable: false, title: 'Lecture 7' } });
  });
  await page.route('**/api/probe/v2/material/*/status', (r) => {
    box.statusPolls += 1;
    // The material can be DELETED under a running poll (professor.html's "Try
    // again" deletes before reopening the upload modal), so the stub has to be
    // able to start answering 404 mid-flight.
    if (box.httpStatus) return r.fulfill({ status: box.httpStatus, json: { error: 'material_not_found' } });
    const body = { status: box.status };
    if (box.attempt !== null) { body.attempt = box.attempt; body.maxAttempts = box.maxAttempts; }
    if (box.elapsedMs !== null) body.elapsedMs = box.elapsedMs;
    return r.fulfill({ json: body });
  });

  return box;
}

const open = (page) => page.goto('/decomposition-view.html?materialId=' + MATERIAL_ID);

const carve = (page) => page.locator('#carve');

test.describe('a carve that gave up', () => {
  test('says it failed, and never repeats the old "still decomposing" copy', async ({ page }) => {
    await stub(page, { status: 'failed' });
    await open(page);

    // COUNTER-EXAMPLE (proven by injection, 2026-09-17): restore the single line
    //   if (!payload) { setState('This material hasn't finished decomposing yet.'); return; }
    // in boot() and this goes red on both assertions — #carve is never filled and
    // #state carries the old sentence. That is the shipped bug, verbatim.
    await expect(carve(page)).toContainText('could not finish building this probe');
    await expect(page.locator('body')).not.toContainText(OLD_COPY);
  });

  test('points at the one action that can actually recover it', async ({ page }) => {
    await stub(page, { status: 'failed' });
    await open(page);
    // "Try again" lives on professor.html because it DELETES the material and
    // reopens the upload modal — the source file is not stored server-side. A
    // button here could do the delete but could not finish the job.
    await expect(carve(page)).toContainText('Try again');
    await expect(carve(page).locator('a[href="/professor.html#probes"]')).toBeVisible();
  });

  test('does not poll — a dead job gets no spinner', async ({ page }) => {
    const box = await stub(page, { status: 'failed' });
    await open(page);
    await expect(carve(page)).toContainText('could not finish');
    await page.waitForTimeout(FAST * 6);
    expect(box.statusPolls).toBe(0);
  });
});

test.describe('a carve that is still running', () => {
  test('puts a clock on the wait and says how long this normally takes', async ({ page }) => {
    await stub(page, { status: 'decomposing' });
    await open(page);
    await expect(carve(page)).toContainText('building this probe now');
    await expect(page.locator('.carve-clock')).toContainText('elapsed');
    await expect(page.locator('.carve-clock')).toContainText('usually about five minutes');
  });

  test('the clock actually advances', async ({ page }) => {
    await stub(page, { status: 'decomposing' });
    await open(page);
    const read = () => page.locator('.carve-clock').textContent();
    await expect(page.locator('.carve-clock')).toContainText('0:0');
    const first = await read();
    await page.waitForTimeout(2200);
    expect(await read()).not.toBe(first);
  });

  test('pass 1 does NOT announce an attempt number', async ({ page }) => {
    await stub(page, { status: 'decomposing', attempt: 1 });
    await open(page);
    await expect(page.locator('.carve-clock')).toContainText('elapsed');
    // "attempt 1 of 3" would invent a worry on a carve that is going fine.
    await expect(page.locator('.carve-clock')).not.toContainText('attempt');
  });

  test('a RETRY is visible — "attempt 2 of 3" once the server reports pass 2', async ({ page }) => {
    const box = await stub(page, { status: 'decomposing', attempt: 1 });
    await open(page);
    await expect(page.locator('.carve-clock')).toContainText('elapsed');
    box.attempt = 2;
    // COUNTER-EXAMPLE: drop the `attempt > 1 && maxAttempts` clause from paint()
    // and this goes red — the retry happens and the professor never learns of it,
    // which is the whole Momentum row.
    await expect(page.locator('.carve-clock')).toContainText('attempt 2 of 3', { timeout: 10_000 });
  });

  test('hitting the retry ceiling mid-watch flips the panel to failed, with no refresh', async ({ page }) => {
    const box = await stub(page, { status: 'decomposing', attempt: 3 });
    await open(page);
    await expect(carve(page)).toContainText('building this probe now');
    box.status = 'failed';
    await expect(carve(page)).toContainText('could not finish building this probe', { timeout: 10_000 });
    // ...and the clock is gone with it. A ticking clock under a failure notice is
    // the incoherence that makes a professor distrust the whole indicator.
    await expect(page.locator('.carve-clock')).toHaveCount(0);
  });

  test('a carve that lands mid-watch renders the real decomposition', async ({ page }) => {
    const box = await stub(page, { status: 'decomposing' });
    await open(page);
    await expect(carve(page)).toContainText('building this probe now');
    box.payload = PAYLOAD;
    box.status = 'ready';
    await expect(page.locator('#principlesCard')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#principles')).toContainText('Amortized analysis');
    await expect(carve(page)).toBeHidden();
  });

  test('past the long wait the copy changes and polling continues', async ({ page }) => {
    const box = await stub(page, { status: 'decomposing' });
    await open(page);
    await expect(carve(page)).toContainText(LONG_WAIT, { timeout: 15_000 });
    const atNotice = box.statusPolls;
    // Never a terminal state — Taylor's 2026-08-25 fork-A ruling. Giving up is what
    // stops the polls, so the poll count is the honest signal.
    await page.waitForTimeout(SLOW * 3);
    expect(box.statusPolls).toBeGreaterThan(atNotice);
  });

  test('a refresh mid-carve does not restart the six-minute clock', async ({ page }) => {
    // THE BUG THIS PINS: with the clock started at page LOAD, a professor who
    // refreshes a stuck-looking screen at minute nine sees 0:00 and pushes his own
    // long-wait notice out by another six minutes — every time he refreshes. The
    // wait is dated from the MATERIAL instead, which a refresh cannot move.
    //
    // THE THRESHOLD IS DELIBERATELY LONG HERE (30s, not the file's 600ms) and the
    // material is deliberately older than it. That gap is the whole test: dated
    // from the material the notice fires at once, dated from page load it cannot
    // fire inside the test's window at all. An earlier version of this test used
    // the file's 600ms threshold and PASSED with the fix injected out — the notice
    // fired on its own either way, so it asserted nothing.
    const LONG_THRESHOLD = 30_000;
    const box = await stub(page, { status: 'decomposing', slowAfterMs: LONG_THRESHOLD });
    box.createdAgoMs = LONG_THRESHOLD * 2;
    await open(page);
    // COUNTER-EXAMPLE (proven by injection, 2026-09-17): delete the
    // /api/probe/v2/materials createdAt absorb in renderCarveRunning and this goes
    // red — the clock starts at 0:00 and the notice is 30s away, not here.
    await expect(carve(page)).toContainText(LONG_WAIT, { timeout: 8_000 });
  });

  test('the wait says the build survives closing the tab', async ({ page }) => {
    await stub(page, { status: 'decomposing' });
    await open(page);
    // True (the carve runs server-side) and it is the single most useful thing this
    // screen can tell someone stuck on a blocked upload.
    await expect(carve(page)).toContainText('close this tab');
  });
});

test.describe('the material vanishes under the poll', () => {
  test('a 404 mid-poll ends the watch instead of spinning over nothing', async ({ page }) => {
    const box = await stub(page, { status: 'decomposing' });
    await open(page);
    await expect(carve(page)).toContainText('building this probe now');

    // This is what "Try again" in a second tab does: DELETE the material, then
    // reopen the upload modal. The status route then 404s.
    box.httpStatus = 404;

    // COUNTER-EXAMPLE (proven by injection, 2026-09-17): remove the
    // `res.status === 404` guard in poll() and this goes red — `j.status` is
    // undefined, no terminal branch matches, and the page spins "building this
    // probe now" forever over a row that no longer exists.
    await expect(carve(page)).toContainText('no longer here', { timeout: 10_000 });
    await expect(page.locator('.carve-clock')).toHaveCount(0);

    const atStop = box.statusPolls;
    await page.waitForTimeout(FAST * 6);
    expect(box.statusPolls).toBe(atStop);
  });

  test('an expired session says sign in rather than pretending to build', async ({ page }) => {
    const box = await stub(page, { status: 'decomposing' });
    await open(page);
    await expect(carve(page)).toContainText('building this probe now');
    box.httpStatus = 401;
    await expect(page.locator('#state')).toContainText('sign in', { timeout: 10_000 });
    await expect(carve(page)).toBeHidden();
  });
});

test.describe('a scan parked on text review', () => {
  test('says it is waiting on HIM, and links to the review', async ({ page }) => {
    await stub(page, { status: 'awaiting_text' });
    await open(page);
    await expect(carve(page)).toContainText('waiting on you');
    await expect(carve(page)).toContainText('Nothing is carving right now');
    await expect(carve(page).locator('a[href*="probe-text-review.html"]')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// LAYOUT — and an honest statement of what is NOT claimed here.
// ---------------------------------------------------------------------------
// NO VERTICAL-SCROLL CLAIM IS MADE, and that is a finding, not an omission.
//
// This spec originally wheeled to the bottom at both viewports and asserted the
// recovery link was in view. Per CLAUDE.md the counter-example was then injected —
// `body { height: 100vh; overflow: hidden }`, which makes the page genuinely
// unscrollable — and BOTH viewport tests still PASSED. They had to: the carve panel
// is four short lines of flow content, so it fits inside 1280x480 and 390x620 with
// room to spare and there is nothing to scroll to. A wheel test over content that
// always fits asserts nothing. That is decoration by CLAUDE.md's own definition, so
// it was deleted rather than left to look like coverage.
//
// The horizontal check below is the half that survived, because it CAN fail:
// injecting `.carve { min-width: 700px }` turns the PHONE case red (SHORT stays
// green, which is the right shape — 390px is where a fixed width shows up). Proven
// by injection 2026-09-17.
//
// The page's real scroll reachability, once a full decomposition is rendered and the
// content is genuinely tall, is covered by tests/browser/scroll-reachability.spec.js.
test.describe('layout at a short viewport', () => {
  // The design review flagged this specific string as the longest the panel can
  // produce and asked for a real browser at 390x620 before calling it done:
  // "0:00 elapsed · longer than the usual about five minutes, still working ·
  // attempt 2 of 3". It wraps; the check is that it wraps rather than widening
  // the page, and that the clock stays inside the card.
  test('the longest possible clock line does not widen the page at PHONE', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 620 });
    const box = await stub(page, { status: 'decomposing', attempt: 2 });
    box.elapsedMs = 400000;   // past TYPICAL_CARVE_MS, so the long-form suffix is used
    await open(page);
    await expect(page.locator('.carve-clock')).toContainText('attempt 2 of 3', { timeout: 10_000 });
    await expect(page.locator('.carve-clock')).toContainText('longer than the usual');
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflowX).toBeLessThanOrEqual(1);
    // ...and it is inside the card it belongs to, not spilling past its edge.
    const spill = await page.evaluate(() => {
      const c = document.querySelector('.carve-clock').getBoundingClientRect();
      const card = document.querySelector('.card').getBoundingClientRect();
      return Math.round(c.right - card.right);
    });
    expect(spill).toBeLessThanOrEqual(0);
  });

  for (const [name, size] of [['SHORT', { width: 1280, height: 480 }], ['PHONE', { width: 390, height: 620 }]]) {
    test(`the carve panel forces no horizontal scroll at ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await stub(page, { status: 'failed' });
      await open(page);
      await expect(carve(page)).toContainText('could not finish');
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowX).toBeLessThanOrEqual(1);
    });
  }
});
