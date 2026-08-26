// THE DECOMPOSE SPINNER MUST NEVER DIE SILENTLY.
//
// WHY THIS EXISTS. watchDecomposing() used to stop polling at `tries > 120`
// (3s x 120 = 6 min) and call stopDz() with NO message: the error copy only
// fires on status 'failed', and a material the browser gave up on is still
// 'decomposing'. So the spinner vanished and the professor got nothing back --
// on a demo day, in front of Reynolds, while the SERVER was still working. A
// map-reduce decompose on a large source can legitimately run past 6 minutes.
//
// Taylor ruled fork A on 2026-08-25: never stop polling. Six minutes becomes a
// copy change ("still working") plus a slower cadence, never a terminal state.
//
// WHAT IT PINS:
//   1. Past the threshold the notice is VISIBLE. This is the whole bug -- the
//      old code showed nothing at all.
//   2. Polling CONTINUES past the threshold, and the list is NOT re-fetched --
//      giving up is what reloads, so that is the honest signal, not poll count.
//   3. The cadence actually slows, so "keeps polling" is not bought by hammering
//      the server every 3s forever.
//   4. A material that finishes AFTER the threshold still resolves normally --
//      spinner hidden, list reloaded. Never giving up must not mean never landing.
//   5. A genuine 'failed' still says failed. Fork C was rejected, but the real
//      failure path must not have been softened into silence on the way past it.
//   6. The rotating build copy cannot repaint over the notice. The rotator holds
//      on its last message forever, so this is a live overwrite hazard.
//
//   7. A reload that itself fails is not talked over. The failure copy points at
//      a "Try again" button, which is not on screen if the list never rendered.
//
// TEST SEAM: the page reads window.__DZ_POLL_OVERRIDE at watch start, so the
// six-minute threshold is reachable in seconds. The production defaults (3s /
// 10s / 360000ms) stay the real path -- the override only rescales them. The
// threshold is WALL CLOCK, not a poll count: each tick also awaits a fetch, and a
// backgrounded tab throttles timers, so counting polls under-delivers the promise
// exactly when the professor most needs it.
//
// Run: npx playwright test tests/browser/decompose-spinner.spec.js

const { test, expect } = require('@playwright/test');

/** Scaled-down cadence: poll every 120ms, announce after 500ms, then 400ms apart. */
const FAST = 120;
const SLOW = 400;
const SLOW_AFTER_MS = 500;

const MATERIAL = {
  materialId: 'm0',
  title: 'Lecture 1 - dynamic programming over trees',
  reportMode: 'named_gaps',
  courseId: null,
  createdAt: '2026-08-25T10:00:00Z',
};

const NOTICE = 'This is taking longer than usual';

/**
 * Stub everything professor.html touches on load. The status endpoint reads from
 * a mutable box so a test can flip the outcome mid-flight, and every poll is
 * timestamped in Node (never via page.evaluate inside a route handler, which
 * would contend with the very request being served).
 *
 * `listStatus` is deliberately separate from `status`: the LIST is what arms the
 * watch, so it must stay 'decomposing' even in the test where the status
 * endpoint reports a failure.
 */
