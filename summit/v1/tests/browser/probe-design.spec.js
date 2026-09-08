// Browser tests for the professor's probe DESIGN session (#344 items 4 + 8).
//
// WHY THESE EXIST. Every claim below was made once from reading a diff, and every one
// of them was wrong in a way only a rendered page shows: the plan "reads cleanly" (it
// was an indented blob in a pre-wrap bubble), the budget buttons "appear when he needs
// them" (they reappeared under every later question), the confirm "is obviously the
// action" (it sat beside a live text box with no label saying which one to use).
//
// The stream is stubbed, so these test the PAGE, not the model — what a professor
// actually sees once the bytes arrive. The Intake and Architect decisions have their
// own unit tests; nothing here re-tests them.
//
// Run: npx playwright test tests/browser/probe-design.spec.js
const { test, expect } = require('@playwright/test');

const MATERIAL = { status: 'ready', designable: true, title: 'Hash tables', reportMode: 'named_gaps', payload: {} };

// One SSE frame per line, the shape writeSse emits.
const sse = (...events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');

const PLAN_DISPLAY = [
  '**Your probe touches 3 principles, about 14 minutes**',
  '',
  '1. **Computed address, not search** — everything downstream depends on it',
  '2. **Collision policy** — opens the degradation story',
  '3. **Conditional constant time** — closes the scan',
  '',
  '**Skipped — your call**',
  '',
  '- **Resize re-hashes** — not yet taught',
].join('\n');

async function stubMaterial(page) {
  await page.route('**/api/probe/v2/material/*/payload', (r) => r.fulfill({ json: MATERIAL }));
}

// ── the plan is a document, not a wall ────────────────────────────────
// COUNTER-EXAMPLE: render the plan with textContent instead of renderMarkdown and
// this fails — the list items come back as one paragraph of literal asterisks.
test('the plan renders as real markdown structure, not literal asterisks', async ({ page }) => {
  await stubMaterial(page);
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: sse({ type: 'plan', display: PLAN_DISPLAY, plan: { probe_mode: 'gapfinder' } }, { type: 'done' }),
  }));
  await page.goto('/probe-design.html?materialId=m1');
  // boot() opens the conversation with a turn of its own, so the stubbed frames
  // arrive once on load and once on this click. Assert on the LAST plan card --
  // the doubling is the page working, not something to paper over.
  await page.locator('#input').fill('a map of the class');
  await page.locator('#send').click();

  const plan = page.locator('.msg.plan').last();
  await expect(plan).toBeVisible();
  // Real elements, not characters: an ordered list with three items and a bullet list.
  await expect(plan.locator('ol > li')).toHaveCount(3);
  await expect(plan.locator('ul > li')).toHaveCount(1);
  await expect(plan.locator('strong').first()).toHaveText(/Your probe touches 3 principles/);
  // The tell for the old renderer.
  await expect(plan).not.toContainText('**');
});

// ── the confirm is a CHOICE, with both branches named ─────────────────
test('a displayed plan offers Publish and Change something, not one unlabelled button', async ({ page }) => {
  await stubMaterial(page);
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: sse({ type: 'plan', display: PLAN_DISPLAY, plan: { probe_mode: 'gapfinder' } }, { type: 'done' }),
  }));
  await page.goto('/probe-design.html?materialId=m1');
  await page.locator('#input').fill('a map of the class');
  await page.locator('#send').click();

  await expect(page.locator('#confirmBtn')).toHaveText('Publish this probe');
  await expect(page.locator('#reviseBtn')).toHaveText('Change something');
  // "Change something" hands the text box back rather than sending anything.
  await page.locator('#reviseBtn').click();
  await expect(page.locator('#confirmBar')).toBeHidden();
  await expect(page.locator('#input')).toBeFocused();
});

// ── the budget buttons render under the question ──────────────────────
// HONEST FLOOR, established by running the counter-example: replacing the buffering
// with a draw-on-arrival call does NOT fail this test, because `thinking()` has
// already put the bubble in the thread before the stream opens — so the buttons land
// after it either way. The buffering in the client is defensive, and the reason its
// comment gives ("they would appear above the question") does not actually occur.
// What this test does pin: the buttons render at all, carry the server's labels, and
// sit after the prose. Ordering under a future refactor is NOT covered.
test('budget buttons render beneath the question that asks it', async ({ page }) => {
  await stubMaterial(page);
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: sse(
      { type: 'choices', kind: 'budget', options: [
        { label: '14 minutes', detail: '3 of 12 principles — the principles the rest of the material sits on', send: '14 minutes — the principles the rest of the material sits on' },
        { label: '28 minutes', detail: '6 of 12 principles — the load-bearing half', send: '28 minutes — the load-bearing half' },
      ] },
      { type: 'delta', text: 'How much class time do you have?' },
      { type: 'done' },
    ),
  }));
  await page.goto('/probe-design.html?materialId=m1');
  await page.locator('#input').fill('a map of the class');
  await page.locator('#send').click();

  const buttons = page.locator('.dz-choices').last().locator('.dz-choice');
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toContainText('14 minutes');
  // ORDER: the question, then the buttons.
  const order = await page.locator('#thread').evaluate((t) => {
    const kids = [...t.children];
    return { q: kids.findIndex((k) => k.textContent.includes('How much class time')), b: kids.findIndex((k) => k.classList.contains('dz-choices')) };
  });
  expect(order.q).toBeGreaterThanOrEqual(0);
  expect(order.b).toBeGreaterThan(order.q);
});

// ── a publish that fails says WHY ─────────────────────────────────────
// This is the failure that read as "I clicked it and nothing happened."
test('no_plan_to_publish gets its own sentence, not "Something went wrong"', async ({ page }) => {
  await stubMaterial(page);
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: sse({ type: 'error', error: 'no_plan_to_publish' }, { type: 'done' }),
  }));
  await page.goto('/probe-design.html?materialId=m1');
  await page.locator('#input').fill('a map of the class');
  await page.locator('#send').click();
  await expect(page.locator('.msg.err').last()).toContainText('lost track of the plan');
  await expect(page.locator('.msg.err').last()).not.toContainText('Something went wrong');
});
