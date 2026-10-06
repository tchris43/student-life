// Browser tests for the Probe v2 professor + learner UI. The demo/preview surfaces
// render with no auth; the live pages are driven by page.route API mocks, so these
// verify the rendering + the behaviors Taylor asked for (live class map hides the
// demo nav + gates "where to spend review time"; review screen shows a publish bar
// and NO class-map link before publish; the learner flow streams + shows the report).
//
// Run: npx playwright test tests/browser/probe-ui.spec.js
const { test, expect } = require('@playwright/test');
// The stubbed student is signed in but has no probe on file. Without this the real
// /my-session answers 401 to the stub token, and since the 2026-10-06 review a 401
// (server refused the login) shows the signed-out card instead of the start screen.
// A spec that stubs my-session itself registers later, and the later route wins.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/probe/v2/my-session*', (r) => r.fulfill({ json: { sessionId: null } }));
});
const { beginNamed } = require('./helpers/probe-start.js');

const NAMED_REPORT = {
  mode: 'named_gaps',
  roster: [
    { sessionId: 'a', name: 'Alex Chen', status: 'completed' },
    { sessionId: 'b', name: 'Bo Diaz', status: 'completed' },
  ],
  aggregate: [
    { principleId: 'p1', label: 'Externalities', meanScore: 80, n: 2 },
    { principleId: 'p2', label: 'Coase theorem', meanScore: 40, n: 2 },
  ],
  students: [
    { sessionId: 'a', name: 'Alex Chen', status: 'completed', gaps: 'Stalled at the Coase bargaining step.', principleGaps: [{ principleId: 'p2', label: 'Coase theorem', score: 40 }] },
  ],
};

// ── class-gap-map: demo preview ───────────────────────────────────────
// The demo fixture is DESIGN copy and gets re-themed (econ -> recursion, 844be08),
// so this asserts the fixture REACHES the DOM rather than naming a student. Reading
// the roster out of the page's own PREVIEW const is what keeps it from going stale
// again: a re-theme moves the expected value with the fixture, a broken render still
// fails. Counter-example: drop the renderStudentList('') call in renderLive -> red.
test('class map preview (named) shows mean scores + named students + the demo nav', async ({ page }) => {
  await page.goto('/class-gap-map.html?preview=named');
  const names = await page.evaluate(() => PREVIEW.named.students.map((s) => s.name));
  expect(names.length).toBeGreaterThan(0);
  await expect(page.locator('#concepts')).toContainText('avg');
  for (const name of names) await expect(page.locator('#studentList')).toContainText(name);
  await expect(page.locator('#viewNav')).toBeVisible();           // demo keeps the switcher
  await expect(page.locator('#footnote')).toContainText('individual'); // named footnote
});

// ── class-gap-map: LIVE hides the demo nav + drills down per student ─────
// The "where to spend review time" block (#teachNext) was REMOVED on purpose in
// 844be08 -- the map already ranks weakest-first and labels the bands, so the
// summary said it twice. What live+named actually owes the professor now is the
// per-student drill-down and the consent footnote; that is what this pins instead.
test('class map LIVE (with completers) hides the demo nav + shows the named drill-down', async ({ page }) => {
  await page.route('**/api/probe/v2/material/*/reports', (r) => r.fulfill({ json: NAMED_REPORT }));
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('#concepts')).toContainText('Coase theorem');
  await expect(page.locator('#viewNav')).toBeHidden();           // live: NO demo switcher
  await expect(page.locator('#studentsSection')).toBeVisible();  // named -> per-student drill-down
  await expect(page.locator('#studentList')).toContainText('Alex Chen');
  await expect(page.locator('#footnote')).toContainText('individual'); // named consent footnote
});

// #teachNext is gone (844be08), so its hidden-ness is no longer the thing under
// test — the empty state is.
test('class map LIVE with ZERO completers hides the drill-down + shows empty state', async ({ page }) => {
  const empty = { mode: 'named_gaps', roster: [{ sessionId: 'x', name: 'X', status: 'in_progress' }], aggregate: [{ principleId: 'p1', label: 'Externalities', meanScore: null, n: 0 }], students: [] };
  await page.route('**/api/probe/v2/material/*/reports', (r) => r.fulfill({ json: empty }));
  await page.goto('/class-gap-map.html?materialId=m2');
  await expect(page.locator('#state')).toContainText('No students have completed');
  // OPEN (unruled, surfaced 2026-09-01): renderLive currently ALSO shows the
  // "Individual students" section here — named_gaps + students:[] still passes the
  // Array.isArray() branch — so the professor gets an empty drill-down header under
  // the empty state. Deliberately NOT asserted either way: whether that section
  // should appear with zero completers is Taylor's call, not the test's to lock in.
  // The old assertion here was on #teachNext, which no longer exists, so it passed
  // vacuously and hid this. Add the assertion once the intended behavior is ruled.
});

