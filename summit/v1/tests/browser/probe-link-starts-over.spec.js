// @covers L25
//
// BROWSER PIN for the probe-link fix (rulings #75/#84/#85, review follow-up 2026-10-05).
// The node verify tests lift enterFromProbeLink() out of probe.html and run it with
// fakes; nothing drove the real page through it. This does: a bare
// /probe.html?materialId= link, with /api/probe/v2/my-session mocked, must land the
// student on the right SCREEN.
//
//   my-session -> a report id         => the report (#resultScreen), no name box
//   my-session -> an in-progress id   => the chat with their answers, no name box
//   my-session -> null                => the start screen with the name box (today)
//
// COUNTER-EXAMPLE (run 2026-10-05): change the boot's `else if (materialId)
// { enterFromProbeLink(); }` to call showFreshStart() -> the report and in-progress
// cases go red (start screen shown), the null case stays green.
//
// Run: npx playwright test tests/browser/probe-link-starts-over.spec.js

const { test, expect } = require('@playwright/test');

const READY = {
  status: 'ready',
  studentReport: '**Probe Results**\n\nYou can build the recursion.',
  principleGaps: [{ principle_id: 'P1', score: 82, name: 'Recursion as a tree of subproblems' }],
  gapClasses: null, cards: null, transfer: null, lectureScore: 82,
  headline: 'You can build the recursion.', projectId: null, shareMode: 'none',
};

async function stubAuth(page) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
}

test('link -> my finished report: lands on the report, no name question', async ({ page }) => {
  let starts = 0;
  await stubAuth(page);
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: 'probe-v2-done-1' } }));
  await page.route('**/api/probe/v2/start', (r) => { starts += 1; return r.fulfill({ json: {} }); });
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: READY }));

  await page.goto('/probe.html?materialId=m1');
  await expect(page.locator('#resultScreen')).toBeVisible();
  await expect(page.locator('#startScreen')).toBeHidden();
  await expect(page.locator('#testerNameInput')).toBeHidden();
  expect(new URL(page.url()).searchParams.get('sessionId')).toBe('probe-v2-done-1');
  expect(starts).toBe(0);
});

test('link -> my half-finished scan: back in the chat with my answers, no name question', async ({ page }) => {
  let chatCalls = 0;
  await stubAuth(page);
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: 'probe-v2-live-1' } }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress', shareMode: 'none' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: {
    concepts: [{ id: 'p1', label: 'Base case' }], currentId: 'p1', closedIds: [], closedCount: 0, closedIn: {},
    probes: 1, cap: 2, scanTarget: 5, remaining: 4, covered: 1, typical: { low: 7, high: 10 },
    map: { nodes: [{ id: 'p1', label: 'Base case', state: 'current' }], edges: [] }, progress: null,
  } }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [
    { id: 1, role: 'assistant', content: 'What stops the recursion?' },
    { id: 2, role: 'user', content: 'The base case returns without calling itself.' },
  ] } }));
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({ status: 500, body: '' }); });

  await page.goto('/probe.html?materialId=m1');
  await expect(page.locator('#chatScreen')).toBeVisible();
  await expect(page.locator('#turnNow')).toContainText('The base case returns without calling itself.');
  await expect(page.locator('#testerNameInput')).toBeHidden();
  expect(chatCalls).toBe(0);
});

test('link -> nothing on file: the start screen asks for my name, as before', async ({ page }) => {
  await stubAuth(page);
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));

  await page.goto('/probe.html?materialId=m1');
  await expect(page.locator('#startScreen')).toBeVisible();
  await expect(page.locator('#testerNameInput')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('sessionId')).toBeNull();
});
