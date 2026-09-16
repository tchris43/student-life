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
// Every spec below is one way the professor ends up looking at nothing, or at
// something that reads as broken. They are the same defect wearing different
// clothes, which is why they live in one file.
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
//   6. The rotating build copy cannot repaint over the notice.
//   7. A reload that itself failed is not talked over. The failure copy points at
//      a "Try again" button, which is not on screen if the list never rendered.
//   8. A watch armed by a page REFRESH shows the indicator immediately, rather
//      than nothing at all until the six-minute notice reveals the box.
//   9. One material finishing does not blank the box for another still carving.
//      #decomposing is a single shared box and every carve shares it.
//  10. The wait is dated from the material, not from when the watch armed, so
//      refreshing mid-carve cannot defer the notice indefinitely.
//  11. With more than one carve the notice names its material; with one it does
//      not, because the single-probe copy is not ambiguous and pays nothing.
//  12. A pinned notice outranks a sibling's pass-N progress message.
//  13. (2026-09-16) The wait has a CLOCK on it. An honest carve takes 4-5 minutes
//      on one attempt -- 279s measured on a 7.7k-character source, median 304s
//      across the real carves in token_usage -- and for all of it the professor
//      saw a rotating spinner with no way to tell working from wedged. Elapsed
//      time and an attempt number are things we know; a percentage over a
//      one-shot model call is not, so there is none.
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

/** Scaled-down cadence: poll every 120ms, announce after 500ms, then 600ms apart. */
const FAST = 120;
const SLOW = 600;
const SLOW_AFTER_MS = 500;
/** Midpoint the two phases are judged against -- see the cadence spec. */
const MID = (FAST + SLOW) / 2;

const NOTICE = 'This is taking longer than usual';
const TITLE_A = 'Lecture 1 - dynamic programming over trees';
const TITLE_B = 'Lecture 2 - amortized analysis';

/** A material whose carve started `ageMs` ago. Default: just now. */
function mat(materialId, title, ageMs = 0) {
  return {
    materialId,
    title,
    status: 'decomposing',
    reportMode: 'named_gaps',
    courseId: null,
    ageMs,
  };
}

/**
 * Stub everything professor.html touches on load.
 *
 * The status endpoint reads per-material from a mutable box so a test can flip
 * one carve's outcome mid-flight while another keeps running. Polls are
 * timestamped in Node, never via page.evaluate inside a route handler, which
 * would contend with the very request being served.
 *
 * createdAt is stamped at stub time rather than hardcoded, because the page now
 * dates the wait from the MATERIAL -- a fixed date in the past would trip the
 * threshold on the first poll and erase the fast phase these tests measure.
 */
async function stub(page, { mats = [mat('m0', TITLE_A)], slowAfterMs = SLOW_AFTER_MS } = {}) {
  const box = {
    mats, polls: {}, times: {}, listFetches: 0, listDown: false,
    attempt: null,
    // The retry denominator the real route sends alongside `attempt`, so the box
    // can say "attempt 2 of 3" without the page inventing the 3.
    maxAttempts: 3,
  };
  mats.forEach((m) => { box.polls[m.materialId] = 0; box.times[m.materialId] = []; });

  await page.addInitScript(([fastMs, slowMs, after]) => {
    window.__DZ_POLL_OVERRIDE = { fastMs, slowMs, slowAfterMs: after };
  }, [FAST, SLOW, slowAfterMs]);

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
        materials: box.mats.map((m) => ({
          materialId: m.materialId,
          title: m.title,
          status: m.status,
          reportMode: m.reportMode,
          courseId: m.courseId,
          createdAt: new Date(Date.now() - m.ageMs).toISOString(),
        })),
        availableModes: ['gapfinder'],
      },
    });
  });
  await page.route('**/api/probe/v2/materials/completion', (r) => r.fulfill({ json: { materials: [] } }));
  await page.route('**/api/probe/v2/material/*/status', (r) => {
    const id = (r.request().url().match(/material\/([^/]+)\/status/) || [])[1];
    const m = box.mats.find((x) => x.materialId === id);
    box.polls[id] = (box.polls[id] || 0) + 1;
    (box.times[id] = box.times[id] || []).push(Date.now());
    const body = { status: m ? m.status : 'decomposing' };
    if (box.attempt !== null) { body.attempt = box.attempt; body.maxAttempts = box.maxAttempts; }
    return r.fulfill({ json: body });
  });
  await page.route('**/api/courses**', (r) => r.fulfill({ json: { courses: [] } }));

  return box;
}