// ── professor hub: material list + actions ────────────────────────────
// The instructor page is now the launchpad shell (auth-guarded; materials live
// in the Probes view). Seed a Supabase session so boot doesn't redirect to
// /intro.html, and land on #probes so loadMaterials() runs.
test('professor hub lists materials with status-appropriate actions', async ({ page }) => {
  const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
  const mockSession = {
    access_token:
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
      '.eyJzdWIiOiJtb2NrLXVzZXItcHJvYmUtdWkiLCJpc3MiOiJzdW1taXQtdGVzdCIsImV4cCI6OTk5OTk5OTk5OX0' +
      '.probe-ui-spec-fake-signature-not-verified-anywhere',
    refresh_token: 'mock-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-instructor-id', email: 'prof@summit-test.local' },
  };
  await page.addInitScript(
    ([key, session]) => { localStorage.setItem(key, JSON.stringify(session)); },
    [`sb-${PROJECT_REF}-auth-token`, mockSession],
  );
  await page.route('**/api/courses', (r) => r.fulfill({ json: { courses: [] } }));
  await page.route('**/api/probe/v2/materials', (r) => r.fulfill({ json: { materials: [
    { materialId: 'm-pub', title: 'Published Unit', status: 'published', reportMode: 'named_gaps' },
    { materialId: 'm-ready', title: 'Ready Unit', status: 'ready', reportMode: 'named_gaps' },
  ] } }));
  await page.goto('/professor.html#probes');
  const list = page.locator('#materials');
  await expect(list).toContainText('Published Unit');
  await expect(list).toContainText('Ready Unit');
  await expect(list.getByText('Publish', { exact: true })).toBeVisible();         // ready → Publish
  await expect(list.getByText('View class report')).toBeVisible();                // published → report
  await expect(list.getByText('Preview as student')).toBeVisible();
  await expect(list.getByText('Copy student link')).toBeVisible();                // published → shareable link
});

// ── decomposition review: sample (demo) vs live publish bar ────────────
// The demo no longer fetches sample-decomposition.json -- it renders the inline
// SAMPLE_DECOMP recursion unit, and #sourceLink is deliberately hidden because that
// sample has no source PDF behind it (see the boot() comment in the page). Same
// stale-proofing as the class-map preview: read the expected labels out of the
// page's own fixture. Counter-example: return before render(payload) -> red.
test('decomposition view (sample/demo) renders principles + seeds, no source link, no publish bar', async ({ page }) => {
  await page.goto('/decomposition-view.html');
  const labels = await page.evaluate(() => SAMPLE_DECOMP.principle_hierarchy.map((p) => p.label));
  expect(labels.length).toBeGreaterThan(0);
  for (const label of labels) await expect(page.locator('#principles')).toContainText(label, { timeout: 10_000 });
  await expect(page.locator('#seeds')).toContainText('Problem 1');
  await expect(page.locator('#sourceLink')).toBeHidden();         // recursion sample has no source PDF
  await expect(page.locator('#publishBar')).toBeHidden();         // demo: no publish action
});

test('decomposition view LIVE (ready) shows a Publish button + hides the class-map link', async ({ page }) => {
  await page.route('**/api/probe/v2/material/*/payload', (r) => r.fulfill({ json: {
    status: 'ready', reportMode: 'named_gaps',
    payload: { principle_hierarchy: [{ id: 'p1', label: 'Externalities', kind: 'conceptual', depends_on: [] }], seeds: [{ problem: 'Q', answer: 'A', rubric: 'R', extensions: [] }], depth_target: 'apply it' },
  } }));
  await page.goto('/decomposition-view.html?materialId=m1');
  await expect(page.locator('#publishBar')).toContainText('Publish for students');
  await expect(page.locator('#backlink')).toBeHidden();           // review-before-publish: no class-map link
});

