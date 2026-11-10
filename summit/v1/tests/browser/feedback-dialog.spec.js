// THE FEEDBACK BOX ON THE SCAN AND THE REPORT (Taylor 2026-11-09, friendly-tester
// build): a short text box, saved with the student's session id. On the report it
// asks "Is anything in this report wrong?".
//
// What this pins, from the page side: every way in opens the box, Send posts to
// /api/feedback with THIS scan's session id, and the student is told it was sent.
// The server side (the row carries the session id) is
// tests/trusted/feedback-saved-with-session.test.js.
//
// Counter-example: drop `sessionId` from the fbSend body and the posted-body
// assertions go red.
const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

const SUPA = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
    + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
};
const CARDS = [
  { kind: 'misconception', label: 'Belief 1', principle: 'Loops', belief: 'You said range(3) includes 3.',
    said: 'it goes to 3', fix: 'range stops before its argument.', principle_id: 'P1', score: 40, quote_turn: 1 },
  { kind: 'held', label: 'Held idea', principle_id: 'P2', score: 90 },
];
const RESULT = { status: 'ready', studentReport: 'prose', cards: CARDS, transfer: { title: 'Loops' },
  principleGaps: [], gapClasses: [], lectureScore: 70 };

function captureFeedback(page) {
  const posts = [];
  return page.route('**/api/feedback', async (r) => {
    posts.push(JSON.parse(r.request().postData() || '{}'));
    return r.fulfill({ json: { success: true } });
  }).then(() => posts);
}

async function sendFrom(page, opener, text) {
  await opener.click();
  const dialog = page.locator('#fbDialog');
  await expect(dialog).toBeVisible();
  await page.locator('#fbText').fill(text);
  await page.locator('#fbSend').click();
  await expect(page.locator('#fbStatus')).toHaveText(/sent/i);
  await page.locator('#fbCancel').click();
  await expect(dialog).toBeHidden();
}

test('report: arrival map and note stepper both ask "Is anything in this report wrong?" and send the session id', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: RESULT }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  const posts = await captureFeedback(page);
  await page.goto('/probe.html?sessionId=sess-report-1');
  await expect(page.locator('.arr')).toBeVisible();

  const ask = page.getByRole('button', { name: 'Is anything in this report wrong?' });
  await sendFrom(page, ask.first(), 'The loops note is wrong.');
  await expect(page.locator('#fbQ')).toHaveText('Is anything in this report wrong?');

  await page.locator('#arrGo').click();
  await expect(page.locator('.rep')).toBeVisible();
  await sendFrom(page, page.locator('.rep').getByRole('button', { name: 'Is anything in this report wrong?' }), 'Still wrong.');

  expect(posts.map((p) => [p.sessionId, p.page, p.message])).toEqual([
    ['sess-report-1', 'probe-report', 'The loops note is wrong.'],
    ['sess-report-1', 'probe-report', 'Still wrong.'],
  ]);
});

test('scan: the Feedback link by the answer box sends the session id', async ({ page }) => {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 'sess-scan-1', disclosure: { mode: 'none' } } }));
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"What does range(3) give you?"}\n\ndata: {"type":"done"}\n\n' }));
  const posts = await captureFeedback(page);
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#messages')).toContainText('What does range(3) give you?');

  await sendFrom(page, page.locator('#fbChatOpen'), 'The question is confusing.');
  expect(posts).toEqual([expect.objectContaining({ sessionId: 'sess-scan-1', page: 'probe-scan', message: 'The question is confusing.' })]);
});
