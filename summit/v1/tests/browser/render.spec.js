// Smoke test for markdown rendering in chat bubbles. Injects content directly
// via window.appendMessage instead of round-tripping through the chat endpoint
// — we're testing the renderer, not the streaming pipeline. Sample fixture
// drawn from a real tutor message in Taylor's 2026-05-06 JS-async session
// (covers triple-backtick code, inline backticks, bold, numbered list).
const { test, expect } = require('@playwright/test');

const SAMPLE_MARKDOWN = [
  "Here's a snippet. Tell me what's wrong with it:",
  '',
  '```javascript',
  'async function getUser(id) {',
  '  return { id, name: "Alice" };',
  '}',
  '',
  "app.get('/user/:id', async (req, res) => {",
  '  const user = await getUser(req.params.id);',
  '  res.json(user);',
  '});',
  '```',
  '',
  'You now have four diagnostic patterns:',
  '',
  '1. **Callback-in-async** — real work trapped in callback, outer function returns `undefined`',
  '2. **Hanging Promise** — missing `reject(err)` means errors vanish silently',
  "3. **Unhandled rejection** — `async` route with no `try/catch` and no `next(err)`",
  "4. **SSE lifecycle** — no `req.on('close', ...)` cleanup on disconnect",
].join('\n');

// Reaching the chat UI at all: bare `/` bounces to /intro.html unless the visitor
// is signed in OR is in Public Demo Mode. The old localStorage 'summit_consent'
// bypass this spec used stopped being the gate (index.html now checks the Supabase
// auth key, then a server-side consentSeenAt), so every test here was running
// against /intro.html — where window.appendMessage does not exist. ?demo=1 is the
// supported no-auth entry into the same chat UI, so use that rather than forging a
// session: this spec tests the RENDERER, and demo mode does not change it.
test.beforeEach(async ({ page }) => {
  await page.goto('/?demo=1');
  // appendMessage is what every test here drives; if the gate ever moves again,
  // fail HERE with a clear message instead of four confusing "not a function"s.
  await page.waitForFunction(() => typeof window.appendMessage === 'function');
});

test('assistant bubble renders markdown structure (desktop)', async ({ page }) => {
  await page.evaluate((md) => {
    window.appendMessage('assistant', md);
  }, SAMPLE_MARKDOWN);

  const bubble = page.locator('.message.assistant').last();

  // Triple-backtick block → <pre><code>
  await expect(bubble.locator('pre code')).toContainText('async function getUser');

  // Inline backticks → <code> inside list items
  await expect(bubble.locator('ol li code').first()).toBeVisible();

  // Bold → <strong>
  await expect(bubble.locator('strong').first()).toContainText('Callback-in-async');

  // Numbered list → <ol> with 4 items
  await expect(bubble.locator('ol > li')).toHaveCount(4);
});

test('plain content unchanged for user role', async ({ page }) => {
  await page.evaluate(() => {
    window.appendMessage('user', '**not bold** because user messages are plain');
  });
  const bubble = page.locator('.message.user').last();
  // Asterisks render literally; no <strong> element should appear
  await expect(bubble).toContainText('**not bold**');
  await expect(bubble.locator('strong')).toHaveCount(0);
});

test('mobile viewport: no horizontal page overflow, code blocks scroll internally', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.evaluate((md) => {
    window.appendMessage('assistant', md);
  }, SAMPLE_MARKDOWN);

  // Page itself must not scroll horizontally — would mean a child overflowed
  // its container. documentElement scrollWidth should equal viewport width.
  const overflow = await page.evaluate(() => ({
    pageScroll: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(overflow.pageScroll).toBeLessThanOrEqual(overflow.viewport);

  // <pre> must have overflow-x:auto so long code lines scroll inside the block
  // rather than pushing the bubble wider than the viewport.
  const preOverflowX = await page.locator('.message.assistant pre').first().evaluate(
    (el) => window.getComputedStyle(el).overflowX
  );
  expect(preOverflowX).toBe('auto');
});

test('falls back to plain text if marked is unavailable', async ({ page }) => {
  // Simulate marked failing to load by deleting the global before injecting
  await page.evaluate(() => {
    delete window.marked;
    window.appendMessage('assistant', '**should stay literal**');
  });
  const bubble = page.locator('.message.assistant').last();
  await expect(bubble).toContainText('**should stay literal**');
  await expect(bubble.locator('strong')).toHaveCount(0);
});
