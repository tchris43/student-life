// @covers P7 (seeded from risk_register.md — claim not yet confirmed by a human)
// THE LEARNER IS ACTUALLY TOLD — driven in a real browser.
//
// REWRITTEN 2026-08-27, when the notice MOVED. It used to be a banner inside the
// chat column that persisted through the whole scan; it is now a block on the START
// screen, above the Begin button, and the in-chat banner is gone. Two reasons, and
// the second is the load-bearing one:
//
//   * Taylor's walk complained about the persistent banner twice — "the consent
//     thing is kinda annoying to see the entire time", "this consent thing is
//     annoying because it blocks the question". The new copy is LONGER, so leaving
//     it in the chat column would have been a straight regression on that.
//   * What it discloses is irreversible at Begin: the professor sees the student's
//     name and their completion the moment the scan starts, and no later choice
//     takes that back. A notice shown after Begin is shown after the only moment it
//     could have changed anything.
//
// The unit test beside this (tests/unit/probe-disclosure-notice.test.js) proves the
// SERVER holds the right sentence, and probe-prof-picker-removed.test.js proves the
// markup carries it character for character. Neither can prove a human sees it —
// "the server sends it" was true for months while every learner saw nothing. So this
// opens the page and looks.
//
// SHORT VIEWPORTS ON PURPOSE (CLAUDE.md, the layout rule). A block added above the
// primary button is exactly the change that pushes that button off the bottom of a
// laptop window, and a full-height viewport hides that by definition.
//
// WHEEL, NEVER scrollIntoView (helpers/scroll.js): overflow:hidden blocks the wheel
// but still accepts programmatic scrollTop, so scrollIntoViewIfNeeded() passes on a
// page no human can scroll.
//
// COUNTER-EXAMPLES (all injected and run 2026-08-27 — counts are what came back):
//   - Delete the #startDisclosure div from public/probe.html -> 3 red / 2 green.
//     The survivors are the two pure-ABSENCE checks (no persistent banner, nothing on
//     resume), which is right — they assert what must NOT be there. That is the
//     original "the learner is never told" bug, re-injected at the new door.
//   - Set `#startDisclosure { display: none }` -> the same 3 red / 2 green. Being in
//     the DOM is not being read, and this file cannot tell the two apart — which is
//     the point: it asserts what a human sees, not what the markup contains.
//   - Re-add the in-chat banner (an #disclosureNotice div back in .chat-col) -> 1 red
//     / 4 green, the no-persistent-banner test alone. That is Taylor's walk complaint
//     pinned as a test rather than as a comment.
//
// WHAT THIS FILE DOES NOT CATCH, stated plainly. It checks the notice is present,
// legible, above Begin, and that the button stays reachable at a short viewport. It
// does not judge whether the wording is understood, and it cannot see the resumed
// learner (who is shown nothing now, deliberately — they were told before they
// began, and there is no second Begin click to precede).
//
// Run: npx playwright test tests/browser/probe-disclosure.spec.js

const { test, expect } = require('@playwright/test');
// The stubbed student is signed in but has no probe on file. Without this the real
// /my-session answers 401 to the stub token, and since the 2026-10-06 review a 401
// (server refused the login) shows the signed-out card instead of the start screen.
// A spec that stubs my-session itself registers later, and the later route wins.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
});
const { SHORT, PHONE, expectBottomReachable, wheelToBottom } = require('./helpers/scroll.js');
const { beginNamed } = require('./helpers/probe-start.js');

// The ruled wording (lib/probe-v2.js DISCLOSURE_NOTICE). Duplicated here
// deliberately: this spec's job is to check what a HUMAN reads, so importing the
// constant would let a silent reword pass on both sides at once.
const NOTICE =
  'Before you start: your professor will see the name you give below and the gaps '
  + 'this probe finds. This is not a grade.';

const sse = (events) => ({
  status: 200,
  contentType: 'text/event-stream',
  body: events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
});

/** Everything the page talks to, stubbed. */
async function stub(page, { start, result, chat } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => '
      + '({ data: { session: { access_token: "t", user: { id: "u" } } } }) } }) };',
  }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: start || { ok: true, sessionId: 's1', resumed: false },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({
    json: { turns: [{ id: 't1', role: 'assistant', content: 'Walk me through how you would count the ways.' }] },
  }));
  if (result) await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: result }));
  await page.route('**/api/chat', (r) => r.fulfill(sse(chat || [
    { type: 'token', content: 'Before any code — what is the smallest version of this you would know the answer to?' },
    { type: 'done' },
  ])));
}

const notice = (page) => page.locator('#startDisclosure');