/**
 * Land on the probes view. Note there is no upload here -- loadMaterials arms the
 * watch directly, which IS the page-refresh-mid-carve path.
 *
 * READINESS IS #decomposing, NOT A MATERIAL CARD (corrected 2026-09-01). This
 * waited on `#probe-<id>`, which by design NEVER appears for a carving material:
 * the 2026-08-28 first-run pass filters them out of the list
 * (professor.html:1199, `all.filter((m) => m.status !== 'decomposing')`) on
 * Taylor's ruling -- "I would rather there not be a placeholder probe". The watch
 * is still armed for every decomposing material on the very next line, so the
 * indicator box is the honest signal that the watch is up, and every test in this
 * file was failing on the helper rather than on the behavior it pins.
 */
async function openWatching(page, ids = ['m0']) {
  await page.goto('/professor.html#probes');
  await expect(page.locator('#decomposing')).toBeVisible();
  // The other half of that ruling: a carving material must NOT draw a row. If the
  // filter is ever dropped, this catches it here rather than as a confusing
  // downstream failure.
  for (const id of ids) await expect(page.locator('#probe-' + id)).toHaveCount(0);
}

test.describe('past the six-minute threshold', () => {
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

    const atNotice = box.polls.m0;
    const listAtNotice = box.listFetches;
    await page.waitForTimeout(SLOW * 4);

    // COUNTER-EXAMPLE (proven by injection): make the threshold terminal again --
    // stop(); stopDz(); loadMaterials(); -- and the list re-fetch below goes up.
    //
    // Counting POLLS alone is not enough and was the first draft's mistake: the
    // old code's loadMaterials() re-armed a fresh watch, so polls kept climbing
    // even though the browser HAD given up and hidden the spinner. The giving-up
    // is what re-fetches the list, so that is the honest signal.
    expect(box.polls.m0).toBeGreaterThan(atNotice);
    expect(box.listFetches).toBe(listAtNotice);
    await expect(page.locator('#decomposing')).toBeVisible();
  });

  test('the cadence slows down instead of hammering the server forever', async ({ page }) => {
    const box = await stub(page);
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });
    await page.waitForTimeout(SLOW * 4);

    const t = box.times.m0;
    const gaps = t.slice(1).map((x, i) => x - t[i]);
    expect(gaps.length).toBeGreaterThan(4);
    // Index-free AND contention-tolerant, both learned the hard way. The threshold
    // is wall clock, so exactly which poll trips it is not fixed -- and asserting on
    // the FIRST gaps flaked under six parallel workers, where page-load contention
    // stretches exactly the early gaps this was reading. So: the fastest gap
    // anywhere must belong to the fast phase, and the tail must be slow. Judged
    // against the midpoint, which contention has to cross by 2x to produce a false
    // red rather than merely brushing a boundary.
    expect(Math.min(...gaps)).toBeLessThan(MID);
    expect(Math.min(...gaps.slice(-2))).toBeGreaterThan(MID);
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

