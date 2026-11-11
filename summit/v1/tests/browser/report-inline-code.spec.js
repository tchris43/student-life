// @covers L38
// The learner's probe report showed raw backticks — "`ba555`" — wherever its text went
// through gvEsc instead of marked (Taylor, 2026-11-11): the gap list, the card chips,
// the per-principle rows in arrBuild, and the misconception card's belief / fix / why.
// Those parts now render inline code spans only (gvCode: escape everything, then turn
// `x` into <code>x</code>) — never full Markdown or HTML from model text.
//
// Counter-example (run): point the call sites back at gvEsc → the first test goes red.
// The second test pins the safety half: a <script> inside backticks stays text.

const { test, expect } = require('@playwright/test');

const CARDS = [
  {
    kind: 'misconception', principle_id: 'regex_pieces', label: '`ba555` matches `[abc]+_?[5-8]{3}`',
    principle: 'Regex pieces: `[abc]+` and `ba555`', belief: 'You said `ba555` is a full match.',
    explanation: 'The `_?` is optional, but `[5-8]{3}` needs exactly three digits from 5 to 8.',
    connection: 'It predicts `fullmatch` succeeds where it fails.', score: 41, match_status: 'matched',
  },
  { kind: 'gap', principle_id: 'link_walker', label: 'When `a is Link.empty`, the loop must stop', principle: 'A walker stops at `Link.empty`', score: 22, match_status: 'absence' },
  { kind: 'held', principle_id: 'tree_structure', label: '`t.branches` holds whole trees', principle: '`t.branches` holds whole trees', score: 95, match_status: 'no_misconception' },
];

async function openReport(page, cards) {
  await page.route('**/api/me/menu', (r) => r.fulfill({ json: { isPaying: false, projectsEnabled: true, menu: [], settings: [] } }));
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: {
    status: 'ready', studentReport: '# What surfaced\n\nProse.', transfer: { title: 'CS 111' },
    principleGaps: [], gapClasses: [], lectureScore: 60, cards,
  } }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [{ role: 'user', content: 'ba555 matches', id: 1 }] } }));
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#report .arr')).toBeVisible({ timeout: 10_000 });
}

test('given a report blurb containing `x`, when it renders, then it shows as code with no backticks visible', async ({ page }) => {
  await openReport(page, CARDS);
  const report = page.locator('#report');
  await expect(report.locator('code', { hasText: 'ba555' }).first()).toBeVisible();
  expect(await report.innerText(), 'a raw backtick is on the report screen').not.toContain('`');
  // The misconception card itself (belief, fix, why) — reached through the stepper.
  const go = page.locator('#arrGo');
  if (await go.count()) {
    await go.click();
    const card = page.locator('.rep');
    await expect(card.locator('code', { hasText: '_?' }).first()).toBeVisible();
    expect(await card.innerText(), 'a raw backtick is on the misconception card').not.toContain('`');
  }
});

test('given report text with HTML inside backticks, when it renders, then it is shown as text, never run', async ({ page }) => {
  let alerted = false;
  page.on('dialog', async (d) => { alerted = true; await d.dismiss(); });
  await openReport(page, [{ ...CARDS[1], principle: 'Run `<img src=x onerror=alert(1)>` here' }, CARDS[2]]);
  await expect(page.locator('#report code', { hasText: '<img src=x onerror=alert(1)>' }).first()).toBeVisible();
  expect(alerted).toBe(false);
});
