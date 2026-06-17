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
    { principleId: 'p1', label: 'Externalities', solidPct: 80, gapPct: 12, n: 2 },
    { principleId: 'p2', label: 'Coase theorem', solidPct: 40, gapPct: 55, n: 2 },
  ],
  students: [
    { sessionId: 'a', name: 'Alex Chen', status: 'completed', gaps: 'Stalled at the Coase bargaining step.', principleGaps: [{ principleId: 'p2', label: 'Coase theorem', status: 'gap' }] },
  ],
};

// ── class-gap-map: demo preview ───────────────────────────────────────
test('class map preview (named) shows ownership + named students + the demo nav', async ({ page }) => {
  await page.goto('/class-gap-map.html?preview=named');
  await expect(page.locator('#concepts')).toContainText('% own it');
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
  const empty = { mode: 'named_gaps', roster: [{ sessionId: 'x', name: 'X', status: 'in_progress' }], aggregate: [{ principleId: 'p1', label: 'Externalities', solidPct: 0, gapPct: 0, n: 0 }], students: [] };
  await page.route('**/api/probe/v2/material/*/reports', (r) => r.fulfill({ json: empty }));
  await page.goto('/class-gap-map.html?materialId=m2');
  await expect(page.locator('#teachNext')).toBeHidden();         // no completers → no teach-next
  await expect(page.locator('#state')).toContainText('No students have completed');
});

// ── professor hub: material list + actions ────────────────────────────
test('professor hub lists materials with status-appropriate actions', async ({ page }) => {
  await page.route('**/api/probe/v2/materials', (r) => r.fulfill({ json: { materials: [
    { materialId: 'm-pub', title: 'Published Unit', status: 'published', reportMode: 'named_gaps' },
    { materialId: 'm-ready', title: 'Ready Unit', status: 'ready', reportMode: 'named_gaps' },
  ] } }));
  await page.goto('/professor.html');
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

// ── learner probe: start → stream → disclosure ────────────────────────
test('probe page: begin → disclosure banner + streamed Prober message', async ({ page }) => {
  await page.route('**/api/probe/v2/start', (r) => r.fulfill({ json: { ok: true, sessionId: 's1', disclosure: { mode: 'named_gaps', notice: 'Your instructor will see which ideas you found hardest.' } } }));
  await page.route('**/api/chat', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"token","content":"Let\'s begin. Walk me through a negative externality."}\n\ndata: {"type":"done"}\n\n' }));
  await page.goto('/probe.html?materialId=m1');
  await page.getByRole('button', { name: 'Begin' }).click();
  await expect(page.locator('#chatDisclosure')).toContainText('instructor will see');
  await expect(page.locator('#messages')).toContainText('Walk me through a negative externality');
});

test('probe page with no materialId shows an error + disabled Begin', async ({ page }) => {
  await page.goto('/probe.html');
  await expect(page.locator('#startState')).toContainText('No probe specified');
  await expect(page.getByRole('button', { name: 'Begin' })).toBeDisabled();
});