// A new-shape carve puts every RECALL LEAF into principle_hierarchy alongside the
// principles, so one total read "19 concepts Summit will test" for a carve with five
// — overstating what the professor is being asked to certify by nearly 4x.
// COUNTER-EXAMPLE: restore `principle_hierarchy.length + ' concepts Summit will test'`
// and this goes red with "3 concepts".
test('decomposition view counts concepts and recall items separately', async ({ page }) => {
  await page.route('**/api/probe/v2/material/*/payload', (r) => r.fulfill({ json: {
    status: 'ready', reportMode: 'named_gaps',
    payload: {
      principle_hierarchy: [
        { id: 'u1', label: 'Computed address', kind: 'conceptual', depends_on: [] },
        { id: 'lf_ord', label: 'ord()', kind: 'recall', depends_on: ['u1'] },
        { id: 'lf_mod', label: 'modulo', kind: 'recall', depends_on: ['u1'] },
      ],
      seeds: [{ problem: 'Q', answer: 'A', rubric: 'R', extensions: [] }],
      depth_target: 'apply it',
    },
  } }));
  await page.goto('/decomposition-view.html?materialId=m1');
  await expect(page.locator('#principlesLabel')).toHaveText('1 concept and 2 recall items Summit will test');
});

test('decomposition view says only "concepts" when a carve has no recall items', async ({ page }) => {
  // The legacy shape never set kind:'recall'. Its label must not grow an "and 0
  // recall items" tail on every material carved before the cutover.
  await page.route('**/api/probe/v2/material/*/payload', (r) => r.fulfill({ json: {
    status: 'ready', reportMode: 'named_gaps',
    payload: {
      principle_hierarchy: [{ id: 'p1', label: 'Externalities', depends_on: [] }, { id: 'p2', label: 'Deadweight loss', depends_on: ['p1'] }],
      seeds: [{ problem: 'Q', answer: 'A', rubric: 'R', extensions: [] }],
      depth_target: 'apply it',
    },
  } }));
  await page.goto('/decomposition-view.html?materialId=m1');
  await expect(page.locator('#principlesLabel')).toHaveText('2 concepts Summit will test');
});

// ── learner probe: start → stream (no disclosure banner) ──────────────
test('probe page: begin → streamed Prober message, no disclosure banner', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));   // signed in (ruling #124)
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'named_gaps', notice: 'Your instructor will see which ideas you found hardest.' } } }));
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"token","content":"Let\'s begin. Walk me through a negative externality."}\n\ndata: {"type":"done"}\n\n' }));
  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);   // single Begin — the learner no longer picks a mode
  await expect(page.locator('#chatDisclosure')).toHaveCount(0);   // banner removed 2026-07-08
  await expect(page.locator('#messages')).toContainText('Walk me through a negative externality');
});

test('probe page with no materialId shows an error + disabled Begin', async ({ page }) => {
  await page.goto('/probe.html');
  await expect(page.locator('#startState')).toContainText('No probe specified');
  await expect(page.locator('#beginBtn')).toBeDisabled();
});

// ── learner probe: a Scorer-trigger failure after end_probe surfaces on the RESULT screen ─
// The Prober fires end_probe → the client switches to the scoring screen (phase_transition),
// then the server-side runScoringTrigger throws and emits an `error` on the still-open stream.
// Because the chat bubble is now hidden, the error MUST render on the result screen with a
// RE-TRIGGER retry (re-POST /finish) — routing it to the bubble would swallow it and degrade
// to the silent 6-min poll timeout. Regression for the probe.html `scoringStarted` error branch.
// Counter-example: revert that branch (write the error to `bot` unconditionally) → #resultState
// never shows "Try again", the retry never re-POSTs /finish, and this test fails.
test('probe trigger failure after end_probe → error on result screen with a re-trigger retry', async ({ page }) => {
  let finishCalled = false;
  // A SIGNED-IN stub (ruling #124: a signed-out visitor now gets the account card, not
  // the probe — see signed-out-probe-link-opens-start.test.js).
  // Stub the external Supabase CDN so probe.html's top-level createClient() + authedFetch
  // init succeeds offline (page.route fulfills before the network — no external egress).
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
  }));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  // /result keeps reporting in_progress so pollResult stays in its poll loop (no report, no crash).
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  // The re-trigger retry re-POSTs /finish — capture the call to prove it re-triggers, not re-polls.
  await page.route('**/api/probe/v2/finish', (r) => { finishCalled = true; return r.fulfill({ json: { ok: true } }); });
  // Scripted stream: opener token → end_probe transition → trigger throw → done.
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body:
      'data: {"type":"token","content":"Walk me through recursion."}\n\n' +
      'data: {"type":"phase_transition","to":"scoring"}\n\n' +
      'data: {"type":"error","error":"handler_failed"}\n\n' +
      'data: {"type":"done"}\n\n',
  }));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);   // single Begin — the learner no longer picks a mode

  // Error routed to the RESULT screen, not the hidden chat bubble.
  await expect(page.locator('#resultState')).toContainText('Try again');
  await expect(page.locator('#retryTrigger')).toBeVisible();
  await expect(page.locator('#messages')).not.toContainText('Something went wrong'); // NOT swallowed into chat

  // The retry re-triggers scoring via /finish (a re-poll can't recover a never-scored session).
  await page.locator('#retryTrigger').click();
  await expect.poll(() => finishCalled).toBe(true);
});


