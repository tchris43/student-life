// @covers L47
// LINE BREAKS LOST IN A MULTI-LINE ANSWER (#390 item 2, #393). Noah's answer was saved as
// "1. 132. CS111": he typed "1. 13", a new line, "2. CS111", and was scored on 132.
// Cause (reproduced 2026-11-24): on WebKit (Safari, and every browser on an iPhone) a new
// line inside the answer box is a nested <div>, and the composer read each line with
// textContent, which drops those boundaries. Chromium and Firefox insert a "\n" and were fine.
// The composer is shared, so the main tutor chat had the same loss.
//
// Runs in BOTH engines: launched by hand, because the project config is Chromium-only.
// Counter-example (run it): in public/lib/code-composer.js put `const t = b.textContent;`
// back in getMarkdown -> the WebKit test goes red ("1. 132. CS1113. x").

const { test, expect } = require('@playwright/test');

const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
};
const sse = (t) => 'data: ' + JSON.stringify({ type: 'token', content: t }) + '\n\ndata: {"type":"done"}\n\n';

async function probePage(playwright, engine, baseURL) {
  const browser = await playwright[engine].launch();
  const page = await browser.newPage({ baseURL });
  const sent = [];
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'none' } } }));
  await page.route('**/api/chat', (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    const last = (body.messages || []).slice(-1)[0];
    if (last && last.role === 'user') sent.push(last.content);
    r.fulfill({ status: 200, contentType: 'text/event-stream', body: sse('Give all three parts.') });
  });
  await page.goto('/probe.html?materialId=m1');
  await page.locator('#testerNameInput').fill('Alex Whitmore');
  await page.locator('#beginBtn').click();
  await expect(page.locator('#turnNow')).toContainText('Give all three parts.');
  sent.length = 0;   // drop the automatic "Begin." turn
  return { browser, page, sent };
}

for (const engine of ['webkit', 'chromium']) {
  test(`given a student on ${engine}, when they type three lines with Shift+Enter between them and send, then the sent answer keeps both line breaks and shows them on screen`, async ({ playwright, baseURL }) => {
    const { browser, page, sent } = await probePage(playwright, engine, baseURL);
    try {
      await page.locator('#input .cmp-line').first().click();
      await page.keyboard.type('1. 13');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('2. CS111');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('3. x');
      await page.locator('#sendBtn').click();
      await expect.poll(() => sent.length).toBe(1);
      expect(sent[0]).toBe('1. 13\n2. CS111\n3. x');
      const shown = await page.locator('#turnNow .message.user').last().innerText();
      expect(shown.trim().split('\n')).toEqual(['1. 13', '2. CS111', '3. x']);
    } finally { await browser.close(); }
  });
}
