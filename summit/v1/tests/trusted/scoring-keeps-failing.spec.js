// TRUSTED TEST — named by Taylor 2026-11-09. Ledger: docs/trusted.md.
//
//   GIVEN scoring keeps failing,
//   WHEN  the student finishes the scan,
//   THEN  they see the two-stage message (ruling #175) instead of waiting forever:
//         ~90s  "This is taking longer than usual. Your answers are saved, and your
//                report will show up on your dashboard when it's ready. You can leave
//                this page."
//         once recovery has really run out (ruling #176)
//               "We couldn't finish scoring. Try again."
//
// WHAT IS REAL HERE, AND WHAT IS NOT.
//   Real: the shipped probe.html (its stage table, its poll loop, its failure screen),
//   and the shipped server logic for the result read and the Try-again button —
//   lib/probe/engine.js's readResult and rescore are called in THIS process for every
//   request the page makes, so the page sees exactly the JSON the server would send.
//   Stubbed: the database row and the Scorer. The row is a finished scan stuck in
//   scoring with no live claim — the state a Scorer leaves behind after all three of
//   its attempts fail (markResultsDelayed clears the claim). Every re-score the
//   recovery fires "fails" the same way: it returns and the row does not change.
//   Clocks: the page's display clock runs 20x (its own __SCORING_CLOCK_SCALE seam);
//   the server's clock is moved forward explicitly, because the recovery spacing is
//   five real minutes per attempt.
//
// Runs in the deploy gate's TRUSTED tier (tests/run-gate.js), on mock AI, no paid calls.
const { test, expect } = require('@playwright/test');
const engine = require('../../lib/probe/engine.js');

const SESSION = '11111111-1111-4111-8111-111111111111';
const USER = 'u-trusted';
const LEAVE_OK = "This is taking longer than usual. Your answers are saved, and your report will show up on your dashboard when it's ready. You can leave this page.";
const GAVE_UP = "We couldn't finish scoring. Try again.";

// Run an engine handler the way Express would, and hand back { status, body }.
async function callEngine(handler, req, deps) {
  let out = { status: 200, body: null };
  const res = {
    status(code) { out.status = code; return this; },
    json(body) { out.body = body; return this; },
  };
  await handler(req, res, deps);
  return out;
}

test('given scoring keeps failing, when the student finishes the scan, then they see the two-stage message instead of waiting forever', async ({ page }) => {
  test.setTimeout(90_000);
  engine._resetRecoveryLedger();

  let serverNow = Date.now();
  const rescores = [];
  // The scan's scoring claim. A re-score takes it (atomic_begin_scoring stamps the
  // row) and, while scoring keeps failing, loses it again at once (markResultsDelayed
  // clears it). `holdClaim` models the one re-score the test lets keep running.
  let stamp = null;
  let holdClaim = false;
  const deps = {
    now: () => serverNow,
    isValidSessionId: (id) => id === SESSION,
    // Finished scan, scoring claim dead: every Scorer attempt failed.
    getProbeResult: async () => ({ userId: USER, phase: engine.PHASES.SCORING, scoringStartedAt: stamp, shareMode: 'none' }),
    // Scoring keeps failing: a re-score takes the claim and drops it again.
    retriggerScoring: async (sessionId) => {
      rescores.push(sessionId);
      stamp = holdClaim ? new Date(serverNow).toISOString() : null;
    },
  };
  const req = (method) => ({ method, user_id: USER, params: { sessionId: SESSION } });

  await page.addInitScript(() => { window.__SCORING_CLOCK_SCALE = 20; });
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  let resultPolls = 0;
  await page.route('**/api/probe/v2/*/result', async (r) => {
    resultPolls += 1;
    const { status, body } = await callEngine(engine.readResult, req('GET'), deps);
    return r.fulfill({ status, json: body });
  });
  await page.route('**/api/probe/v2/*/rescore', async (r) => {
    const { status, body } = await callEngine(engine.rescore, req('POST'), deps);
    return r.fulfill({ status, json: body || {} });
  });

  // The student has finished the scan and is on the scoring screen.
  await page.goto(`/probe.html?sessionId=${SESSION}`);
  const state = page.locator('#resultState');

  // Stage 1, at ~90s of waiting: tell them it's safe to leave.
  await expect(state).toHaveText(LEAVE_OK, { timeout: 20_000 });

  // Recovery runs on its real spacing: one re-score now, one five minutes later.
  serverNow += 6 * 60 * 1000;
  await expect.poll(() => rescores.length, { timeout: 30_000 }).toBe(engine.MAX_RECOVERY_ATTEMPTS);

  // The last re-score has only just started. It does a few database reads before it
  // takes the claim, so a poll in that gap sees "no claim, no attempts left" -- and
  // must still wait, because a score may be on its way (ruling #175). Hold two polls.
  const pollsAtLastRescore = resultPolls;
  // (A page that gave up stops polling, so stop waiting on polls if it already has.)
  await expect.poll(async () => resultPolls >= pollsAtLastRescore + 2 || (await state.innerText()).includes(GAVE_UP),
    { timeout: 30_000 }).toBe(true);
  await expect(state, 'gave up while the last re-score could still be starting').not.toContainText(GAVE_UP);

  // Stage 2, only once recovery has really run out: the last attempt has had its
  // full window and nobody holds the claim. The failure, with a way forward.
  serverNow += 6 * 60 * 1000;
  await expect(state).toContainText(GAVE_UP, { timeout: 30_000 });
  const tryAgain = page.getByRole('button', { name: 'Try again' });
  await expect(tryAgain).toBeVisible();
  expect(rescores.length, 'giving up must not fire extra re-scores').toBe(engine.MAX_RECOVERY_ATTEMPTS);

  // Try again really starts scoring once more, and the student is back on the wait.
  holdClaim = true;
  await tryAgain.click();
  await expect.poll(() => rescores.length, { timeout: 10_000 }).toBe(engine.MAX_RECOVERY_ATTEMPTS + 1);
  await expect(page.locator('#resultSpinner')).toBeVisible();
  await expect(state).not.toContainText(GAVE_UP);
});