// ── the question LANDS instead of typing itself out (2026-08-24) ──────
// Tokens are buffered for the whole generation and revealed in one paint, inside a
// card. The visible invariant is the `landed` class: it is added by landQuestion and
// by nothing else, so it is present iff the reveal path ran.
// Counter-example: restore per-token painting in the `evt.type === 'token'` branch
// (`bot.textContent = stripProbeTags(full)`) and drop the landQuestion() call at
// stream close → the text still arrives, `.landed` never appears, and this fails.
const SUPA_STUB = {
  contentType: 'application/javascript',
  body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }), signOut: async () => ({}) } }) };',
};

// A spine the rail will actually render: one reached concept, nothing else.
function spineAt(id, label) {
  return {
    concepts: [{ id, label }], currentId: id, closedIds: [], closedCount: 0, closedIn: {},
    probes: 1, cap: 2, scanTarget: 5, remaining: 4, covered: 1,
    typical: { low: 7, high: 10 },
    map: { nodes: [{ id, label, state: 'current' }], edges: [] }, progress: null,
  };
}

test('probe question lands as a card, not as typed-out tokens', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"What stops the recursion?"}\n\n'
        + 'data: {"type":"done"}\n\n',
  }));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);

  const q = page.locator('#turnNow .message.assistant');
  await expect(q).toContainText('What stops the recursion?');
  await expect(q).toHaveClass(/landed/);
  await expect(page.locator('#turnNow .thinking')).toHaveCount(0);   // dots cleared by the reveal
});

// A concept change is announced above the question it belongs to. The rail moving
// its marker was previously the only signal, and the main column looked identical.
// Counter-example: drop the `await refreshSpine()` before landQuestion (or restore
// the fire-and-forget refreshSpine at the end of sendTurn) → the break is queued
// after the reveal has already run and never gets drawn, so this fails.
test('a new concept draws a labelled break above the new question', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  // Keyed on TURNS, not on spine reads: turn 1 legitimately reads the rail twice
  // (once when the screen opens, once before the reveal), so counting reads would
  // flip the fixture mid-turn and fake the very break under test.
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({
    json: chatCalls >= 2 ? spineAt('p2', 'The unwind') : spineAt('p1', 'Base case'),
  }));
  await page.route('**/api/chat', (r) => {
    chatCalls += 1;
    return r.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"token","content":"Next question."}\n\ndata: {"type":"done"}\n\n',
    });
  });

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow .message.assistant')).toHaveClass(/landed/);
  await expect(page.locator('#turnNow .turn-break')).toHaveCount(0);   // no break on the opener

  // #input is CodeComposer's contenteditable root, not an <input>. It exposes a
  // settable `value` facade (public/lib/code-composer.js) precisely so the existing
  // $('input').value call sites work; drive that rather than synthesising keystrokes
  // into a block editor.
  await page.locator('#input').evaluate((el) => { el.value = 'It stops at zero.'; });
  await page.locator('#sendBtn').click();

  const brk = page.locator('#turnNow .turn-break');
  await expect(brk).toHaveText(/Now: The unwind/);
  // Above the question, below the learner's own answer — a break over the answer
  // would claim the answer belonged to the new concept.
  const cls = await page.locator('#turnNow > *').evaluateAll((els) => els.map((e) => e.className));
  expect(cls.indexOf('turn-break')).toBeGreaterThan(cls.findIndex((c) => c.includes('user')));
});