// ── THE ASSERTION THE WHOLE CHANGE EXISTS FOR ───────────────────────────────
// Before the click, not after it. The student's name reaching their professor is the
// part they cannot take back, so this is the last screen on which knowing it is worth
// anything.
test('the notice is on screen BEFORE the learner can begin', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.goto('/probe.html?materialId=m1');

  await expect(notice(page), 'the learner is never told what the professor will see')
    .toBeVisible();
  await expect(notice(page)).toHaveText(NOTICE);

  // ORDER ON SCREEN: notice, then the name it asks for, then the irreversible act.
  // Any other order asks for the name before explaining where it goes, or after.
  const n = await notice(page).boundingBox();
  const c = await page.locator('#ncNameRow').boundingBox();
  const b = await page.locator('#beginBtn').boundingBox();
  expect(n.y + n.height, 'the notice must sit above the name field').toBeLessThanOrEqual(c.y + 1);
  expect(c.y + c.height, 'the name field must sit above Begin').toBeLessThanOrEqual(b.y + 1);

  // No requests needed: the sentence is in the markup, so a slow or failed /start
  // cannot leave the learner un-told.
  await expect(notice(page)).toContainText('the name you give below and the gaps this probe finds');
});

// THE LADDER MUST NOT COME BACK, asserted where a learner would meet it. These are
// the exact controls auto-report removed; each count is a regression tripwire.
test('the start screen offers no anonymous route and no sharing choice', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.goto('/probe.html?materialId=m1');

  expect(await page.locator('#ncAnon').count(), 'the anonymous option is gone').toBe(0);
  expect(await page.locator('#ncNamed').count(), 'and so is the named/anonymous radio pair').toBe(0);
  expect(await page.locator('#nameChoice').count(), 'the whole choice fieldset is gone').toBe(0);
  await expect(notice(page), 'and the copy must not offer one either')
    .not.toContainText('anonymous');
});

// ── THE NAME IS REQUIRED, NOT OPTIONAL ──
// The disclosure promises the professor sees the name the learner gives, so there
// must be one. Under auto-report this is stricter than it was: there is no anonymous
// route to fall through to, which means a blank-accepting field would silently
// recreate the route the consent model just removed. Begin stays shut until a
// non-whitespace name is typed.
// Counter-example: dropping the `disabled` toggle in paintNameChoice, or accepting
// a whitespace name, turns this red.
test('Begin is closed until the learner gives a name', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  await page.goto('/probe.html?materialId=m1');

  await expect(page.locator('#beginBtn'), 'no name yet, so nothing may start')
    .toBeDisabled();
  // The field is on screen from the start now: there is no route it competes with,
  // so hiding it behind a radio would only add a step.
  await expect(page.locator('#ncNameRow')).toBeVisible();
  await expect(page.locator('#testerNameInput')).toHaveValue('');

  await page.locator('#testerNameInput').fill('Alex Whitmore');
  await expect(page.locator('#beginBtn')).toBeEnabled();

  // Whitespace is not a name. It would render as a blank cell in the professor's
  // roster and send him hunting for a student who is not missing — and, worse now,
  // it is the nearest thing left to an anonymous start.
  await page.locator('#testerNameInput').fill('   ');
  await expect(page.locator('#beginBtn'), 'whitespace must not count as a name').toBeDisabled();
  await expect(page.locator('#ncState')).toContainText('recognise');

  // Clearing it entirely closes Begin again and says nothing accusatory — an
  // untouched-looking field should not wear an error.
  await page.locator('#testerNameInput').fill('');
  await expect(page.locator('#beginBtn')).toBeDisabled();
  await expect(page.locator('#ncState')).toHaveText('');
});

// The name has to REACH the server, or the whole choice is theatre. It rides the chat
// turn (recordChatExchange fills tester_name only when empty), not the mint.
test('the chosen name is sent with the turn', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page);
  const bodies = [];
  await page.route('**/api/chat', (r) => {
    bodies.push(JSON.parse(r.request().postData() || '{}'));
    return r.fulfill(sse([{ type: 'token', content: 'First question.' }, { type: 'done' }]));
  });
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page, 'Alex Whitmore');
  await expect(page.locator('#messages')).toContainText('First question');
  expect(bodies[0].testerName, 'the name never left the browser').toBe('Alex Whitmore');
});

// The anonymous counterpart of the test above IS DELETED (auto-report, 2026-09-01).
// It asserted that staying anonymous sent `testerName: null` rather than an empty
// string. There is no anonymous route to take, and Begin cannot be reached without a
// name, so the case it described is now unreachable rather than merely untested.
//
// The null-not-empty-string discipline it protected still matters on the server:
// db.js's recordChatExchange only skips the write on a falsy value. It is pinned
// there, in tests/unit, not here.

