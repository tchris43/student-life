// @covers L50
// Coding-review design talk (Taylor walk 2026-12-01): "make it just a scrollable message chat
// rather than hiding previous responses", and "from this screen it should be easy to go to the
// upload screen ... record in VS Code and then upload".
// Only a coding review changes. A Gap-Finder session keeps the single focused card, with the
// earlier exchange rolled into the quiet history above it, and never sees an upload link.
const { test, expect } = require('@playwright/test');
const { beginNamed } = require('./helpers/probe-start.js');
const { SHORT } = require('./helpers/scroll');

const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
};
const sse = (text) => 'data: ' + JSON.stringify({ type: 'token', content: text }) + '\n\ndata: {"type":"done"}\n\n';
const Q1 = 'Walk me through how you would store the players.';
const Q2 = 'And what should happen with an empty name?';

async function talk(page, pedagogy) {
  await page.setViewportSize(SHORT);
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' }, ...(pedagogy ? { pedagogy } : {}) } }));
  const replies = [Q1, Q2];
  let n = 0;
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(replies[n++]) }));
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow')).toContainText(Q1);
  await page.locator('#input .cmp-line').first().click();
  await page.keyboard.type('a list of dicts');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#turnNow')).toContainText(Q2);
}

test('given a coding-review talk, when the second question arrives, then the first question and the answer are still in the one chat', async ({ page }) => {
  await talk(page, 'codereview');
  await expect(page.locator('#turnNow')).toContainText(Q1);
  await expect(page.locator('#turnNow')).toContainText('a list of dicts');
  await expect(page.locator('#turnPast')).toBeHidden();
  await expect(page.locator('#chatScreen')).toHaveAttribute('data-pedagogy', 'codereview');
});

test('given a Gap-Finder session, when the second question arrives, then the first one is rolled into the history above (unchanged)', async ({ page }) => {
  await talk(page, null);
  await expect(page.locator('#turnPast')).toContainText(Q1);
  await expect(page.locator('#turnNow')).not.toContainText(Q1);
  await expect(page.locator('#chatScreen')).not.toHaveAttribute('data-pedagogy', /./);
});

async function resumed(page, pedagogy) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/s9/result', (r) => r.fulfill({ json: { status: 'results_delayed', shareMode: 'none', ...(pedagogy ? { pedagogy } : {}) } }));
  await page.goto('/probe.html?sessionId=s9');
}

test('given a coding-review talk that is over, when the result screen shows, then it says record in VS Code then upload, and links to the upload page for this session', async ({ page }) => {
  await resumed(page, 'codereview');
  const panel = page.locator('#codeUploadNext');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('VS Code');
  await expect(panel).toContainText('BYU CS Code Recorder');
  await expect(panel.locator('a')).toHaveAttribute('href', '/code-upload.html?session=s9');
});

test('given a Gap-Finder result screen, then there is no upload panel', async ({ page }) => {
  await resumed(page, null);
  await expect(page.locator('#resultScreen')).toBeVisible();
  await expect(page.locator('#codeUploadNext')).toBeHidden();
});

// The problem comes first, and there is a way to skip the talk (Taylor 2026-12-01).
const SPEC = "Write a small console app that keeps a sports team's roster. Each player has a name and a jersey number.";
async function startWith(page, extra) {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' }, ...extra } }));
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(Q1) }));
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow')).toContainText(Q1);
}

test('given a coding-review start with a spec, when the talk opens, then the problem is shown above the first question with a link that skips to the upload page', async ({ page }) => {
  await startWith(page, { pedagogy: 'codereview', spec: SPEC });
  await expect(page.locator('#specCard')).toBeVisible();
  await expect(page.locator('#specText')).toHaveText(SPEC);
  await expect(page.locator('#skipTalk')).toHaveAttribute('href', '/code-upload.html?session=s1');
});

test('given a Gap-Finder start, then there is no problem card and no skip link', async ({ page }) => {
  await startWith(page, {});
  await expect(page.locator('#specCard')).toBeHidden();
});