// THE BUFFERING RISK, pinned. Nothing is painted until the reveal runs, so a turn
// that ends early — here, the Prober closing into the transfer problem — loses every
// word it produced unless the reveal runs on that path too.
// Counter-example (verified failing 2026-08-24): reveal only on a continuing turn —
// drop landQuestion() from the transfer_problem branch and make the one at stream
// close `if (outcome === 'continue')` → the wrap-up never renders and this fails.
// NOT the counter-example, though it looks like one: reordering landQuestion() after
// poseTransferProblem() still passes. `bot` is a live element reference, so it paints
// correctly even once rollTurn has moved it into history.
test('buffered prose survives the switch to the closing problem', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"That gives me the picture."}\n\n'
        + 'data: {"type":"transfer_problem","problem":"Design a cache for a recursive solver."}\n\n'
        + 'data: {"type":"done"}\n\n',
  }));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);

  // The wrap-up survived — in history, since the close opens a new turn.
  await expect(page.locator('#messages')).toContainText('That gives me the picture.');
  // And the close announces itself instead of changing the subject in place.
  await expect(page.locator('#turnNow .turn-break.closing')).toHaveText('Closing problem');
  await expect(page.locator('#turnNow')).toContainText('Design a cache for a recursive solver.');
});


// -- resuming a refreshed-out-of probe restores the CONVERSATION (2026-08-24) --
// The model's context is the client's `messages` array, so a refresh used to hand
// the Prober an empty transcript plus the bare 'Begin.' opener -- it re-opened the
// diagnostic from scratch while the rail (which reads the DB) still showed the
// concepts already covered. Taylor: "it has all my progress, but it restarts the
// question."
//
// The invariant: on a resume with persisted turns, the prior exchange is on screen
// AND /api/chat is never called -- nothing is generated, so nothing can be re-asked.
// Counter-example: delete the `if (prior.length) { ... return; }` block in resume()
// so it falls through to the 'Begin.' push -> chatCalls becomes 1 and the earlier
// turns never render, and this fails.
test('resuming an active probe replays the transcript and does NOT re-ask', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [
    { id: 1, role: 'assistant', content: 'What stops the recursion?' },
    { id: 2, role: 'user', content: 'The base case returns without calling itself.' },
    { id: 3, role: 'assistant', content: 'So what happens if the base case is never reached?' },
  ] } }));
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"RE-ASKED OPENER"}\n\n'
        + 'data: {"type":"done"}\n\n',
  }); });

  await page.goto('/probe.html?sessionId=probe-v2-00000000-0000-0000-0000-000000000001');

  // The replay lands in the SAME shape a tab that was never refreshed would be in:
  // rollTurn fires on each learner message, so #turnNow holds the last answer plus
  // the question it drew, and only the fully-finished exchanges sit in #turnPast.
  await expect(page.locator('#turnNow')).toContainText('So what happens if the base case is never reached?');
  await expect(page.locator('#turnNow')).toContainText('The base case returns without calling itself.');
  await expect(page.locator('#turnPast')).toContainText('What stops the recursion?');

  // The load-bearing half: no generation ran, so the opener cannot have been re-asked.
  await expect(page.locator('#messages')).not.toContainText('RE-ASKED OPENER');
  expect(chatCalls).toBe(0);
  await expect(page.locator('#sendBtn')).toBeEnabled();   // the learner can answer immediately
});

// The empty-transcript fallback is the OLD behaviour and must stay: if the very
// first exchange never landed there is no question to hand back, so resume opens
// the probe the way begin() does.
// Counter-example: return early from resume() regardless of `prior.length` -> the
// learner lands on a blank chat screen with nothing to answer, and this fails.
test('resuming a probe with NO persisted turns still opens the diagnostic', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"What stops the recursion?"}\n\n'
        + 'data: {"type":"done"}\n\n',
  }); });

  await page.goto('/probe.html?sessionId=probe-v2-00000000-0000-0000-0000-000000000002');

  await expect(page.locator('#turnNow .message.assistant')).toContainText('What stops the recursion?');
  await expect.poll(() => chatCalls).toBe(1);
});