// ── THE WALK COMPLAINT, PINNED ──────────────────────────────────────────────
// "The consent thing is kinda annoying to see the entire time." / "This consent thing
// is annoying because it blocks the question." The notice must be gone once the scan
// starts. The share ASK is a different object and is untouched — it is a control, and
// the learner can fold it away once answered.
test('and it does NOT follow the learner into the scan', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    start: { ok: true, sessionId: 's1', resumed: false, disclosure: { mode: 'named_gaps', notice: NOTICE } },
  });
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#messages')).toContainText('smallest version');

  await expect(notice(page), 'the pre-start notice must not persist through the scan')
    .toBeHidden();
  expect(
    await page.locator('#disclosureNotice').count(),
    'the old persistent banner must not come back — a longer banner is the regression',
  ).toBe(0);
  // The SHARE ASK left with it (Taylor 2026-08-27: "the share can be at the end").
  // It used to render the moment the scan opened — before the learner had seen a
  // single question, let alone what they would be sharing — and it is the other half
  // of the walk complaint: "this consent thing is annoying because it blocks the
  // question." It now lives only on the result screen.
  expect(
    await page.locator('#shareAsk').count(),
    'the consent control must not sit on top of the first question',
  ).toBe(0);
});

// A resumed learner lands straight in the chat and never sees a Begin button, so
// there is no pre-start screen to carry the notice. That is deliberate: every session
// that discloses anything was minted through the start screen, so they were told once,
// before it mattered. Asserted so the absence is a decision on record, not a gap.
test('resume: no notice, because there is no second Begin to precede', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    result: { status: 'in_progress', shareMode: 'named_gaps', disclosureNotice: NOTICE },
  });
  await page.goto('/probe.html?sessionId=probe-v2-abc');
  await expect(page.locator('#chatScreen')).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

// ── THE OTHER DOOR (Taylor ruled 2026-08-27, option A) ─────────────────────
// A probe is not always minted by this page. Two server paths mint one and hand the
// learner over with the session already created and no Begin click of their own: the
// probe-first branch at session start, and the legacy end_intake fork. Both land on
// probe.html's RESUME path.
//
// When the persistent banner was removed, those learners stopped being told anything
// at all — the same "the learner is never told" bug, re-opened at a different door —
// and they never saw the name choice either, so their roster row could only ever read
// "Anonymous". The test is "has this learner answered anything yet", not which door
// they came through: an empty transcript means the scan has not really started, so
// the start screen is still genuinely BEFORE.
test('a session minted elsewhere, with nothing answered yet, still gets the start screen', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    result: { status: 'in_progress', shareMode: 'named_gaps', disclosureNotice: NOTICE },
  });
  // No turns: the server minted this session, nobody has answered anything.
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));

  await page.goto('/probe.html?sessionId=probe-v2-forked');
  await expect(notice(page), 'a forked learner is told nothing').toBeVisible();
  await expect(page.locator('#ncNameRow'), 'and is still asked for a name').toBeVisible();
  await expect(page.locator('#beginBtn')).toBeDisabled();

  // Begin here must NOT mint a second session — this one already exists. It opens the
  // diagnostic on the id we arrived with.
  let started = 0;
  await page.route('**/api/probe/v2/start', (r) => { started += 1; return r.fulfill({ json: {} }); });
  await beginNamed(page);
  await expect(page.locator('#messages')).toContainText('smallest version');
  expect(started, 'the forked session must not be re-minted').toBe(0);
});

// The other side: a learner who HAS answered is a true resume. They were shown this
// once already, and re-showing it would be the intrusive banner arriving by yet
// another route — plus it would re-ask a name that is already stored and, per db.js's
// preserve-if-set rule, could no longer be changed anyway.
test('but a learner with answers behind them goes straight back into the scan', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, {
    result: { status: 'in_progress', shareMode: 'named_gaps', disclosureNotice: NOTICE },
  });
  await page.goto('/probe.html?sessionId=probe-v2-abc');
  await expect(page.locator('#chatScreen')).toBeVisible();
  await expect(notice(page)).toBeHidden();
  await expect(page.locator('#nameChoice')).toBeHidden();
});

// ── LAYOUT: the notice must not cost the learner the button. ────────────────
// It is four sentences on the screen whose only job is to get someone to press Begin.
// If it pushes Begin below the fold on a laptop or a phone, the notice has broken the
// product it is attached to.
for (const [name, vp] of [['laptop 1280x480', SHORT], ['phone 390x620', PHONE]]) {
  test(`${name}: Begin is still reachable under the notice, and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize(vp);
    await stub(page);
    await page.goto('/probe.html?materialId=m1');
    await expect(notice(page)).toBeVisible();

    // Give a name first: a DISABLED Begin is not a reachable one, and the point of
    // this test is that the learner can get to the button they are able to press.
    // (The anonymous route this used to click is gone -- the name is required now.)
    await page.locator('#testerNameInput').fill('Alex Whitmore');
    await expectBottomReachable(page, '#startScreen', '#beginBtn');
    await wheelToBottom(page, '#startScreen');
    const over = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, 'the page scrolls sideways').toBeLessThanOrEqual(1);

    // Legible, not collapsed to a sliver by a stray height rule.
    const n = await notice(page).boundingBox();
    expect(n.height, 'the notice collapsed to nothing').toBeGreaterThan(20);
  });
}