test.describe('the indicator belongs to whoever is still carving', () => {
  test('a watch armed by a page refresh shows the indicator right away', async ({ page }) => {
    // No upload happened here -- loadMaterials armed the watch, which is what a
    // refresh mid-carve does. Before dzEnsureVisible the page showed NOTHING at
    // all until the six-minute notice finally revealed the box.
    //
    // COUNTER-EXAMPLE (proven by injection): delete the dzEnsureVisible() call at
    // the top of watchDecomposing and this goes red.
    await stub(page, { slowAfterMs: 60_000 });   // threshold far off; only the reveal is under test
    await openWatching(page);
    await expect(page.locator('#decomposing')).toBeVisible({ timeout: 5_000 });
    // ...and it is the ordinary build copy, not the long-wait notice.
    await expect(page.locator('#dzMsg')).not.toContainText(NOTICE);
  });

  test('one probe finishing does not blank the box for another still building', async ({ page }) => {
    const box = await stub(page, {
      mats: [mat('m0', TITLE_A), mat('m1', TITLE_B)],
      slowAfterMs: 60_000,
    });
    await openWatching(page, ['m0', 'm1']);
    await expect(page.locator('#decomposing')).toBeVisible();

    box.mats[0].status = 'published';   // the first carve lands; the second is still going

    // COUNTER-EXAMPLE (proven by injection): change stopDzUnlessWatching() back to
    // an unconditional stopDz() and this goes red -- m0 finishing hides the box
    // while m1 is still carving, which is the vanishing spinner by another door.
    await page.waitForTimeout(SLOW * 3);
    await expect(page.locator('#decomposing')).toBeVisible();

    const stillPolling = box.polls.m1;
    await page.waitForTimeout(SLOW * 2);
    expect(box.polls.m1).toBeGreaterThan(stillPolling);
  });

  test('the wait is dated from the material, so a refresh cannot defer the notice', async ({ page }) => {
    // A carve that started 30s ago, with a 10s threshold. Dating from the material
    // means the notice is already due and lands on the first poll. Dating from
    // when the watch armed -- the old behaviour -- would make the professor wait
    // another full 10s, and every further refresh would reset it again.
    //
    // COUNTER-EXAMPLE (proven by injection): set `const startedAt = Date.now()`
    // and this goes red on the 3s deadline below.
    await stub(page, { mats: [mat('m0', TITLE_A, 30_000)], slowAfterMs: 10_000 });
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 3_000 });
  });
});

test.describe('whose wait is it', () => {
  test('one carve is not named, because one carve is not ambiguous', async ({ page }) => {
    await stub(page);
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });
    // The copy Reynolds sees on Thursday is unchanged.
    await expect(page.locator('#dzMsg')).not.toContainText(TITLE_A);
  });

  test('two carves name the material the notice is about', async ({ page }) => {
    await stub(page, { mats: [mat('m0', TITLE_A), mat('m1', TITLE_B)] });
    await openWatching(page, ['m0', 'm1']);

    // COUNTER-EXAMPLE (proven by injection): make dzLabel return '' unconditionally
    // and this goes red -- the box says "this is taking longer" about neither.
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });
    await expect(page.locator('#dzMsg')).toContainText(/Lecture [12] /);
  });

  test('a pinned notice outranks a sibling pass-N message', async ({ page }) => {
    const box = await stub(page, { mats: [mat('m0', TITLE_A), mat('m1', TITLE_B)] });
    box.attempt = 1;
    await openWatching(page, ['m0', 'm1']);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });

    // Record every WRITE, not every repaint and not the final state.
    //
    // Two instruments were wrong before this one. A final-state assertion passes on
    // the broken build, because the announcing watch re-pins within one interval and
    // the flicker has healed by the time you look. A MutationObserver is also wrong:
    // its callback is microtask-batched and reads textContent at callback time, so a
    // value written and overwritten in the same tick never appears -- which is
    // exactly the shape of this defect. Both were green against the un-guarded
    // build. Shadowing the instance's textContent setter catches every assignment,
    // including the ones that are immediately painted over.
    await page.evaluate(() => {
      window.__dzSeen = [];
      const el = document.getElementById('dzMsg');
      const desc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
      Object.defineProperty(el, 'textContent', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(v) { window.__dzSeen.push(String(v)); desc.set.call(this, v); },
      });
    });

    // A new decompose pass starts while the notice is pinned.
    box.attempt = 2;
    await page.waitForTimeout(SLOW * 4);

    // COUNTER-EXAMPLE (proven by injection): drop the `&& !dzPinned` guard on the
    // pass-N startDz and this goes red -- the box swaps to "Refining the plan",
    // the announcing watch re-pins seconds later, and it flickers between the two.
    const seen = await page.evaluate(() => window.__dzSeen);
    expect(seen.join(' | ')).not.toContain('Refining the plan');
    await expect(page.locator('#dzMsg')).toContainText(NOTICE);
  });
});