// -- a refresh during the CLOSING problem re-poses it, not the scan (2026-08-24) --
// The closing problem is streamed over SSE and never persisted, so it cannot come
// back through the transcript replay. /result reports it on in_progress and resume
// hands it to poseTransferProblem, which is what arms the SEALED composer (answers
// post to /transfer, never to /api/chat, so the model can never see them).
// Counter-example: drop the `j.transferPending` branch in enterResumedSession ->
// the learner is replayed into the scan, the closing problem never appears, and the
// answer posts to /api/chat instead of /transfer. Both assertions below go red.
test('refreshing during the closing problem re-poses it into the sealed composer', async ({ page }) => {
  let chatCalls = 0;
  let transferBody = null;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: {
    status: 'in_progress',
    transferPending: true,
    transferProblem: 'Design a cache for a recursive solver.',
  } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [
    { id: 1, role: 'assistant', content: 'What stops the recursion?' },
    { id: 2, role: 'user', content: 'The base case returns without calling itself.' },
  ] } }));
  await page.route('**/api/probe/v2/transfer', (r) => {
    transferBody = JSON.parse(r.request().postData() || '{}');
    return r.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"BACK IN THE SCAN"}\n\n'
        + 'data: {"type":"done"}\n\n',
  }); });

  await page.goto('/probe.html?sessionId=probe-v2-00000000-0000-0000-0000-000000000003');

  // The close is back, announced, and the composer is in submit-the-answer mode.
  await expect(page.locator('#turnNow')).toContainText('Design a cache for a recursive solver.');
  await expect(page.locator('#turnNow .turn-break.closing')).toHaveText('Closing problem');
  await expect(page.locator('#chatScreen')).toHaveAttribute('data-mode', 'transfer');
  await expect(page.locator('#sendBtn')).toHaveText('Submit my answer');
  await expect(page.locator('#messages')).not.toContainText('BACK IN THE SCAN');

  // THE SEAL: the answer goes to /transfer and the model is never called.
  // #input is the CodeComposer contenteditable, not a textarea. Its .focus() facade
  // puts the caret in the right block; a plain click on the wrapper does not.
  await page.evaluate(() => document.getElementById('input').focus());
  await page.keyboard.type('I would memoize on the argument tuple.');
  await page.locator('#sendBtn').click();
  await expect.poll(() => transferBody && transferBody.answer).toBe('I would memoize on the argument tuple.');
  expect(chatCalls).toBe(0);
});

// An ANSWERED close must not come back. /result stops reporting it, so this is the
// ordinary replay path -- proven here from the client side so the two halves of the
// fix cannot drift apart.
test('a resume with no pending close still replays the scan normally', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [
    { id: 1, role: 'assistant', content: 'What stops the recursion?' },
  ] } }));

  await page.goto('/probe.html?sessionId=probe-v2-00000000-0000-0000-0000-000000000004');

  await expect(page.locator('#turnNow')).toContainText('What stops the recursion?');
  await expect(page.locator('#chatScreen')).not.toHaveAttribute('data-mode', 'transfer');
  await expect(page.locator('#sendBtn')).not.toHaveText('Submit my answer');
});

// ── RESUME ENTRY (2026-08-24): re-opening the professor's link must not restart ──
// The bug: a learner opened the link, answered four questions, closed the tab and
// re-opened the SAME link. Nothing had ever stamped ?sessionId into probe.html's own
// URL, so they arrived with no session id and /start minted a second probe -- back at
// question 1, with the half-finished scan orphaned in the DB and double-counted in the
// pilot's completion numbers.
//
// Two halves, one per test below: stamp the id into the URL so a reload resumes, and
// honour /start's resumed:true so a re-click of the link resumes too.

// Counter-example: delete the `stampSessionUrl(sessionId)` call in begin() -> the URL
// still reads ?materialId=m1 alone, a reload has nothing to resume from, and this fails.
test('starting a scan stamps ?sessionId into the URL so a reload resumes it', async ({ page }) => {
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 'probe-v2-fresh-1', resumed: false } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/chat', (r) => r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"Walk me through the base case."}\n\ndata: {"type":"done"}\n\n',
  }));

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#messages')).toContainText('Walk me through the base case');

  const url = new URL(page.url());
  expect(url.searchParams.get('sessionId')).toBe('probe-v2-fresh-1');
  expect(url.searchParams.get('materialId')).toBe('m1');   // the material must survive the stamp

  // ...and the stamp is only worth anything if RELOADING it resumes. This is the
  // literal user story: answer a question, close the tab, come back. Both params are
  // now on the URL, so this also pins that ?sessionId wins over ?materialId at boot —
  // otherwise the learner lands on the 'Join a session' start screen and begins again.
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [
    { id: 1, role: 'assistant', content: 'Walk me through the base case.' },
    { id: 2, role: 'user', content: 'It returns without recursing.' },
  ] } }));
  await page.reload();
  await expect(page.locator('#startScreen')).toBeHidden();
  await expect(page.locator('#turnNow')).toContainText('It returns without recursing.');
});

