// A REFRESH MID-SCAN MUST NOT KILL THE SCAN — driven in a real browser.
//
// ── WHY THIS FILE EXISTS (2026-08-28) ────────────────────────────────────────
// The 2026-08-27 pilot walk lost a scan and it took a walk to find, because from the
// outside it looked like nothing was wrong. A mid-scan refresh LOOKED like it
// resumed — the previous question was sitting on screen — and then every send came
// back "(Something went wrong. Please try again.)". Retry failed. Re-refreshing
// failed. Re-pasting the professor's link resumed straight back into the same dead
// scan, so the learner had no route to a working one. Taylor: "I think it is dead."
// It was, permanently: session probe-v2-8b79ea72 took two turns at 17:53 and 17:55
// and never took another.
//
// IT WAS NOT AUTH, which is what everyone assumed. Supabase auth_logs show every
// server-side GET /user returning 200 across the entire failure window, and
// `generation_failures` is empty for it — so the request never reached the probe
// handler at all. It died at a gate: `/transcript` strips the user-role "Begin."
// opener but keeps its assistant reply, the resumed tab poured that straight into
// `messages`, and /api/chat rejects a history that does not start with the learner.
//
// ── WHY IT HAS TO BE A BROWSER ───────────────────────────────────────────────
// "Refresh mid-scan and keep going" is a statement about a page reload, a URL that
// rewrites itself with replaceState, three fetches racing on boot, and an array
// rebuilt from a different source than the one that filled it. tests/unit proves
// buildResumeMessages is correct in isolation; that unit test was green against a
// page that was completely dead, because nothing had wired it in. Only a reload
// proves the wiring.
//
// ── THE STUBBED /api/chat ENFORCES THE REAL RULE ─────────────────────────────
// The chat route is stubbed (no auth, no DB, no model) but the stub applies the
// SERVER'S OWN validator — first turn must be 'user', no two adjacent turns sharing a
// role — and answers a violation with the real 400 body. A stub that accepted
// anything would go green on the exact bug this file exists to catch. The last test
// in the file then POSTs to the REAL running server to prove the stub is not lying
// about what that server does.
//
// ── COUNTER-EXAMPLES (all injected and RUN 2026-08-28; counts are what came back) ──
//   - Revert resume() to `messages.push({role: t.role, content: t.content})` per turn,
//     i.e. put the walk bug back    -> 4 red / 5 green. The headline reload test, the
//     body-shape test, the consecutive-learner-turns test, and the poison test go red;
//     the pane, the 400/401/429 recovery tests and the real-server test survive, which
//     is right — they assert other things and use their own stubs.
//   - Delete the `if (turns[0].role !== 'user')` prepend in
//     public/probe-resume-messages.js  -> 3 red / 6 green. Same bug one layer down; the
//     consecutive-learner-turns case survives because it needs the FOLD, not the
//     prepend, which is exactly the split the two repairs are supposed to have.
//   - Remove `if (outcome === 'dead') return;` from sendTurn
//                                     -> 1 red, the composer-seal test.
//   - Remove the popDanglingUserTurn() call on the SSE-error path
//                                     -> 1 red, the poison test.
//   - Revert server.js to the prose 400 (`error: 'Invalid message sequence'`)
//                                     -> 1 red, the real-server test — and ONLY that one,
//                                        because every other test here stubs /api/chat.
//                                        That is precisely why the real-server test is in
//                                        this file: nothing else in it can see the server.
//
// ── SHORT VIEWPORTS (CLAUDE.md, the layout rule) ─────────────────────────────
// SHORT/PHONE throughout. The recovery UI is a BUTTON added into the chat column on a
// screen that is already full of transcript; a full-height viewport would hide the
// one case where the exit exists but cannot be reached.
//
// ── WHAT THIS FILE DOES NOT CATCH, stated plainly ────────────────────────────
// It proves the resumed tab sends a history the server accepts, and that each gate
// failure names itself and offers a route. It does NOT prove the Prober's answer is
// any good after a resume, and it cannot see a failure mode that needs a real
// Supabase session (a genuinely expired refresh token mid-scan is still untested by
// anything but a human).
//
// Run: npx playwright test tests/browser/probe-resume-send.spec.js

