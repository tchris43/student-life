// THE REPORT SCREEN AFTER AUTO-REPORT — driven in a real browser (2026-09-01).
//
// REPLACES tests/browser/probe-share-rungs.spec.js, which pinned the three-rung
// sharing ask. Taylor ruled 2026-09-01 that a completed probe reports the learner's
// name and gaps to their professor automatically: no rungs, no end-of-probe ask, no
// anonymous option, no post-hoc control of any kind.
//
// WHY A NEW FILE RATHER THAN AN EDITED ONE. Every test in the old file asserted the
// existence of a control that is now gone, so nothing in it could survive as a
// meaningful assertion — and a file named for three rungs that asserts there are none
// is a trap for whoever greps it next.
//
// WHAT THIS PINS, and why each half matters:
//   * THE LINE IS THERE. Removing the control without saying anything would leave the
//     learner guessing whether their results went anywhere. They are entitled to know
//     the send happened.
//   * THE CONTROL IS NOT. This is the regression that actually costs something.
//     Privacy policy §7 states plainly that results already sent cannot be un-told,
//     so any button in this spot — even a well-meaning "stop sharing" — would promise
//     a retraction the product cannot perform. The learner's real out is the §2.3
//     alternative assignment, taken INSTEAD of using Summit, upstream of this screen.
//   * A PROJECT PROBE STILL SAYS NOTHING. A learner's own project probe has no
//     professor audience, and telling them their results reached a professor who does
//     not exist is the same class of false sentence the old rung blurbs were written
//     to avoid.
//
// COUNTER-EXAMPLES (each injected, run, observed RED, then reverted — see the report):
//   - Make renderShareAsk() return before setting el.text -> the line test goes red.
//   - Re-add a single .share-btn to #shareRungsResult -> the no-control test goes red.
//   - Drop the `shareMode === 'none'` guard in renderShareAsk() -> the project-probe
//     test goes red.
//
// WHAT IT DOES NOT CATCH: whether a learner understands the sentence, and whether the
// professor actually received anything. The first needs Taylor's eyes; the second is
// pinned server-side in tests/unit/probe-v2-prof-report.test.js.
//
// Run: npx playwright test tests/browser/probe-auto-report.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT } = require('./helpers/scroll.js');

// The ruled wording (public/probe.html SHARE_RESULT_LINE). Duplicated deliberately:
// this spec's job is to check what a HUMAN reads, so importing the constant would let
// a silent reword pass on both sides at once.
const LINE = 'Your results have gone to your professor, under the name you gave.';

const REPORT = {
  status: 'ready',
  studentReport: '## Where you are\n\nYou can run the recursion but not say why it terminates.',
  principleGaps: [{ principle_id: 'p1', score: 40 }],
  shareMode: 'named_gaps',
};

async function stub(page, { result = REPORT } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: result }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({
    json: { turns: [{ id: 't1', role: 'assistant', content: 'Walk me through it.' }] },
  }));
}

test('the report states that the results went to the professor', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.goto('/probe.html?sessionId=probe-v2-done');

  await expect(page.locator('#shareAskResult')).toBeVisible();
  await expect(page.locator('#shareAskResultText')).toHaveText(LINE);
});

// THE LOAD-BEARING ONE. Every interactive descendant is counted, not just the old
// .share-btn class, so a regression that rebuilds the ask with different markup is
// caught too.
test('and offers no control to change or take back what was sent', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.goto('/probe.html?sessionId=probe-v2-done');
  await expect(page.locator('#shareAskResult')).toBeVisible();

  expect(await page.locator('#shareRungsResult .share-btn').count(),
    'the sharing rungs must not come back').toBe(0);
  expect(await page.locator('#shareAskResult button, #shareAskResult input, #shareAskResult select').count(),
    'no control of ANY kind belongs in this block — §7 says the send cannot be undone').toBe(0);
  // The gear that reopened the ask is gone from the markup entirely.
  expect(await page.locator('#shareCollapsedResult').count(), 'the reopen gear is deleted, not hidden').toBe(0);
  await expect(page.locator('#shareAskResultText'), 'and the copy must not imply a retraction')
    .not.toContainText('change');
});

// The scan screen never carried the ask after 2026-08-27, and must not regain it.
test('no sharing control anywhere on the scan screen', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { status: 'in_progress', shareMode: 'named_gaps' } });
  await page.goto('/probe.html?sessionId=probe-v2-live');
  await expect(page.locator('#messages')).toContainText('Walk me through it');

  expect(await page.locator('#shareAsk').count(),
    'the consent control must not sit on top of the question').toBe(0);
  await expect(page.locator('#shareAskResult')).toBeHidden();
});

test('a probe with no professor audience says nothing at all', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { ...REPORT, shareMode: 'none' } });
  await page.goto('/probe.html?sessionId=probe-v2-project');
  await expect(page.locator('#report')).toContainText('Where you are');
  await expect(page.locator('#shareAskResult'),
    'a project probe has no professor — claiming otherwise would be false').toBeHidden();
});