// The other door into the same bug. Even with the URL stamped, a learner who re-clicks
// the professor's link out of their history/email arrives at ?materialId only and
// presses Begin -- so /start hands back the unfinished scan (resumed:true) and begin()
// MUST route into the resume path instead of streaming a fresh opener.
// Counter-example: delete the `if (j.resumed)` branch in begin() -> it falls through to
// the 'Begin.' push, chatCalls becomes 1, "RE-ASKED OPENER" renders over the learner's
// own history, and this fails. That is exactly the bug 9b22e85 fixed, arriving by a
// different route.
test('re-clicking the link on an unfinished scan resumes it instead of re-opening', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 'probe-v2-existing-9', resumed: true } }));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [
    { id: 1, role: 'assistant', content: 'What stops the recursion?' },
    { id: 2, role: 'user', content: 'The base case returns without calling itself.' },
  ] } }));
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"RE-ASKED OPENER"}\n\ndata: {"type":"done"}\n\n',
  }); });

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);

  // Their own work is back on screen...
  await expect(page.locator('#turnNow')).toContainText('The base case returns without calling itself.');
  // ...and nothing was generated, so nothing was re-asked.
  await expect(page.locator('#messages')).not.toContainText('RE-ASKED OPENER');
  expect(chatCalls).toBe(0);
  // And the resumed id is stamped too, so the NEXT reload skips /start entirely.
  expect(new URL(page.url()).searchParams.get('sessionId')).toBe('probe-v2-existing-9');
});

// A FAILED transcript read must never look like an EMPTY one (2026-08-24, follow-up
// to 2d08e1b). loadPriorTurns returned [] on any non-ok response, and resume()'s
// empty-transcript branch treats [] as "the first exchange never landed" and re-opens
// the diagnostic with the 'Begin.' opener. On a session that already HAS answers that
// is corruption, not recovery: a second opener is appended to a real transcript, and
// because the client's `messages` array is empty the learner's next answer is sent to
// the Prober with none of their history behind it.
//
// The invariant: a transcript read that FAILS generates nothing and sends nothing. It
// says so and stops; a refresh is what recovers it.
// Counter-example: restore `if (!res.ok) return [];` in loadPriorTurns -> chatCalls
// becomes 1, "RE-ASKED OPENER" renders, the composer is live, and this fails.
test('a FAILED transcript read stops — it never re-opens the probe as if empty', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ status: 500, json: { error: 'internal' } }));
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"RE-ASKED OPENER"}\n\ndata: {"type":"done"}\n\n',
  }); });

  await page.goto('/probe.html?sessionId=probe-v2-00000000-0000-0000-0000-000000000002');

  // The message first: it is the assertion that WAITS, so it gives a re-opening
  // stream time to arrive rather than racing it. Asserting chatCalls first would
  // read 0 before the request was even made and pass on a broken build.
  await expect(page.locator('#messages')).toContainText('refresh'); // it says what to do
  await expect(page.locator('#messages')).not.toContainText('RE-ASKED OPENER');
  await expect(page.locator('#sendBtn')).toBeDisabled();            // no answering into an empty history
  expect(chatCalls).toBe(0);                                        // nothing generated
});

// The genuinely-empty case is the OLD behaviour and must survive the guard above:
// a transcript read that SUCCEEDS and returns zero turns means the first exchange
// never landed, so there is no question to hand back and resume opens the probe.
// Counter-example: treat [] like a failed read -> the learner lands on a dead screen
// with nothing to answer, and this fails.
test('an EMPTY-but-successful transcript read still opens the probe', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/*/result', (r) => r.fulfill({ json: { status: 'in_progress' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({ json: spineAt('p1', 'Base case') }));
  await page.route('**/api/probe/v2/*/transcript', (r) => r.fulfill({ json: { turns: [] } }));
  await page.route('**/api/chat', (r) => { chatCalls += 1; return r.fulfill({
    status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"token","content":"Walk me through the base case."}\n\ndata: {"type":"done"}\n\n',
  }); });

  await page.goto('/probe.html?sessionId=probe-v2-00000000-0000-0000-0000-000000000003');

  await expect(page.locator('#messages')).toContainText('Walk me through the base case');
  expect(chatCalls).toBe(1);
});

// ─────────────────────────────────────────────────────────────────────
// THE ANSWER MUST NEVER REACH THE LEARNER PANE — the 2026-08-26 walk leak.
//
// The Decomposer's `label` is ground truth. The session-redesign spec called it a
// "concept name" and the rail + the "Now:" heading printed it, so the learner read
// the answer immediately above the question asking for it. These two drive the REAL
// server shaping (shapeSessionSpine) over the REAL leaky payload rather than a
// hand-written fixture, so a regression anywhere in the chain shows up here.
// ─────────────────────────────────────────────────────────────────────
const { shapeSessionSpine } = require('../../lib/probe-spine');

