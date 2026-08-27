// THE THREE RUNGS, AT THE END — driven in a real browser (2026-08-27).
//
// TWO CHANGES THIS PINS, both Taylor's rulings on 2026-08-27.
//
// 1. THREE RUNGS, NOT TWO. "just that I finished / my gaps in the class totals, not
//    tied to me / my gaps with my name." The anonymous MIDDLE is what makes a
//    professor's class map work without identifying anyone. It quietly disappeared
//    when his privacy picker was removed: the ask used to offer `shareMode` vs
//    `completion`, and once every material was pinned to named_gaps that was two
//    buttons. The rung survived in the data model and in shapeProfReport; it had no
//    button. This is the button.
//
// 2. THE ASK MOVED TO THE END. It used to render the moment the scan opened, before
//    the learner had seen a single question — the other half of the walk complaint
//    ("this consent thing is annoying because it blocks the question"), and a request
//    for a decision at the moment the learner had least information. It now lives
//    only on the result screen, where they have just read their own report.
//
// AND ONE COUPLING WORTH ITS OWN TEST. The top rung's description depends on the NAME
// choice made before Begin. A learner who stayed anonymous can still share their
// specific gaps — they just arrive on the roster as "Anonymous" — and telling them
// their name goes with it would be false. This is the only place the page's two
// consent decisions meet, so it is the one most likely to drift.
//
// COUNTER-EXAMPLES (each injected, run, observed RED, then reverted — 2026-08-27):
//   - Drop `aggregate_gaps` from SHARE_RUNGS in public/probe.html -> 3 red / 3 green:
//     the three-rungs test, the middle-rung test, and the ceiling test. That is
//     change 1 re-broken, and it is exactly the state the morning's picker removal
//     left the page in.
//   - Make rungBlurb() ignore `testerName` and always return the named sentence ->
//     1 red / 5 green, the anonymous-learner test alone. That is the coupling
//     isolated from everything else on the page.
//   - Put a `#shareAsk` banner back into the chat column -> 1 red / 5 green, the
//     not-during-the-scan test alone. That is the walk complaint pinned rather than
//     merely commented.
//   - Make rungBlurb read the tab's `testerName` instead of the session's `hasName`
//     -> 1 red, the returning-NAMED-learner test alone. That is the intent-check
//     finding re-injected: it is invisible on the mint path and only appears on a
//     reload, which is why it needed its own test rather than a comment.
//
// Run: npx playwright test tests/browser/probe-share-rungs.spec.js

const { test, expect } = require('@playwright/test');
const { SHORT } = require('./helpers/scroll.js');
const { beginAnonymous } = require('./helpers/probe-start.js');

const REPORT = {
  status: 'ready',
  studentReport: '## Where you are\n\nYou can run the recursion but not say why it terminates.',
  principleGaps: [{ principle_id: 'p1', score: 40 }],
  shareMode: 'named_gaps',
  shareLevel: null,
};

async function stub(page, { result = REPORT, named = false } = {}) {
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

const rungs = (page) => page.locator('#shareRungsResult .share-btn');

// ── THE THREE RUNGS ─────────────────────────────────────────────────────────
test('the report offers all three rungs, most-shared first', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.goto('/probe.html?sessionId=probe-v2-done');

  await expect(page.locator('#shareAskResult')).toBeVisible();
  await expect(rungs(page)).toHaveCount(3);
  // Order is deliberate: the floor is read LAST, so the list does not lead with the
  // opt-out. Reversing it would make "just that I finished" the first thing a learner
  // sees, which is a nudge, not a neutral list.
  const levels = await rungs(page).evaluateAll((els) => els.map((e) => e.dataset.level));
  expect(levels).toEqual(['named_gaps', 'aggregate_gaps', 'completion']);
});

// THE MIDDLE RUNG IS THE POINT. It is what lets a professor see which ideas his class
// found hardest without identifying anyone, and it is the one that had no button.
test('the anonymous middle rung is really there, and submits its own level', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  let sent = null;
  await page.route('**/api/probe/v2/*/share-level', (r) => {
    sent = JSON.parse(r.request().postData() || '{}');
    return r.fulfill({ json: { ok: true, level: sent.level } });
  });
  await page.goto('/probe.html?sessionId=probe-v2-done');

  const mid = page.locator('#shareRungsResult .share-btn[data-level="aggregate_gaps"]');
  await expect(mid).toBeVisible();
  await expect(mid).toContainText('class totals');
  await expect(mid, 'the middle rung must promise no attribution').toContainText('nothing tied back to you');

  await mid.click();
  await expect.poll(() => sent && sent.level).toBe('aggregate_gaps');
});