const { test, expect } = require('@playwright/test');
// The stubbed student is signed in but has no probe on file. Without this the real
// /my-session answers 401 to the stub token, and since the 2026-10-06 review a 401
// (server refused the login) shows the signed-out card instead of the start screen.
// A spec that stubs my-session itself registers later, and the later route wins.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
});
const { SHORT, PHONE, expectBottomReachable } = require('./helpers/scroll.js');
const { beginNamed } = require('./helpers/probe-start.js');

const sse = (events) => ({
  status: 200,
  contentType: 'text/event-stream',
  body: events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
});

/** server.js /api/chat's message validator, restated. See the header. */
function sequenceError(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  if (messages[0].role !== 'user') return 'first_message_not_user';
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role === messages[i - 1].role) return 'message_sequence_invalid';
  }
  return null;
}

/**
 * Type an answer the way a learner does. #input is NOT a textarea — CodeComposer
 * replaces it with contenteditable blocks and a .value facade — so `fill()` throws.
 * Clicking the line and typing is what a human does, and it keeps the composer's own
 * Enter/serialize behaviour in the path rather than reaching past it.
 */
async function typeAnswer(page, text) {
  const line = page.locator('#input .cmp-line').first();
  await line.click();
  await page.keyboard.type(text);
}

// The transcript the walk actually produced, after getProbeTranscriptForOwner strips
// the user-role "Begin." and keeps its assistant reply. This shape IS the bug.
const WALK_TURNS = [
  { id: 1, role: 'assistant', content: "I'm going to scan your understanding across a few areas." },
  { id: 2, role: 'user', content: 'it breaks the lists into little sublists' },
  { id: 3, role: 'assistant', content: 'At what point does it stop breaking things down?' },
];

/**
 * Everything the page talks to. `chat` receives the POSTed body so a test can inspect
 * or reject it; returning a string makes the stub answer with that error CODE.
 */
async function stub(page, { turns = WALK_TURNS, result, chat } = {}) {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.__signedOutLocally = false;'
      + 'window.supabase = { createClient: () => ({ auth: {'
      + '  getSession: async () => ({ data: { session: { access_token: "t", user: { id: "u" } } } }),'
      + '  signOut: async () => { window.__signedOutLocally = true; return {}; }'
      + '} }) };',
  }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({
    json: { ok: true, sessionId: 's1', resumed: false },
  }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns } }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({
    json: result || { status: 'in_progress', shareMode: 'none' },
  }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: { concepts: [] } }));

  const sent = [];
  await page.route('**/api/chat', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    sent.push(body);
    const override = chat ? chat(body) : null;
    if (typeof override === 'string') {
      return r.fulfill({ status: 400, json: { error: override, detail: 'stubbed' } });
    }
    if (override && typeof override === 'object') return r.fulfill(override);
    // THE REAL RULE. A stub that skipped this would pass on the walk bug.
    const bad = sequenceError(body.messages);
    if (bad) return r.fulfill({ status: 400, json: { error: bad, detail: 'stubbed' } });
    return r.fulfill(sse([{ type: 'token', content: 'Next question, please.' }, { type: 'done' }]));
  });
  return sent;
}

// ═══════════════════════════════════════════════════════════════════════════
// THE ASSERTION THE WHOLE FIX EXISTS FOR
// ═══════════════════════════════════════════════════════════════════════════

test('a mid-scan reload leaves the scan SENDABLE', async ({ page }) => {
  await page.setViewportSize(SHORT);
  const sent = await stub(page);

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#messages')).toContainText('Next question');

  // A real reload, on the URL the page rewrote for itself (stampSessionUrl). This is
  // exactly what Taylor did.
  await page.reload();
  await expect(page.locator('#messages'),
    'the resumed tab did not replay the learner\'s own answer')
    .toContainText('it breaks the lists into little sublists');

  // ── THE LINE THAT WAS DEAD ────────────────────────────────────────────────
  sent.length = 0;
  await typeAnswer(page, 'you stop at one element');
  await page.locator('#sendBtn').click();

  await expect(page.locator('#messages'),
    'every send after a refresh still fails — this is the walk bug, unfixed')
    .toContainText('Next question');
  await expect(page.locator('#messages')).not.toContainText('Something went wrong');
  expect(sequenceError(sent[0].messages),
    `the resumed tab sent an illegal history: ${sent[0].messages.map((m) => m.role).join(',')}`)
    .toBe(null);

  // And it is still sendable a SECOND time — a fix that only survives one turn is
  // not a fix, and the dangling-turn bug would surface exactly here.
  await typeAnswer(page, 'and then you merge back up');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#sendBtn')).toBeEnabled();
  expect(sequenceError(sent[sent.length - 1].messages)).toBe(null);
});

