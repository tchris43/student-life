// Browser tests for the Probe v2 professor + learner UI. The demo/preview surfaces
// render with no auth; the live pages are driven by page.route API mocks, so these
// verify the rendering + the behaviors Taylor asked for (live class map hides the
// demo nav + gates "where to spend review time"; review screen shows a publish bar
// and NO class-map link before publish; the learner flow streams + shows the report).
//
// Run: npx playwright test tests/browser/probe-ui.spec.js
const { test, expect } = require('@playwright/test');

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
test('class map preview (named) shows mean scores + named students + the demo nav', async ({ page }) => {
  await page.goto('/class-gap-map.html?preview=named');
  await expect(page.locator('#concepts')).toContainText('avg');
  await expect(page.locator('#studentList')).toContainText('Alex Chen');
  await expect(page.locator('#viewNav')).toBeVisible();           // demo keeps the switcher
  await expect(page.locator('#footnote')).toContainText('individual'); // named footnote
});

// ── class-gap-map: LIVE hides the demo nav + shows teach-next once completers exist ─
test('class map LIVE (with completers) hides the demo nav + shows where-to-review', async ({ page }) => {
  await page.route('**/api/probe/v2/material/*/reports', (r) => r.fulfill({ json: NAMED_REPORT }));
  await page.goto('/class-gap-map.html?materialId=m1');
  await expect(page.locator('#concepts')).toContainText('Coase theorem');
  await expect(page.locator('#viewNav')).toBeHidden();           // live: NO demo switcher
  await expect(page.locator('#teachNext')).toBeVisible();        // completers → teach-next shows
  await expect(page.locator('#teachNext')).toContainText('Where to spend review time');
});

test('class map LIVE with ZERO completers hides where-to-review + shows empty state', async ({ page }) => {
  const empty = { mode: 'named_gaps', roster: [{ sessionId: 'x', name: 'X', status: 'in_progress' }], aggregate: [{ principleId: 'p1', label: 'Externalities', meanScore: null, n: 0 }], students: [] };
  await page.route('**/api/probe/v2/material/*/reports', (r) => r.fulfill({ json: empty }));
  await page.goto('/class-gap-map.html?materialId=m2');
  await expect(page.locator('#teachNext')).toBeHidden();         // no completers → no teach-next
  await expect(page.locator('#state')).toContainText('No students have completed');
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
test('decomposition view (sample/demo) renders principles + seeds + source link, no publish bar', async ({ page }) => {
  await page.goto('/decomposition-view.html');
  await expect(page.locator('#principles')).toContainText('Externalities', { timeout: 10_000 }); // from sample-decomposition.json
  await expect(page.locator('#seeds')).toContainText('Problem 1');
  await expect(page.locator('#sourceLink')).toBeVisible();        // demo: link to the source PDF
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

// ── learner probe: start → stream (no disclosure banner) ──────────────
test('probe page: begin → streamed Prober message, no disclosure banner', async ({ page }) => {
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'named_gaps', notice: 'Your instructor will see which ideas you found hardest.' } } }));
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"token","content":"Let\'s begin. Walk me through a negative externality."}\n\ndata: {"type":"done"}\n\n' }));
  await page.goto('/probe.html?materialId=m1');
  await page.getByRole('button', { name: 'Begin' }).click();
  await expect(page.locator('#chatDisclosure')).toHaveCount(0);   // banner removed 2026-07-08
  await expect(page.locator('#messages')).toContainText('Walk me through a negative externality');
});

test('probe page with no materialId shows an error + disabled Begin', async ({ page }) => {
  await page.goto('/probe.html');
  await expect(page.locator('#startState')).toContainText('No probe specified');
  await expect(page.getByRole('button', { name: 'Begin' })).toBeDisabled();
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
  // Stub the external Supabase CDN so probe.html's top-level createClient() + authedFetch
  // init succeeds offline (page.route fulfills before the network — no external egress).
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) };',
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
  await page.locator('#beginBtn').click();   // id, not text — the label ("Join a session") drifts

  // Error routed to the RESULT screen, not the hidden chat bubble.
  await expect(page.locator('#resultState')).toContainText('Try again');
  await expect(page.locator('#retryTrigger')).toBeVisible();
  await expect(page.locator('#messages')).not.toContainText('Something went wrong'); // NOT swallowed into chat

  // The retry re-triggers scoring via /finish (a re-poll can't recover a never-scored session).
  await page.locator('#retryTrigger').click();
  await expect.poll(() => finishCalled).toBe(true);
});
