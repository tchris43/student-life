// @covers L31
//
// THE BUG (persona run 2026-11-10, staging): on challenge.html a brand-new interview
// shows the interviewer's greeting, and the student's FIRST message fails with "That
// message did not go through." Resending fails the same way. Only a reload clears it.
//
// WHY: openInterview() pushed the greeting into `convo` as an ASSISTANT turn, so the
// first /api/chat body began with the assistant. server.js rejects any history whose
// first message is not the user's (400 first_message_not_user, server.js ~2195) — the
// gate that stops a client injecting fake assistant turns. A reload "fixed" it only
// because the greeting is never persisted, so the replayed history started empty.
//
// Given a new challenge interview showing the greeting,
// when the student sends their first message,
// then the interviewer replies.
//
// /api/chat goes to the REAL local server first: it validates the history before any
// auth gate (see probe-resume-send.spec.js "the REAL server rejects…"), so a history the
// server refuses comes back as the server's own 400. Only a history it ACCEPTS is then
// answered by a stub reply, since this test has no real session or model.
//
// Counter-example (seen red 2026-11-10): push the greeting into `convo` again in
// openInterview() → the reply never appears and the status reads "That message did
// not go through."
const { test, expect } = require('@playwright/test');
const { SHORT } = require('./helpers/scroll');

const GREETING = 'Hi, welcome. The problem is beside the chat, so take a moment to read it.';
const PROBLEM = {
  title: 'Quiet Stretch', statement: 'Find the longest quiet stretch.',
  function_name: 'longest_quiet', params: [{ name: 'nums' }, { name: 'k' }], returns: 'int',
  constraints: ['1 <= len(nums)'], examples: [{ input: { nums: [1, 2], k: 1 }, output: 1, explanation: 'x' }],
};


test('a new challenge interview: the first message after the greeting gets a reply', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ status: 404, json: { error: 'not_found' } }));
  await page.route('**/api/probe/v2/material/*/status', (r) => r.fulfill({ json: { status: 'published' } }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { sessionId: 'probe-v2-new', opening: GREETING } }));
  await page.route('**/api/challenge/sessions/*/problem', (r) => r.fulfill({ json: PROBLEM }));
  const bodies = [];
  await page.route('**/api/chat', async (r) => {
    const body = JSON.parse(r.request().postData());
    bodies.push(body);
    const real = await r.fetch();
    if (real.status() === 400) return r.fulfill({ response: real });   // the server's own refusal
    return r.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"token","content":"Tell me more."}\n\ndata: {"type":"done"}\n\n' });
  });

  await page.goto('/challenge.html?materialId=m1');
  await page.click('#startBtn');
  await expect(page.locator('#msgs .su-msg').first()).toHaveText(GREETING);   // the greeting IS shown

  await page.fill('#box', 'I would slide a window over it.');
  await page.click('#sendBtn');

  await expect(page.locator('#msgs .su-msg').last()).toHaveText('Tell me more.');
  await expect(page.locator('#ivStatus')).toHaveText('');
  expect(bodies).toHaveLength(1);
});