// Verbatim from probe_materials 4b9e41bc ("DFS"), the material Taylor walked.
const WALK_HIERARCHY = [
  { id: 'P3', label: 'Naive recursive Fibonacci runtime: O(2^n) due to exponential branching in the recursion tree', depends_on: [], kind: 'conceptual' },
  { id: 'P7', label: 'Memoized Fibonacci runtime: O(n) time because each of the O(n) distinct subproblems is computed exactly once', depends_on: ['P3'], kind: 'conceptual' },
];

// Counter-example, verified by running it: restore `return { id: p.id, label: p.label }`
// in lib/probe-spine.js pickConcept and this fails on the first assertion — the
// heading reads "Now: Memoized Fibonacci runtime: O(n) time because …".
test('the concept-change heading never carries the answer', async ({ page }) => {
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({
    json: shapeSessionSpine({
      payload: { principle_hierarchy: WALK_HIERARCHY },
      probeState: chatCalls >= 2
        ? { principle_id: 'P7', seen: ['P3', 'P7'], probes: 1 }
        : { principle_id: 'P3', seen: ['P3'], probes: 1 },
    }),
  }));
  await page.route('**/api/chat', (r) => {
    chatCalls += 1;
    return r.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"token","content":"How many distinct subproblems are there?"}\n\ndata: {"type":"done"}\n\n',
    });
  });

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow .message.assistant')).toHaveClass(/landed/);

  await page.locator('#input').evaluate((el) => { el.value = 'Exponential, I think.'; });
  await page.locator('#sendBtn').click();

  const brk = page.locator('#turnNow .turn-break');
  await expect(brk).toHaveText('Now: Memoized Fibonacci runtime');

  // Nothing the learner can see anywhere on the session screen carries the answer.
  const pane = await page.locator('body').innerText();
  expect(pane).not.toContain('computed exactly once');
  expect(pane).not.toContain('exponential branching');
  expect(pane).not.toContain('O(n) time because');
});

// TWO counter-examples, both verified by running them:
//   - change conceptName's over-length branch to return the truncated head instead of
//     '' -> the heading reads "Now: The shortage is the gap between quantity …",
//     handing over the same claim, and the not.toContain at the bottom goes red;
//   - restore `if (b.label) drawBreak(...)` in probe.html -> no marker is drawn at all
//     and the toHaveText goes red. That is the seam Taylor ruled must stay.
test('a label with no name draws a NAMELESS marker and a positional rail row', async ({ page }) => {
  // Verbatim from probe_materials "Price Ceiling" — no separator, states the answer.
  const SENTENCE_HIERARCHY = [
    { id: 'P1', label: 'Price ceiling: a legal maximum price below equilibrium', depends_on: [], kind: 'conceptual' },
    { id: 'P2', label: 'The shortage is the gap between quantity demanded and quantity supplied at the forced price', depends_on: ['P1'], kind: 'conceptual' },
  ];
  let chatCalls = 0;
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill(SUPA_STUB));
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1' } }));
  await page.route('**/api/probe/v2/*/spine', (r) => r.fulfill({
    json: shapeSessionSpine({
      payload: { principle_hierarchy: SENTENCE_HIERARCHY },
      probeState: chatCalls >= 2
        ? { principle_id: 'P2', seen: ['P1', 'P2'], probes: 1 }
        : { principle_id: 'P1', seen: ['P1'], probes: 1 },
    }),
  }));
  await page.route('**/api/chat', (r) => {
    chatCalls += 1;
    return r.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"token","content":"What happens to quantity supplied?"}\n\ndata: {"type":"done"}\n\n',
    });
  });

  await page.goto('/probe.html?materialId=m1');
  await beginNamed(page);
  await expect(page.locator('#turnNow .message.assistant')).toHaveClass(/landed/);

  await page.locator('#input').evaluate((el) => { el.value = 'It falls.'; });
  await page.locator('#sendBtn').click();
  await expect(page.locator('#turnNow .message.assistant')).toHaveClass(/landed/);

  // A NAMELESS marker, not silence and not a truncated claim. Taylor ruled
  // 2026-08-26: the seam has to stay visible even when the concept cannot be named.
  await expect(page.locator('#turnNow .turn-break')).toHaveText('New area');
  await expect(page.locator('#spineSteps')).toContainText('Area 2');
  const pane = await page.locator('body').innerText();
  expect(pane).not.toContain('quantity demanded and quantity supplied');
});
