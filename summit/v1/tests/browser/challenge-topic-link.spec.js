// challenge.html?topic=<text>&difficulty=<Easy|Medium|Hard> — a link that sets what the
// student's own generated problem is about (Taylor 2026-11-10, option A: every student
// generates their own problem, so a shared link carries the topic, not a material).
//
// Given a link with topic T and difficulty D,
// when the student starts,
// then generateProblem is called with focus T and difficulty D.
//
// Two halves, because the request crosses one border: the PAGE must send T and D, and
// the SERVER must hand them to the generator. The first test drives the real page in a
// browser; the second runs startChallengeMaterial (what POST /api/challenge/problems
// calls) with a fake generator, which is the call the assertion names.
//
// [ASSUMED] the link PREFILLS the picker and the student still presses "Write my
// problem" — no generation (paid, 5/day cap) fires just from opening a link, and a
// reload after generating lands on ?materialId, never a second problem.
//
// Counter-examples (seen red 2026-11-10, before the page read the link):
//   - ignore ?topic → body.focus is '' instead of T.
//   - ignore ?difficulty → body.difficulty is 'Medium' instead of 'Hard'.
//   - a difficulty outside Easy|Medium|Hard is NOT passed through (stays Medium).
const { test, expect } = require('@playwright/test');
const { startChallengeMaterial } = require('../../lib/probe/modes/challenge/material.js');

const TOPIC = 'two pointers on sorted arrays';

async function stubPage(page, bodies) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/challenge/problems', async (r) => {
    bodies.push(JSON.parse(r.request().postData()));
    await r.fulfill({ status: 202, json: { ok: true, materialId: 'm-new' } });
  });
  await page.route('**/api/probe/v2/material/*/status', (r) => r.fulfill({ json: { status: 'decomposing' } }));
}

test('a topic link sends its topic and difficulty when the student starts', async ({ page }) => {
  const bodies = [];
  await stubPage(page, bodies);
  await page.goto(`/challenge.html?topic=${encodeURIComponent(TOPIC)}&difficulty=Hard`);
  await expect(page.locator('#vPick')).toBeVisible();
  await page.click('#pickBtn');
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toMatchObject({ audience: 'self', focus: TOPIC, difficulty: 'Hard' });
});

test('a difficulty the picker does not offer is ignored, not passed through', async ({ page }) => {
  const bodies = [];
  await stubPage(page, bodies);
  await page.goto(`/challenge.html?topic=graphs&difficulty=Impossible`);
  await page.click('#pickBtn');
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]).toMatchObject({ focus: 'graphs', difficulty: 'Medium' });
});

test('the server hands the topic and difficulty to the generator', async () => {
  const generated = [];
  let resolveRun;
  const ran = new Promise((ok) => { resolveRun = ok; });
  const db = {
    countChallengeMaterialsSince: async () => 0,
    createProbeMaterial: async () => 'm-new',
    setProbePayload: async () => {}, setProbeMaterialTitle: async () => {}, publishProbeMaterial: async () => {},
    markProbeMaterialFailed: async () => {},
  };
  await startChallengeMaterial({ ownerUserId: 'u', audience: 'self', difficulty: 'Hard', focus: TOPIC }, {
    db,
    generate: async (args) => { generated.push(args); return { title: 'x' }; },
    runInBackground: (fn) => { Promise.resolve(fn()).then(resolveRun); },
  });
  await ran;
  expect(generated).toEqual([{ difficulty: 'Hard', focus: TOPIC, userId: 'u' }]);
});
