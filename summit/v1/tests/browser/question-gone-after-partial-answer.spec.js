// @covers L46
// THE QUESTION DISAPPEARS AFTER A PARTIAL ANSWER (CS 111 pilot, Nov 18-21; #390 item 1, #393).
// 11 students wrote some form of "I can't see the rest of the questions now". Every one came
// right after they SENT an answer to part 1 of a multi-part question and the tutor replied with
// a short follow-up ("And the other three?"). The page rolled the whole question (code + parts
// 1-4) into the history above and scrolled to the follow-up, so parts 2-4 were off screen.
// Examples on prod: probe-v2-128af9a9 msg 25434, probe-v2-bf966a33 msg 25524.
//
// Visible = inside the viewport AND above the answer box, measured by bounding box. Not
// toBeVisible(): Playwright calls an element scrolled off screen "visible", which is the bug.
//
// Counter-example (run it): in probe.html rollTurn(), drop the keep-the-current-problem branch
// so every element rolls into history again -> the first two tests go red ("part 4 is off screen").
// The third test pins the L36 rule this must not undo: a NEW problem still replaces the old one.

const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
};
const sse = (text) => 'data: ' + JSON.stringify({ type: 'token', content: text }) + '\n\ndata: {"type":"done"}\n\n';

// The pilot's real opening question, shape for shape.
const TREE_Q = 'Here are two trees:\n\n```python\nfern = Tree(9, [Tree(2, [Tree(5)]), Tree(7)])\n'
  + 'elm  = Tree(4, [Tree(6, [Tree(1), Tree(3)]), fern])\n```\n\n'
  + 'Give me the value of each of these, and walk me through how you got it:\n\n'
  + '1. `len(elm.branches)`\n2. `elm.branches[1].branches[0].label`\n'
  + '3. `elm.branches[0].branches[1].is_leaf()`\n4. `fern is elm.branches[1]`';
const FOLLOW_UP = 'And the other three?';
const NEXT_PROBLEM = 'Moving on. Same trees, new function:\n\n```python\ndef total(t):\n'
  + '    return t.label + sum([total(b) for b in t.branches])\n```\n\nWhat does `total(elm)` return?';

async function scan(page, replies) {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' } } }));
  let n = 0;
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(replies[n++]) }));
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow')).toContainText('Here are two trees');
}

async function answer(page, text, expectReply) {
  await page.locator('#input .cmp-line').first().click();
  await page.keyboard.type(text);
  await page.locator('#sendBtn').click();
  await expect(page.locator('#turnNow')).toContainText(expectReply);
}

/** Is this element's box on screen, between the top of the viewport and the answer box? */
async function onScreen(locator, page) {
  const box = await locator.boundingBox();
  const inputTop = await page.locator('.input-area').evaluate((el) => el.getBoundingClientRect().top);
  return !!box && box.y >= 0 && box.y + box.height <= inputTop;
}

for (const [name, vp] of [['phone', { width: 390, height: 620 }], ['short laptop', { width: 1280, height: 600 }]]) {
  test(`given a multi-part question with code (${name}), when the student answers part 1 and the tutor asks "and the other three?", then parts 2-4 are still on screen`, async ({ page }) => {
    await page.setViewportSize(vp);
    await scan(page, [TREE_Q, FOLLOW_UP]);
    await answer(page, '1. 2, length of the branches of elm', FOLLOW_UP);
    const part4 = page.locator('#messages li', { hasText: 'fern is elm.branches[1]' }).last();
    expect(await onScreen(part4, page), 'part 4 is off screen').toBe(true);
    const part2 = page.locator('#messages li', { hasText: 'elm.branches[1].branches[0].label' }).last();
    expect(await onScreen(part2, page), 'part 2 is off screen').toBe(true);
  });
}

test('given the student is on a follow-up, when the tutor poses a NEW problem with code, then the old question leaves the current turn (L36 holds)', async ({ page }) => {
  await scan(page, [TREE_Q, FOLLOW_UP, NEXT_PROBLEM]);
  await answer(page, '1. 2', FOLLOW_UP);
  await answer(page, '2. 2  3. True  4. True', 'Same trees, new function');
  await expect(page.locator('#turnNow')).not.toContainText('Here are two trees');
  await expect(page.locator('#turnPast')).toContainText('Here are two trees');   // history stays whole
  await expect(page.locator('#turnPinned')).toBeHidden();
});