test('a slow decompose that eventually finishes still lands', async ({ page }) => {
  const box = await stub(page);
  await openWatching(page);
  await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });

  // The server finishes at minute nine. Never giving up must not mean never landing.
  box.mats[0].status = 'published';
  await expect(page.locator('#decomposing')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('#probe-m0')).toBeVisible();
  await expect(page.locator('#probe-state')).not.toContainText('finish building');
});

test('a genuine failure still reports as a failure', async ({ page }) => {
  // Fork C (call the timeout a failure) was rejected -- but the REAL failure path
  // must not have been softened into silence on the way past it.
  //
  // It has to fail MID-carve: a material already 'failed' in the list never arms a
  // watch at all, so setting it up front would test nothing and quietly pass.
  const box = await stub(page);
  await openWatching(page);
  box.mats[0].status = 'failed';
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
  box.mats[0].status = 'failed';

  // COUNTER-EXAMPLE (proven by injection): drop the
  // `!$('probe-state').classList.contains('err')` guard and this goes red -- the
  // probe copy overwrites 'Could not reach the server'.
  await expect(page.locator('#probe-state')).toContainText('Could not reach the server', { timeout: 15_000 });
  await page.waitForTimeout(500);
  await expect(page.locator('#probe-state')).toContainText('Could not reach the server');
});


// ---------------------------------------------------------------------------
// THE CLOCK (2026-09-16). Silence is what makes a four-minute wait read as a
// broken page. These pin the two true things the box can say -- how long it has
// been, and which attempt it is on -- and the one thing it must not: a number
// that looks like completion.
// ---------------------------------------------------------------------------

const USUAL = 'usually about five minutes';

