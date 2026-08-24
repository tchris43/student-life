// Browser spec for the plan-approval screen (#315) — public/plan-curation.js.
//
// WHY A BROWSER AND NOT A UNIT TEST. Per CLAUDE.md § "Layout claims need a browser":
// scrolling and horizontal overflow are things the browser COMPUTES from a whole
// ancestor chain, and reading the CSS cannot settle either one. Three probe.html
// fixes shipped as "done" on a page that was still unscrollable, which is why this
// file drives real wheel events instead of scrollIntoView().
//
// The renderer is called DIRECTLY with a fixture plan — the same function index.html's
// proposal_ready branch calls — so no design session, project, or auth is faked. That
// is the whole reason it was extracted out of the SSE handler.
//
// The fixture is Scott's own example from #315 (Isaiah 44), including his exact cards.
const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll.js');

const PLAN = {
  headline: "Here's your plan: covering Yet Now Reversal and First and Last.",
  movements: [
    {
      unit_id: 'u1_yet_now',
      label: 'Movement 1 — Yet Now Reversal',
      session_index: 1,
      dependents: [{ unit_id: 'u2_first_last', label: 'Movement 2 — First and Last' }],
      cards: [
        { leaf_key: 'lf_1a', cue: 'The endearing name given beside Jacob in 44:2', kernel: 'Jesurun (Jeshurun)' },
        { leaf_key: 'lf_1b', cue: 'Meaning of Jesurun', kernel: 'the upright one' },
        { leaf_key: 'lf_1c', cue: 'The only other book where Jeshurun occurs', kernel: 'Deuteronomy (32:15; 33:5, 26)' },
      ],
    },
    {
      unit_id: 'u2_first_last',
      label: 'Movement 2 — First and Last',
      session_index: 1,
      dependents: [],
      cards: [
        { leaf_key: 'lf_2a', cue: 'The two titles the Lord claims in 44:6', kernel: 'the first and the last' },
        // The horizontal-overflow case, and it has to be an UNBREAKABLE token to be
        // one: a flex child defaults to min-width:auto, i.e. its min-CONTENT width,
        // which for ordinary prose is just the longest word — prose wraps fine without
        // min-width:0 and pins nothing. A long unspaced string cannot shrink, so only
        // min-width:0 + overflow-wrap:anywhere keeps it inside the viewport. Real
        // sources carry these: transliterations, URLs, chemical names, OCR run-ons.
        // NOTE: hyphens are break opportunities, so a hyphenated string wraps on its own
        // and pins nothing — the token has to be genuinely unbreakable.
        { leaf_key: 'lf_2b', cue: 'What the idol-maker forgets while he warms himself at the fire', kernel: 'YeshurunLoYaduVeloYavinuKiTachMeReotEneihemMehaskilLibotamVeloYashivElLibo' },
      ],
    },
  ],
  restorable: [
    { leaf_key: 'lf_3a', cue: 'The name of the king called by name in 44:28', kernel: 'Cyrus', unit_id: 'u3_cyrus', unit_label: 'Movement 3 — The Shepherd Named' },
  ],
  unmetFlags: [],
  skippedCards: [{ leaf_key: 'lf_3a', label: 'anything', reason: 'you showed you know it' }],
};

// Mount the real renderer on a bare page, with applyEdit stubbed to return whatever
// the test wants next. No server round-trip: this spec is about what the DOM does.
async function mount(page, plan = PLAN, nextPlan = null) {
  // /?demo=1 skips the auth gate (index.html:116) — the alternative is faking a
  // Supabase token just to load a file that has nothing to do with auth.
  //
  // The tour is BLOCKED AT THE NETWORK, not torn down after the fact: it mounts
  // asynchronously, so a teardown inside evaluate() races it and the full-page overlay
  // reappears mid-test and swallows clicks. Aborting the request is deterministic.
  await page.route('**/driver.js.iife.js', (r) => r.abort());
  await page.goto('/?demo=1');
  await page.evaluate(({ plan, nextPlan }) => {
    document.body.innerHTML = '';
    document.body.className = '';
    const title = document.createElement('p');
    title.id = 'test-title';
    const box = document.createElement('div');
    box.id = 'test-box';
    // A realistic container: the live one sits inside a chat column, not a full page.
    box.style.cssText = 'max-width:720px;padding:14px;';
    document.body.appendChild(title);
    document.body.appendChild(box);
    window.__edits = [];
    window.renderPlanCuration({
      box,
      titleEl: title,
      plan,
      applyEdit: async (body) => { window.__edits.push(body); return nextPlan; },
    });
  }, { plan, nextPlan });
}