// ── THE COUPLING WITH THE NAME CHOICE ───────────────────────────────────────
// A learner who stayed anonymous can still share their specific gaps. Telling them
// their name goes with those gaps would be a promise the roster does not keep — it
// renders them as "Anonymous", because that is what they chose.
test('the top rung tells an anonymous learner the truth about their name', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { ...REPORT } });
  // Arrive through the start screen so the page holds a real name decision, then let
  // the scan finish into the report.
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: { ok: true, sessionId: 'probe-v2-done', resumed: false, disclosure: { mode: 'named_gaps', notice: 'x' } },
  }));
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    // `to: 'scoring'` is what probe.html switches on (probe.html:2195) — the event
    // carries a destination, not a phase name.
    body: 'data: ' + JSON.stringify({ type: 'phase_transition', to: 'scoring' }) + '\n\n'
      + 'data: ' + JSON.stringify({ type: 'done' }) + '\n\n',
  }));
  await page.goto('/probe.html?materialId=m1');
  await beginAnonymous(page);

  const top = page.locator('#shareRungsResult .share-btn[data-level="named_gaps"]');
  await expect(top).toBeVisible({ timeout: 15000 });
  await expect(top, 'an anonymous learner must not be promised their name').toContainText('Anonymous');
  await expect(top).not.toContainText('next to your name');
});

// THE OTHER DIRECTION, and the one that is easy to lose. `testerName` is set only by
// this tab's start screen, so a learner who DID put their name on it and then reloads
// their report — or opens it from the professor's link, or comes back tomorrow — has
// no `testerName` in the page. Reading it there told them their gaps would be listed
// as "Anonymous" at the exact moment they were consenting, which is a false statement
// on a consent control. The fix is `hasName` off /result: a fact about the SESSION,
// not about the tab.
test('a NAMED learner returning to their report is told their name goes with it', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { ...REPORT, hasName: true } });
  await page.goto('/probe.html?sessionId=probe-v2-done');

  const top = page.locator('#shareRungsResult .share-btn[data-level="named_gaps"]');
  await expect(top).toBeVisible();
  await expect(top, 'a named learner must not be told they appear as Anonymous')
    .toContainText('next to your name');
  await expect(top).not.toContainText('Anonymous');
});

// And the converse on the same door: no stored name, no promise of one.
test('an anonymous learner returning to their report is told the same truth', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { ...REPORT, hasName: false } });
  await page.goto('/probe.html?sessionId=probe-v2-done');

  const top = page.locator('#shareRungsResult .share-btn[data-level="named_gaps"]');
  await expect(top).toContainText('Anonymous');
  await expect(top).not.toContainText('next to your name');
});

// ── AND NOT DURING THE SCAN ─────────────────────────────────────────────────
test('no share control anywhere on the scan screen', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: { ok: true, sessionId: 's1', resumed: false, disclosure: { mode: 'named_gaps', notice: 'x' } },
  }));
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: 'data: ' + JSON.stringify({ type: 'token', content: 'First question.' }) + '\n\n'
      + 'data: ' + JSON.stringify({ type: 'done' }) + '\n\n',
  }));
  await page.goto('/probe.html?materialId=m1');
  await beginAnonymous(page);
  await expect(page.locator('#messages')).toContainText('First question');

  // Not merely hidden — absent. A hidden control is one CSS rule away from being back
  // on top of the question.
  expect(await page.locator('#shareAsk').count()).toBe(0);
  expect(await page.locator('#chatScreen .share-ask').count()).toBe(0);
});

// ── THE CEILING STILL BINDS ─────────────────────────────────────────────────
// A rung above the session's own locked disclosed_mode must never be offered:
// choosing it would be a promise shapeProfReport's Math.min silently breaks. The pin
// makes this state rare, but the sessions locked lower than the pin are exactly the
// ones whose consent the write-once rule protects.
test('a session locked lower is offered only the rungs it can honour', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { ...REPORT, shareMode: 'aggregate_gaps' } });
  await page.goto('/probe.html?sessionId=probe-v2-capped');

  const levels = await rungs(page).evaluateAll((els) => els.map((e) => e.dataset.level));
  expect(levels, 'named_gaps must not be offered above the session ceiling')
    .toEqual(['aggregate_gaps', 'completion']);
});

test('a session that shares nothing is offered no control at all', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { result: { ...REPORT, shareMode: 'none' } });
  await page.goto('/probe.html?sessionId=probe-v2-silent');
  await expect(page.locator('#report')).toContainText('Where you are');
  await expect(page.locator('#shareAskResult'), 'a probe that shares nothing must ask nothing')
    .toBeHidden();
});