test('the resumed history opens with the hidden Begin., not with the Prober', async ({ page }) => {
  await page.setViewportSize(SHORT);
  const sent = await stub(page);
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#messages')).toContainText('Next question');

  const m = sent[0].messages;
  expect(m[0]).toEqual({ role: 'user', content: 'Begin.' });
  // Nothing the learner or the Prober said was dropped to make it legal.
  expect(m.map((x) => x.content)).toContain('it breaks the lists into little sublists');
  expect(m.map((x) => x.content)).toContain('At what point does it stop breaking things down?');
  expect(m[m.length - 1]).toEqual({ role: 'user', content: 'one element' });
});

test('the repair is invisible: the learner never sees a Begin. bubble', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await stub(page);
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');
  // 'Begin.' is a wire detail. It was never rendered before the fix and must not
  // start being rendered by it.
  await expect(page.locator('#messages')).not.toContainText('Begin.');
  // The composer has to be reachable on a phone or a resumed learner cannot answer
  // at all — a resume that renders but cannot be typed into is the same dead end.
  await expect(page.locator('#sendBtn')).toBeInViewport();
});

test('a transcript with two consecutive learner turns also stays sendable', async ({ page }) => {
  // Reachable today: loadPriorTurns drops empty-content turns, so one legacy
  // empty-assistant row glues two learner turns together and 400s from the other
  // direction. Same dead scan, different door.
  await page.setViewportSize(SHORT);
  const sent = await stub(page, {
    turns: [
      { id: 1, role: 'user', content: 'first half' },
      { id: 2, role: 'user', content: 'second half' },
      { id: 3, role: 'assistant', content: 'Go on.' },
    ],
  });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('Go on.');

  // The PANE keeps them separate — it replays what the learner actually sent.
  await expect(page.locator('#messages')).toContainText('first half');
  await expect(page.locator('#messages')).toContainText('second half');

  await typeAnswer(page, 'done');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#messages')).toContainText('Next question');
  expect(sequenceError(sent[0].messages)).toBe(null);
  // Merged, never dropped.
  expect(JSON.stringify(sent[0].messages)).toContain('first half');
  expect(JSON.stringify(sent[0].messages)).toContain('second half');
});

// ═══════════════════════════════════════════════════════════════════════════
// A DEAD SESSION HAS AN EXIT, AND SAYS WHAT HAPPENED
// ═══════════════════════════════════════════════════════════════════════════

test('an unrecoverable 400 offers a RELOAD and seals the composer', async ({ page }) => {
  await page.setViewportSize(SHORT);
  // Force the state the walk was stuck in, whatever the client sends.
  await stub(page, { chat: () => 'message_sequence_invalid' });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();

  // It NAMES the failure instead of "something went wrong", and the route out is a
  // button, not advice. "Please try again" was on screen for the whole walk and did
  // not read as an instruction.
  await expect(page.locator('#messages')).toContainText('lost its place in the conversation');
  await expect(page.locator('#messages')).toContainText('Your answers are saved');
  await expect(page.locator('#resumeReload')).toBeVisible();
  // An exit below the fold is not an exit. Wheel, never scrollIntoView.
  await expectBottomReachable(page, '#messages', '#resumeReload');

  // SEALED. Re-offering a send that is certain to fail again is what made the walk
  // read as "retry fails, re-refresh fails" rather than as one clear stop.
  await expect(page.locator('#sendBtn'),
    'the composer re-opened on a send that can only fail again').toBeDisabled();
});