// --- what Scott asked to SEE -----------------------------------------------------

test('movements render under their human titles, with no raw unit_id on screen', async ({ page }) => {
  await mount(page);
  await expect(page.locator('.plan-movement').first().locator('p').first())
    .toHaveText('Movement 1 — Yet Now Reversal');
  // Scott's complaint, verbatim: the old screen "leaks internal unit_ids to the learner".
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('u1_yet_now');
  expect(body).not.toContain('u2_first_last');
});

test('cards render as cue → kernel', async ({ page }) => {
  await mount(page);
  await expect(page.locator('.plan-card').first())
    .toContainText('The endearing name given beside Jacob in 44:2 → Jesurun (Jeshurun)');
});

test('there is no Cards-Skipped section, even though the server still sends one', async ({ page }) => {
  await mount(page);
  const body = await page.locator('body').innerText();
  expect(body).not.toContain('Cards skipped');
  expect(body).not.toContain('you showed you know it');
});

// --- the edits -------------------------------------------------------------------

test('the × on a card asks the server to suppress that leaf', async ({ page }) => {
  await mount(page);
  await page.locator('.plan-card[data-leaf-key="lf_1b"] .plan-cut-card').click();
  expect(await page.evaluate(() => window.__edits))
    .toEqual([{ action: 'suppress_card', leafKey: 'lf_1b' }]);
});

test('cutting a movement with dependents NAMES them and waits for a confirm', async ({ page }) => {
  await mount(page);
  const messages = [];
  page.on('dialog', (d) => { messages.push(d.message()); d.dismiss(); });
  await page.locator('.plan-movement[data-unit-id="u1_yet_now"] .plan-cut-movement').click();
  expect(messages.join('')).toContain('Movement 2 — First and Last');
  // Dismissed → nothing was sent. This is the guard Scott insisted on: "Do NOT ship a
  // naive movement-delete."
  expect(await page.evaluate(() => window.__edits)).toEqual([]);
});

test('confirming the cascade sends the cut', async ({ page }) => {
  await mount(page);
  page.on('dialog', (d) => d.accept());
  await page.locator('.plan-movement[data-unit-id="u1_yet_now"] .plan-cut-movement').click();
  expect(await page.evaluate(() => window.__edits))
    .toEqual([{ action: 'cut_movement', unitId: 'u1_yet_now' }]);
});

test('a movement with NO dependents cuts without a prompt', async ({ page }) => {
  await mount(page);
  let prompted = false;
  page.on('dialog', (d) => { prompted = true; d.accept(); });
  await page.locator('.plan-movement[data-unit-id="u2_first_last"] .plan-cut-movement').click();
  expect(prompted).toBe(false);
  expect(await page.evaluate(() => window.__edits))
    .toEqual([{ action: 'cut_movement', unitId: 'u2_first_last' }]);
});

test('the restore box finds a dropped card by text and adds it back', async ({ page }) => {
  await mount(page);
  await page.locator('#plan-restore-search').fill('cyrus');
  await expect(page.locator('.plan-restore-hit')).toHaveCount(1);
  await page.locator('.plan-restore-hit .plan-restore-add').click();
  expect(await page.evaluate(() => window.__edits))
    .toEqual([{ action: 'restore_card', leafKey: 'lf_3a' }]);
});

test('a one-character query lists nothing — it would match the whole pool', async ({ page }) => {
  await mount(page);
  await page.locator('#plan-restore-search').fill('c');
  await expect(page.locator('.plan-restore-hit')).toHaveCount(0);
});

// --- layout: the half that only a browser can answer ------------------------------

test('the whole plan is reachable by WHEEL at a short viewport', async ({ page }) => {
  // scrollIntoView() would pass here even under overflow:hidden — see helpers/scroll.js.
  await page.setViewportSize(SHORT);
  await mount(page);
  await expectBottomReachable(page, 'body', '#plan-restore-search');
});

test('nothing scrolls sideways on a phone, long kernels included', async ({ page }) => {
  // The lf_2b card is the counter-example: remove min-width:0 from the card's text span
  // and this test goes red while every unit test stays green.
  await page.setViewportSize(PHONE);
  await mount(page);
  await expectNoHorizontalOverflow(page);
});
