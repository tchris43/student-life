// @covers L48
// ENTER SENDS, SHIFT+ENTER ADDS A LINE — EVERYWHERE (#393 item 2, Taylor's decision 2026-11-24).
// Three ways Enter misbehaved before this:
//   - on the closing problem (probe + tutor chat) Enter only added a line, unlike every other turn;
//   - in the probe, Enter while Summit was still replying was swallowed: no send, no line, no word;
//   - on a phone there is no Shift key, so Enter-sends left no way to write a second line at all.
// Taylor: "Enter must NEVER silently do nothing." While a reply is in flight Enter adds the line
// and a short "wait for the reply" note shows.
// [ASSUMED, flagged to Taylor] Phones (no hover, coarse pointer): Enter adds a line, Send sends.
//
// Counter-example (run it): put `enterSends: () => !transferPending` back in probe.html's
// CodeComposer.attach -> the closing-problem test goes red (the answer is never submitted).

const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }), signOut: async () => ({}) } }) };',
};
const sse = (events) => ({
  status: 200, contentType: 'text/event-stream',
  body: events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
});

async function startProbe(page, chatHandler) {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' } } }));
  await page.route('**/api/chat', chatHandler);
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
}
const composerValue = (page) => page.evaluate(() => document.getElementById('input').value);

test('given the probe closing problem, when the student presses Enter, then the answer is submitted', async ({ page }) => {
  const submitted = [];
  await page.route('**/api/probe/v2/transfer', (r) => {
    submitted.push(JSON.parse(r.request().postData() || '{}'));
    r.fulfill({ status: 500, json: { error: 'stub' } });
  });
  await startProbe(page, (r) => r.fulfill(sse([
    { type: 'token', content: 'That covers the scan.' },
    { type: 'transfer_problem', problem: 'Count the ways to climb n stairs.' },
    { type: 'done' },
  ])));
  await page.waitForSelector('#chatScreen[data-mode="transfer"]');
  await page.locator('#input .cmp-line').first().click();
  await page.keyboard.type('memo keyed on n');
  await page.keyboard.press('Enter');
  await expect.poll(() => submitted.length).toBe(1);
  await expect(page.locator('#answerHint')).toContainText('Shift+Enter for a new line');
});

test('given Summit is still replying, when the student presses Enter, then a new line is added and a wait note shows', async ({ page }) => {
  let calls = 0;
  await startProbe(page, (r) => {
    calls += 1;
    if (calls === 1) return r.fulfill(sse([{ type: 'token', content: 'First question?' }, { type: 'done' }]));
    // the second reply never arrives during this test: Summit is "still replying"
  });
  await expect(page.locator('#turnNow')).toContainText('First question?');
  await page.locator('#input .cmp-line').first().click();
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');               // sends; the reply hangs
  await expect.poll(() => calls).toBe(2);
  await page.locator('#input .cmp-line').first().click();
  await page.keyboard.type('b');
  await page.keyboard.press('Enter');               // must not be swallowed
  await page.keyboard.type('c');
  expect(await composerValue(page)).toBe('b\nc');
  await expect(page.locator('#answerHint')).toContainText('Wait for the reply');
  expect(calls).toBe(2);
});

test('given a phone (no Shift key), when the student presses Enter, then a new line is added and nothing is sent', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, isMobile: true, hasTouch: true, viewport: { width: 390, height: 620 } });
  const page = await ctx.newPage();
  try {
    let calls = 0;
    await startProbe(page, (r) => { calls += 1; r.fulfill(sse([{ type: 'token', content: 'First question?' }, { type: 'done' }])); });
    await expect(page.locator('#turnNow')).toContainText('First question?');
    await page.locator('#input .cmp-line').first().click();
    await page.keyboard.type('1. 13');
    await page.keyboard.press('Enter');
    await page.keyboard.type('2. CS');
    expect(await composerValue(page)).toBe('1. 13\n2. CS');
    expect(calls).toBe(1);
    await expect(page.locator('#answerHint')).toContainText('Tap Send');
  } finally { await ctx.close(); }
});

test('given the tutor chat, when it opens, then the hint under the box says Enter sends and Shift+Enter adds a line', async ({ page }) => {
  await page.goto('/?demo=1');
  await expect(page.locator('#enterHint')).toBeVisible();
  await expect(page.locator('#enterHint')).toHaveText('Enter to send · Shift+Enter for a new line');
});

test('given the tutor chat closing problem, when the student presses Enter, then the answer is sent, not turned into a new line', async ({ page }) => {
  await page.route('**/api/chat', () => { /* hold the reply; only the send matters */ });
  await page.goto('/?demo=1');
  await page.waitForFunction(() => typeof window.enterCloseAnswerMode === 'function');
  await page.evaluate(() => window.enterCloseAnswerMode());
  // focus(), not click(): demo mode lays its welcome layer over the chat, and this
  // test is about what Enter does, not about reaching the box.
  await page.locator('#userInput .cmp-line').first().focus();
  await page.keyboard.type('my final answer');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.getElementById('userInput').value)).toBe('');
  await expect(page.locator('#closeAnswerNote')).toContainText('Enter submits');
});