// ── THE THREE INTENT-CHECK FINDINGS, PINNED (2026-08-28) ────────────────────
// Each of these is a defect the FIRST version of this fix introduced, found by the
// intent-check pass and ruled by Taylor. They are here because all three are silent:
// none of them throws, and every one of them only bites a learner mid-scan.
//
// COUNTER-EXAMPLES (injected and run 2026-08-28):
//   - Drop the getSession() check and purge on any 401  -> the blip test goes red.
//   - Seal only #sendBtn, not #finishBtn                -> the Finish test goes red.
//   - Pop the dangling turn on probe_not_ready too      -> the not-ready test goes red.

test('a 401 with a live local session is a BLIP, not a sign-out', async ({ page }) => {
  // server.js's auth middleware continues with req.user_id = null when getUser throws,
  // so a two-second Supabase hiccup produces a 401 identical on the wire to a real
  // sign-out. Purging there destroys a good refresh token mid-scan.
  await page.setViewportSize(SHORT);
  let calls = 0;
  await stub(page, {
    chat: () => (++calls === 1 ? { status: 401, json: { error: 'sign_in_required' } } : null),
  });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();

  await expect(page.locator('#messages')).toContainText('could not verify your sign-in');
  await expect(page.locator('#sendBtn'), 'a blip must stay retryable').toBeEnabled();
  expect(await page.evaluate(() => window.__signedOutLocally),
    'a good refresh token was purged over a transient 401').toBe(false);
  expect(page.url(), 'the learner was bounced to sign-in while still signed in')
    .toContain('probe.html');

  // And the retry works, which is the whole point of not sealing.
  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#messages')).toContainText('Next question');
});

test('a dead tab closes FINISH too, not just the composer', async ({ page }) => {
  // Finish SCORES the scan. On a tab that has lost its place, clicking it scores a
  // transcript missing exactly the turns the reload was about to restore, and there
  // is no route back but a manual SQL update.
  await page.setViewportSize(SHORT);
  await stub(page, { chat: () => 'message_sequence_invalid' });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await expect(page.locator('#finishBtn'), 'Finish should be live during a healthy scan')
    .toBeEnabled();

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#resumeReload')).toBeVisible();

  await expect(page.locator('#sendBtn')).toBeDisabled();
  await expect(page.locator('#finishBtn'),
    'a dead tab must have ONE forward action, and it is the reload').toBeDisabled();
});

test('probe_not_ready seals and offers a reload — it does not silently eat the turn', async ({ page }) => {
  // The no-payload branch returns from inside probe-v2's try, so it never reaches the
  // failed-turn persist. Popping there discards a turn recorded nowhere at all.
  await page.setViewportSize(SHORT);
  await stub(page, {
    chat: () => sse([{ type: 'error', error: 'probe_not_ready' }, { type: 'done' }]),
  });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();

  await expect(page.locator('#messages')).toContainText('not ready right now');
  await expect(page.locator('#notReadyReload')).toBeVisible();
  await expect(page.locator('#sendBtn')).toBeDisabled();
  await expect(page.locator('#finishBtn')).toBeDisabled();
  // The turn stays in the array: nothing more will be sent from this tab, so it can
  // poison nothing, and dropping it would discard a turn the server never saw.
  expect(await page.evaluate(() => document.querySelectorAll('#messages .message.user').length),
    "the learner's own words vanished from the screen too").toBeGreaterThan(0);
});

test('a 401 purges the local token BEFORE redirecting, and says why', async ({ page }) => {
  await page.setViewportSize(SHORT);
  await stub(page, { chat: () => ({ status: 401, json: { error: 'sign_in_required' } }) });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');
  // Take the session away, so this is a REAL sign-out rather than the blip above.
  // Both produce the same 401; only the local session tells them apart.
  await page.evaluate(() => { window.supabaseClient.auth.getSession = async () => ({ data: { session: null } }); });

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();

  // CLAUDE.md's auth-boundary rule: purge local auth so a bad token cannot get
  // sticky, and land on the real login page WITH a reason — never a silent bounce.
  await page.waitForURL(/\/onboarding\/signin\.html\?reason=session_lost/);
  // The existing signin.html copy owns the explanation (private window, in-app
  // browser). No second explanation is invented here.
  await expect(page.locator('body')).toContainText('private');
});

