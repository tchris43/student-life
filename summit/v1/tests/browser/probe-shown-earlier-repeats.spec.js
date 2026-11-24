// @covers L36
// "Shown earlier" re-rendered the previous QUESTION above the new one, so the tutor
// looked like it repeated itself (Taylor, CS 111 walk 2026-11-11). The pin was built to
// keep a diagram or table in view after its turn rolls into history; it also pinned any
// message with a code block or inline `code` — which is every CS 111 question — so each
// answered question came straight back on screen.
//
// Counter-example (run): put `pre, code` back in carriesArtefact → the first test goes red.
// The second test pins the pin's real job: a diagram/table still stays in view.

const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
};
const sse = (text) => 'data: ' + JSON.stringify({ type: 'token', content: text }) + '\n\ndata: {"type":"done"}\n\n';

async function scan(page, replies) {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' } } }));
  let n = 0;
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(replies[n++]) }));
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow')).toContainText(replies[0].split('\n')[0]);
  await page.locator('#input .cmp-line').first().click();
  await page.keyboard.type('it prints 6 5 4');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#turnNow')).toContainText(replies[1].split('`')[0].trim());
}

test('given an answered question that contained code, when the next question arrives, then the old question is not shown again on screen', async ({ page }) => {
  const Q1 = 'What does this print?\n\n```python\nx = [6, 4, 4]\nx[1] = 5\nprint(*x)\n```\n\nAnd why does `x[1]` change it?';
  const Q2 = 'Good. Now, what does `small = small = pillow.Box()` do?';
  await scan(page, [Q1, Q2]);
  await expect(page.locator('#turnPinned')).toBeHidden();
  // CHANGED 2026-11-24 (L46): Q2 here is a prose follow-up with no code block, so Q1 now
  // STAYS in the current turn above it (students lost parts 2-4 when it rolled away). What
  // this test guards is the repeat: Q1 must appear exactly ONCE, never copied back.
  await expect(page.getByText('What does this print?')).toHaveCount(1);
});

test('given an answered question that showed a table, when the next question arrives, then the table stays in view under "Shown earlier"', async ({ page }) => {
  const Q1 = 'Here are three runs:\n\n| n | result |\n|---|---|\n| 1 | 2 |\n| 2 | 4 |\n\nWhat rule produced them?';
  const Q2 = 'Looking at the table above, what would n = 3 give?';
  await scan(page, [Q1, Q2]);
  await expect(page.locator('#turnPinned')).toBeVisible();
  await expect(page.locator('#turnPinned table')).toBeVisible();
});
