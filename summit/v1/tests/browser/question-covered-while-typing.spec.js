// @covers L53
// THE QUESTION IS COVERED WHILE THE STUDENT TYPES — project tutor chat (index.html).
// #390/#393 item 1. The probe page got its fix on 2026-11-24 (L46); students now go
// straight to projects, so the same complaint ("I can't see 2, 3 and 4") lands here.
// Reproduced 2026-12-04: the answer box grows UPWARD as the student types, and the
// message list above it shrinks without moving, so the last parts of a multi-part
// question slide under the box. Five typed lines covered parts 3-4 at 390x700 and
// 1280x620. Sending brings them back, matching "I cannot see the stuff anymore" ...
// "I can now".
//
// Visible = inside the message list's own visible box AND above the answer box, by
// bounding box. Not toBeVisible(): Playwright calls an element scrolled out of view
// "visible", which is the bug.
//
// Counter-example (run it): remove the keep-the-bottom-in-view ResizeObserver in
// index.html -> the two typing tests go red ("part 4 is covered").
//
// Run: npx playwright test tests/browser/question-covered-while-typing.spec.js
const { test, expect } = require('@playwright/test');

const TREE_Q = 'Here are two trees:\n\n```python\nfern = Tree(9, [Tree(2, [Tree(5)]), Tree(7)])\n'
  + 'elm  = Tree(4, [Tree(6, [Tree(1), Tree(3)]), fern])\n```\n\n'
  + 'Give me the value of each of these, and walk me through how you got it:\n\n'
  + '1. `len(elm.branches)`\n2. `elm.branches[1].branches[0].label`\n'
  + '3. `elm.branches[0].branches[1].is_leaf()`\n4. `fern is elm.branches[1]`';
const SUPA_STUB = 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }), '
  + 'onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) } }) };';

const PHONE = { width: 390, height: 700 };
const LAPTOP = { width: 1280, height: 620 };

async function openWithQuestion(page, viewport) {
  await page.setViewportSize(viewport);
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({ contentType: 'application/javascript', body: SUPA_STUB }));
  await page.route('**/api/setup-status', (r) => r.fulfill({ json: { ready: true } }));
  await page.goto('/?demo=1');
  await page.waitForFunction(() => typeof window.appendMessage === 'function');
  // The demo tour's overlay sits over the composer; this spec is about the chat, not the tour.
  await page.evaluate(() => document.querySelectorAll('.driver-overlay, .driver-popover').forEach((e) => e.remove()));
  await page.evaluate((q) => {
    window.appendMessage('assistant', q);
    const m = document.getElementById('messages'); m.scrollTop = m.scrollHeight;
  }, TREE_Q);
}

// Where the question's last part sits against the visible chat and the answer box.
function part4(page) {
  return page.evaluate(() => {
    const items = [...document.querySelectorAll('.message.assistant li')];
    const r = items[items.length - 1].getBoundingClientRect();
    const list = document.getElementById('messages').getBoundingClientRect();
    const box = document.getElementById('userInput').getBoundingClientRect();
    return { bottom: r.bottom, top: r.top, listTop: list.top, listBottom: list.bottom, boxTop: box.top };
  });
}

async function typeLines(page, n) {
  await page.locator('#userInput .cmp-line').first().click({ force: true });
  for (let i = 0; i < n; i += 1) {
    await page.keyboard.type(`part ${i + 1}: elm has two branches, so the length is 2 because`);
    await page.keyboard.press('Shift+Enter');
  }
}

for (const [name, vp] of [['phone', PHONE], ['short laptop', LAPTOP]]) {
  test(`given a four-part question on a ${name}, when the student types a five-line answer, then part 4 stays in view above the answer box`, async ({ page }) => {
    await openWithQuestion(page, vp);
    const before = await part4(page);
    expect(before.bottom, 'part 4 starts in view').toBeLessThanOrEqual(before.boxTop);
    await typeLines(page, 5);
    const after = await part4(page);
    expect(after.bottom, 'part 4 is covered by the answer box').toBeLessThanOrEqual(after.boxTop + 1);
    expect(after.bottom, 'part 4 is below the visible chat').toBeLessThanOrEqual(after.listBottom + 1);
    expect(after.top, 'part 4 scrolled off the top').toBeGreaterThanOrEqual(after.listTop - 1);
  });
}

// Found on staging 2026-12-04 in the Claude browser pane (390x700): a long line that
// wraps to three lines at once shrinks the list by ~76px in one step, and Chrome's own
// scroll anchoring fires a scroll event BEFORE the resize callback — which then read
// "not at the bottom" (54px gap) and stopped following. Pasting does the same.
test('given a four-part question on a phone, when the student pastes a long answer in one go, then part 4 stays in view', async ({ browser }) => {
  // A touch phone, as the pane emulated it (the page swaps its Enter rule on touch).
  const ctx = await browser.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await openWithQuestion(page, PHONE);
  await page.locator('#userInput .cmp-line').first().click({ force: true });
  await page.keyboard.insertText('part 3: first branch is the 6 tree, its second branch is Tree(3) which has no branches so is_leaf is True, and part 4 is the same object so True');
  const after = await part4(page);
  expect(after.bottom, 'part 4 is covered by the answer box').toBeLessThanOrEqual(after.boxTop + 1);
  expect(after.bottom, 'part 4 is below the visible chat').toBeLessThanOrEqual(after.listBottom + 1);
  await ctx.close();
});

test('given the student scrolled up to re-read, when they type, then the chat does not jump to the bottom', async ({ page }) => {
  await openWithQuestion(page, PHONE);
  for (let i = 0; i < 4; i += 1) {
    await page.evaluate((n) => window.appendMessage('assistant', `Filler turn ${n}. `.repeat(30)), i);
  }
  await page.evaluate(() => { document.getElementById('messages').scrollTop = 0; });
  await typeLines(page, 4);
  const top = await page.evaluate(() => document.getElementById('messages').scrollTop);
  expect(top, 'the chat jumped while the student was reading above').toBeLessThan(5);
});