test('a 429 does NOT seal the composer — waiting is the fix', async ({ page }) => {
  await page.setViewportSize(SHORT);
  let calls = 0;
  await stub(page, {
    chat: () => (++calls === 1 ? { status: 429, json: { error: 'rate_limited' } } : null),
  });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await typeAnswer(page, 'one element');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#messages')).toContainText('busy right now');
  await expect(page.locator('#sendBtn'),
    'a retryable failure must leave the learner able to retry').toBeEnabled();
});

test('a failed send does not poison the next one', async ({ page }) => {
  // The second independent producer of the same dead scan: the learner's message was
  // left in `messages` with no reply after it, so the NEXT send appended a second
  // user turn and every send from then on was a permanent 400.
  await page.setViewportSize(SHORT);
  let calls = 0;
  const sent = await stub(page, {
    chat: () => (++calls === 1
      ? sse([{ type: 'error', error: 'handler_failed' }, { type: 'done' }])
      : null),
  });
  await page.goto('/probe.html?sessionId=s1');
  await expect(page.locator('#messages')).toContainText('At what point does it stop');

  await typeAnswer(page, 'first try');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#messages')).toContainText('Something went wrong');
  await expect(page.locator('#sendBtn')).toBeEnabled();

  await typeAnswer(page, 'second try');
  await page.locator('#sendBtn').click();
  await expect(page.locator('#messages'),
    'the retry inherited the failed turn and 400d — the scan is dead again')
    .toContainText('Next question');
  expect(sequenceError(sent[sent.length - 1].messages)).toBe(null);
});

// ═══════════════════════════════════════════════════════════════════════════
// THE STUB IS NOT LYING ABOUT THE REAL SERVER
// ═══════════════════════════════════════════════════════════════════════════

test('the REAL server rejects an assistant-first history with a stable CODE', async ({ request }) => {
  // No stub, no auth: /api/chat validates the message sequence BEFORE any auth gate,
  // so a bare POST reaches it. This is what makes every other test in this file
  // trustworthy — and it pins the code the client now branches on, which prose in an
  // error string could never be.
  const res = await request.post('/api/chat', {
    data: { sessionId: 'probe-v2-nope', messages: [{ role: 'assistant', content: 'hi' }] },
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe('first_message_not_user');

  const res2 = await request.post('/api/chat', {
    data: {
      sessionId: 'probe-v2-nope',
      messages: [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }],
    },
  });
  expect(res2.status()).toBe(400);
  expect((await res2.json()).error).toBe('message_sequence_invalid');
});

// ── THE CONTRACT TEST THE BLAST-RADIUS PASS WROTE ───────────────────────────
// The changed surface is the /api/chat 400 BODY, and it has two consumers that want
// opposite things: probe.html branches on a stable code, index.html:1940 DISPLAYS
// `err.message || err.error`. Moving the sentence off `message` would put a raw
// `message_sequence_invalid` in front of a learner in the main chat — silent, because
// no test asserted on it and the state is rare.
//
// ONE test on the surface, not one per consumer. It pins the invariant both rely on:
// a machine code on `error`, a human sentence on `message`, always both.
//
// COUNTER-EXAMPLE (injected and run 2026-08-28): rename `message` back to `detail` in
// server.js's rejectSequence -> this test goes red, and it is the ONLY one that does.
test('the 400 body carries BOTH a machine code and a human sentence', async ({ request }) => {
  for (const [messages, code] of [
    [[{ role: 'assistant', content: 'hi' }], 'first_message_not_user'],
    [[{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }], 'message_sequence_invalid'],
  ]) {
    const r = await request.post('/api/chat', { data: { sessionId: 'probe-v2-nope', messages } });
    const body = await r.json();
    expect(body.error, 'probe.html branches on this — it must stay a stable code').toBe(code);
    expect(typeof body.message,
      'index.html renders `err.message` to the learner; without it they see a raw code')
      .toBe('string');
    expect(body.message, 'the sentence must be prose, not the code again').not.toBe(code);
    expect(body.message.length).toBeGreaterThan(10);
  }
});