test.describe('how long have I been waiting', () => {
  test('the elapsed clock is on screen during a carve, and it ticks', async ({ page }) => {
    // Threshold far off: this is the ORDINARY wait, not the long-wait notice.
    await stub(page, { slowAfterMs: 60_000 });
    await openWatching(page);

    // COUNTER-EXAMPLE (proven by injection): delete the startDzClock() call in
    // watchDecomposing and this goes red -- #dzElapsed stays empty, :empty
    // collapses it, and the professor is back to a bare spinner.
    const clock = page.locator('#dzElapsed');
    await expect(clock).toBeVisible({ timeout: 5_000 });
    await expect(clock).toContainText(USUAL);
    await expect(clock).toContainText(/\d+:\d\d elapsed/);

    // It is a CLOCK, not a stamp printed once. Two seconds of wall time must move it.
    const first = await clock.textContent();
    await page.waitForTimeout(2200);
    expect(await clock.textContent()).not.toBe(first);
  });

  test('past the usual five minutes it says so, and keeps counting', async ({ page }) => {
    // A carve that started six minutes ago. The page dates the wait from the
    // material, so this is what a professor who refreshes at minute six sees.
    await stub(page, { mats: [mat('m0', TITLE_A, 360_000)], slowAfterMs: 60_000 });
    await openWatching(page);

    // COUNTER-EXAMPLE (proven by injection): make renderDzElapsed always append
    // the 'usually ...' suffix and this goes red -- the box would claim a wait
    // already half over again is still the normal one.
    const clock = page.locator('#dzElapsed');
    await expect(clock).toContainText('longer than the usual about five minutes', { timeout: 5_000 });
    await expect(clock).toContainText('still working');
    await expect(clock).toContainText(/^6:/);
  });

  test('a second attempt is visible even while the long-wait notice is pinned', async ({ page }) => {
    // This is the gap the clock line closes. #dzMsg deliberately refuses to show
    // pass-N over a pinned notice (spec 12 above), so before there was a second
    // line a retry during a long wait was completely invisible -- the professor
    // had no way to learn his carve had restarted.
    const box = await stub(page);
    box.attempt = 1;
    await openWatching(page);
    await expect(page.locator('#dzMsg')).toContainText(NOTICE, { timeout: 15_000 });

    box.attempt = 2;
    // COUNTER-EXAMPLE (proven by injection): drop the attempt clause from
    // renderDzElapsed and this goes red while #dzMsg stays -- correctly -- pinned.
    await expect(page.locator('#dzElapsed')).toContainText('attempt 2 of 3', { timeout: 15_000 });
    await expect(page.locator('#dzMsg')).toContainText(NOTICE);
  });

  test('the first attempt is not announced as an attempt', async ({ page }) => {
    // The negative case for the one above. "Attempt 1 of 3" invents a worry on
    // the path that is working exactly as intended.
    const box = await stub(page, { slowAfterMs: 60_000 });
    box.attempt = 1;
    await openWatching(page);
    await expect(page.locator('#dzElapsed')).toContainText(USUAL, { timeout: 5_000 });
    await page.waitForTimeout(FAST * 4);
    await expect(page.locator('#dzElapsed')).not.toContainText('attempt');
  });

  test('the clock stops and clears when the probe lands', async ({ page }) => {
    // A ticking interval that outlives its box is a leak, and a stale '4:10
    // elapsed' left in the DOM is worse -- it is what the next probe's box would
    // open on before the first repaint.
    const box = await stub(page, { slowAfterMs: 60_000 });
    await openWatching(page);
    await expect(page.locator('#dzElapsed')).toBeVisible({ timeout: 5_000 });

    // Record every WRITE to the line, not its final value. Checking the text after
    // the fact is green on the broken build: the interval survives, but with the
    // watch gone renderDzElapsed writes '' anyway, so the leak repairs its own
    // evidence within a second. The same instrument the pinned-notice spec uses,
    // for the same reason.
    await page.evaluate(() => {
      window.__elapsedWrites = 0;
      const el = document.getElementById('dzElapsed');
      const desc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
      Object.defineProperty(el, 'textContent', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(v) { window.__elapsedWrites += 1; desc.set.call(this, v); },
      });
    });

    box.mats[0].status = 'published';
    await expect(page.locator('#decomposing')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('#dzElapsed')).toBeHidden();
    expect(await page.evaluate(() => document.getElementById('dzElapsed').textContent)).toBe('');

    // COUNTER-EXAMPLE (proven by injection): delete the stopDzClock() call from
    // stopDz and this goes red -- the interval keeps firing once a second over a
    // page with no carve on it.
    const after = await page.evaluate(() => window.__elapsedWrites);
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => window.__elapsedWrites)).toBe(after);
  });

  test('the clock never runs backwards when the older probe lands first', async ({ page }) => {
    // #decomposing is one box and its clock belongs to the OLDEST carve. Without a
    // high-water mark, that carve finishing drops the readout from 5:0x to 0:0x --
    // and a clock that restarts itself is exactly the "something just broke"
    // reading this whole indicator exists to remove.
    const box = await stub(page, {
      mats: [mat('m0', TITLE_A, 300_000), mat('m1', TITLE_B, 0)],
      slowAfterMs: 60_000,
    });
    await openWatching(page, ['m0', 'm1']);

    const clock = page.locator('#dzElapsed');
    await expect(clock).toContainText(/^5:/, { timeout: 5_000 });

    box.mats[0].status = 'published';   // the five-minute carve lands; the fresh one keeps going
    await page.waitForTimeout(2500);   // longer than the 1s clock tick, so a repaint has happened

    // COUNTER-EXAMPLE (proven by injection): drop the Math.max(raw, dzElapsedFloor)
    // clamp in renderDzElapsed and this goes red -- the line reads 0:0x.
    await expect(page.locator('#decomposing')).toBeVisible();
    const mins = Number((await clock.textContent()).match(/^(\d+):/)[1]);
    expect(mins).toBeGreaterThanOrEqual(5);
  });

  test('the clock is reachable on a phone-height viewport', async ({ page }) => {
    // A layout claim needs a real browser at a short viewport (CLAUDE.md). The
    // indicator sits above the material list on the probes view; at 390x620 the
    // whole box has to be on screen without scrolling, because a professor who
    // cannot see the clock is in exactly the silence this work removes.
    await page.setViewportSize({ width: 390, height: 620 });
    await stub(page, { slowAfterMs: 60_000 });
    await openWatching(page);

    const clock = page.locator('#dzElapsed');
    await expect(clock).toBeVisible({ timeout: 5_000 });
    const box = await clock.boundingBox();
    expect(box).not.toBeNull();
    expect(box.y + box.height).toBeLessThanOrEqual(620);
    // ...and it does not push the page sideways.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
