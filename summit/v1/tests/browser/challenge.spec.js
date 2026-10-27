// CM-16 / CM-17c — the practice-interview page (public/challenge.html), driven in a real
// browser at short viewports with REAL wheel events (CLAUDE.md "Layout claims need a
// browser"). Every API is stubbed: no model, no Jev, no database.
//
// Counter-examples (each was injected once and seen red):
//   - `.shell { overflow: hidden }`            → the End button and the review bottom are unreachable
//   - `.chat { overflow-y: hidden }`           → the latest message can't be wheeled to
//   - drop the `editor` field from the /api/chat body → "the editor is sent with every message" fails
const { test, expect } = require('@playwright/test');
const { SHORT, PHONE, expectBottomReachable, expectNoHorizontalOverflow } = require('./helpers/scroll');

const PROBLEM = {
  title: 'Quiet Stretch',
  statement: Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1}. ${'Readings arrive one per minute and you must find a long quiet stretch. '.repeat(4)}`).join('\n\n'),
  function_name: 'longest_quiet', params: [{ name: 'nums' }, { name: 'k' }], returns: 'int',
  constraints: Array.from({ length: 6 }, (_, i) => `constraint number ${i + 1}`).concat(['LAST CONSTRAINT']),
  examples: [{ input: { nums: [1, 2, 1, 0, 3], k: 3 }, output: 3, explanation: '[2,1,0]' }],
};
const TRANSCRIPT = { turns: Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: i === 29 ? 'LAST MESSAGE' : `Turn ${i + 1}. ${'Some thinking out loud about windows and sums. '.repeat(4)}` })) };
const REVIEW = {
  status: 'ready', pedagogy: 'challenge',
  review: {
    verdict: 'Hire', overall: 72, cap: null,
    areas: ['Problem solving', 'Communication', 'Coding', 'Testing'].map((label, i) => ({ id: label, label, p: 0.6 + i / 20, why: 'A reason. '.repeat(10) })),
    did_well: ['Named the window early', 'Traced an example'], work_on: ['State the cost sooner', 'Name edge cases first'],
    moves: Array.from({ length: 6 }, (_, i) => ({ key: true, said: `Quote ${i + 1}. `.repeat(8), correction_title: `Correction ${i + 1}`, true: i === 5 ? 'LAST MOMENT' : 'The fix, explained. '.repeat(8) })),
  },
};

async function stub(page, { result = { status: 'in_progress' }, onChat } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/challenge/sessions/*/problem', (r) => r.fulfill({ json: PROBLEM }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: TRANSCRIPT }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: result }));
  await page.route('**/api/chat', async (r) => {
    if (onChat) onChat(JSON.parse(r.request().postData()));
    await r.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"token","content":"Go on."}\n\ndata: {"type":"done"}\n\n' });
  });
}

for (const [name, size] of [['short laptop', SHORT], ['phone', PHONE]]) {
  test(`interview (${name}): the latest message, the end of the problem and the End button are all reachable by wheel`, async ({ page }) => {
    await page.setViewportSize(size);
    await stub(page);
    await page.goto('/challenge.html?materialId=m1&sessionId=s1');
    await expect(page.locator('#vInterview')).toBeVisible();
    const phone = size === PHONE;
    await expectBottomReachable(page, phone ? '.shell' : '#msgs', '#msgs .su-msg:last-child');
    // On a laptop the problem scrolls in its own panel. On a phone the panels stack into
    // one page with the problem ABOVE the chat, so it is read on the way down, not at the bottom.
    if (!phone) await expectBottomReachable(page, '#problem', '#problem li:last-child');
    await expectBottomReachable(page, '.shell', '#endBtn');
    await expectNoHorizontalOverflow(page);
  });

  test(`review (${name}): a long review can be wheeled to its last key moment`, async ({ page }) => {
    await page.setViewportSize(size);
    await stub(page, { result: REVIEW });
    await page.goto('/challenge.html?materialId=m1&sessionId=s1');
    await expect(page.locator('#verdict')).toHaveText('Hire · 72');
    await expectBottomReachable(page, '.shell', '.moment:last-child');
    await expectNoHorizontalOverflow(page);
  });
}

test('the editor contents and a fresh turn id ride with every message (U3, #158)', async ({ page }) => {
  await page.setViewportSize(SHORT);
  const bodies = [];
  await stub(page, { onChat: (b) => bodies.push(b) });
  await page.goto('/challenge.html?materialId=m1&sessionId=s1');
  await page.fill('#code', 'def longest_quiet(nums, k):\n    return 0');
  await page.fill('#box', 'first');
  await page.click('#sendBtn');
  await expect(page.locator('#msgs .su-msg').last()).toHaveText('Go on.');
  await page.fill('#box', 'second');
  await page.click('#sendBtn');
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[0].editor).toContain('def longest_quiet');
  expect(bodies[0].turnId).toBeTruthy();
  expect(bodies[1].turnId).not.toBe(bodies[0].turnId);
});

// ── the professor's class report for an interview (CM-17b, #164 item 15) ────────
async function stubClassReport(page, report) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u", email: "prof@example.edu" } } } }) } }) };',
  }));
  await page.route('**/api/**', (r) => {
    const u = r.request().url();
    if (u.includes('/reports')) return r.fulfill({ json: report });
    if (u.includes('/me/role')) return r.fulfill({ json: { instructor: true } });
    return r.fulfill({ json: {} });
  });
}

test('class report: an interview class shows verdict counts and area averages, never "no students have completed"', async ({ page }) => {
  await stubClassReport(page, { pedagogy: 'challenge', mode: 'aggregate_gaps', counts: { completed: 6, started: 7 },
    verdictCounts: { 'No hire': 1, 'Lean no hire': 1, Hire: 3, 'Strong hire': 1 }, areaAverages: [{ id: 'coding', label: 'Coding', average: 64, n: 6 }] });
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('#courseContext')).toHaveText('6 students finished the interview · 1 started, not finished');
  await expect(page.locator('#state')).toContainText('Hire: 3');
  await expect(page.locator('#state')).toContainText('Coding: 64 / 100');
  // COUNTER-EXAMPLE: drop the challenge branch in renderLive and the page says no one has completed.
});

test('class report: below 5 finishers the professor sees why there are no numbers yet', async ({ page }) => {
  await stubClassReport(page, { pedagogy: 'challenge', mode: 'aggregate_gaps', counts: { completed: 2, started: 3 }, aggregateWithheld: { reason: 'cohort_too_small', need: 5, have: 2 } });
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('#state')).toContainText('once 5 students have finished (2 so far)');
});