async function stub(page, { status = 'decomposing' } = {}) {
  const box = { status, listStatus: 'decomposing', polls: 0, times: [], listFetches: 0, listDown: false };

  await page.addInitScript(([fastMs, slowMs, slowAfterMs]) => {
    window.__DZ_POLL_OVERRIDE = { fastMs, slowMs, slowAfterMs };
  }, [FAST, SLOW, SLOW_AFTER_MS]);

  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: { access_token: "t", user: '
      + '{ id: "u", email: "prof@example.edu" } } } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe(){} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));

  // ORDER MATTERS: register the more specific routes first -- Playwright matches
  // most-recently-added first, and '**/api/probe/v2/materials' would otherwise
  // also swallow the completion route.
  await page.route('**/api/probe/v2/materials', (r) => {
    box.listFetches += 1;
    if (box.listDown) return r.abort();   // the reload itself fails
    return r.fulfill({
    json: {
      materials: [{ ...MATERIAL, status: box.listStatus }],
      availableModes: ['gapfinder'],
    },
  });
  });
  await page.route('**/api/probe/v2/materials/completion', (r) => r.fulfill({ json: { materials: [] } }));
  await page.route('**/api/probe/v2/material/*/status', (r) => {
    box.polls += 1;
    box.times.push(Date.now());
    return r.fulfill({ json: { status: box.status } });
  });
  await page.route('**/api/courses**', (r) => r.fulfill({ json: { courses: [] } }));

  return box;
}

/** Land on the probes view with a material decomposing and its watch armed. */
async function openWatching(page) {
  await page.goto('/professor.html#probes');
  await expect(page.locator('#probe-m0')).toBeVisible();
}

test.describe('past the 6-minute threshold', () => {
  test('the professor is told it is still working, instead of the spinner vanishing', async ({ page }) => {
    await stub(page);
    await openWatching(page);

    // COUNTER-EXAMPLE (proven by injection): restore `|| tries > 120` in the
    // terminal condition of watchDecomposing and this goes red -- stopDz() hides
    // #decomposing and no copy is ever written, which is exactly the shipped bug.
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });
    await expect(page.locator('#decomposing')).toBeVisible();
  });

  test('polling continues rather than stopping', async ({ page }) => {
    const box = await stub(page);
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });

    const atNotice = box.polls;
    const listAtNotice = box.listFetches;
    await page.waitForTimeout(SLOW * 4);

    // COUNTER-EXAMPLE (proven by injection): make the threshold terminal again --
    // stop(); stopDz(); loadMaterials(); -- and the list re-fetch below goes to 1.
    //
    // Counting POLLS alone is not enough and was the first draft's mistake: the
    // old code's loadMaterials() re-armed a fresh watch, so polls kept climbing
    // even though the browser HAD given up and hidden the spinner. The giving-up
    // is what re-fetches the list, so that is the honest signal.
    expect(box.polls).toBeGreaterThan(atNotice);
    expect(box.listFetches).toBe(listAtNotice);
    await expect(page.locator('#decomposing')).toBeVisible();
  });

  test('the cadence slows down instead of hammering the server forever', async ({ page }) => {
    const box = await stub(page);
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });
    await page.waitForTimeout(SLOW * 4);

    const gaps = box.times.slice(1).map((t, i) => t - box.times[i]);
    expect(gaps.length).toBeGreaterThan(4);
    // Index-free on purpose: the threshold is wall clock now, so exactly WHICH poll
    // trips it is not fixed. Assert the shape only -- it starts fast and ends slow.
    expect(Math.min(...gaps.slice(0, 2))).toBeLessThan(SLOW);
    expect(Math.min(...gaps.slice(-2))).toBeGreaterThan(FAST);
  });

  test('the rotating build copy cannot repaint over the notice', async ({ page }) => {
    await stub(page);
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });
    // The rotator ticks every 6s and holds on its last message forever, so it
    // would otherwise paint over the notice one tick later.
    await page.waitForTimeout(7000);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE);
  });
});

test('a slow decompose that eventually finishes still lands', async ({ page }) => {
  const box = await stub(page);
  await openWatching(page);
  await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });

  // The server finishes at minute nine. Never giving up must not mean never landing.
  box.status = 'published';
  box.listStatus = 'published';
  await expect(page.locator('#decomposing')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('#probe-m0')).toBeVisible();
  await expect(page.locator('#probe-state')).not.toContainText('finish building');
});

test('a genuine failure still reports as a failure', async ({ page }) => {
  // Fork C (call the timeout a failure) was rejected -- but the REAL failure path
  // must not have been softened into silence on the way past it.
  await stub(page, { status: 'failed' });
  await openWatching(page);
  await expect(page.locator('#probe-state')).toContainText('finish building', { timeout: 15_000 });
  await expect(page.locator('#decomposing')).toBeHidden();
});

test('a failure message never talks over a reload that itself failed', async ({ page }) => {
  // The failure copy says "use Try again on it below" -- but if loadMaterials()
  // could not reach the server there is no list below and no button to press.
  // Saying nothing beats sending a professor after a control that is not there.
  const box = await stub(page);
  await openWatching(page);

  box.listDown = true;
  box.status = 'failed';

  // COUNTER-EXAMPLE (proven by injection): drop the
  // `!$('probe-state').classList.contains('err')` guard and this goes red -- the
  // probe copy overwrites 'Could not reach the server'.
  await expect(page.locator('#probe-state')).toContainText('Could not reach the server', { timeout: 15_000 });
  await page.waitForTimeout(500);
  await expect(page.locator('#probe-state')).toContainText('Could not reach the server');
});
