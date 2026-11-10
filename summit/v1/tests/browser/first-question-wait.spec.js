// THE FIRST QUESTION TAKES ABOUT A MINUTE, AND THE SCREEN SAYS SO.
//
// Taylor 2026-11-09 (friendly-tester build): "Loading message while the first
// question is prepared (it takes about 60 s): 'Preparing your first question, about
// a minute…'. No blank screen."
//
// The model is held open (the /api/chat route never answers), which is the minute a
// learner actually waits. The line must be on screen while it is held, and gone once
// the question lands.
//
// Counter-example: drop the label from streamTurn's first-question branch and the
// first assertion goes red -- the bubble shows only three dots.
const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');

const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
};
const WAIT_LINE = 'Preparing your first question, about a minute…';

test('while the first question is prepared, the learner is told it takes about a minute', async ({ page }) => {
  // A fresh learner: no scan of theirs on this link yet (else the page resumes it).
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' } } }));
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route('**/api/chat', async (r) => {
    await held;   // the minute the model takes
    return r.fulfill({ status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"token","content":"What does range(3) give you?"}\n\ndata: {"type":"done"}\n\n' });
  });
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);

  await expect(page.locator('#messages')).toContainText(WAIT_LINE);

  release();
  await expect(page.locator('#messages')).toContainText('What does range(3) give you?');
  await expect(page.locator('#messages')).not.toContainText(WAIT_LINE);
});
