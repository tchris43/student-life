// @covers L33
// A STUDENT WITH A COURSE CODE, DRIVEN IN A REAL BROWSER (handoff 2026-11-11).
//
// Found on prod: the course code RRVAY9 typed into the dashboard's only box went to
// probe.html?materialId=RRVAY9 -> "Could not start. Please try again." Joining only
// existed in signup onboarding, and a student who did join never saw the course on
// the home screen. Test names are Taylor's (§1, §2, §3, §4). The server half (paywall,
// menu flag, the probe list in the student view) is
// tests/verify/course-project-paywalled.test.js.
//
// Every API the page calls is stubbed, so these say what the PAGE does with each
// answer, not whether the server gives it.
//
// Counter-examples:
//   - send a bare code straight to resolveProbeTarget again -> §1 tests 1-3 go red
//     (the page navigates to probe.html?materialId=RRVAY9).
//   - try the course join for a probe id too -> "a valid probe code ... opens as
//     today" goes red (the join was called).
//   - drop the home course section -> §2's first test goes red; render it with no
//     courses -> §2's second goes red.
//   - put the free-user branch of the subscription strip back -> §4 goes red.

const { test, expect } = require('@playwright/test');

const PROJECT_REF = 'fqrbvnmkwabruuxeeyge';
const AUTH_KEY = `sb-${PROJECT_REF}-auth-token`;
const COURSE_ID = 'ab6be19d-02d5-488d-8d70-ef768dce1e1c';
const PROBE_ID = '958f3109-88b0-4a48-8e2a-4d9f49cbe511';

function mockSession() {
  return {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
      + '.eyJzdWIiOiJtb2NrLWNvdXJzZS1zdHVkZW50IiwiaXNzIjoic3VtbWl0LXRlc3QiLCJleHAiOjk5OTk5OTk5OTl9'
      + '.summit-course-access-fake-signature',
    refresh_token: 'mock-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'mock-course-student', email: 'course-student@summit-test.local' },
  };
}

const json = (body, status = 200) => (r) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const VIEW = {
  id: COURSE_ID, title: 'CS 111 — Exam 3 Review', description: null, isOwner: false,
  items: [
    { id: 'tpl-trees', name: 'Trees', itemType: 'project', unlockAt: null, copyId: null },
    { id: 'tpl-lists', name: 'Linked Lists', itemType: 'standalone', unlockAt: null, copyId: null },
  ],
  probes: [{ materialId: PROBE_ID, title: 'CS111 Exam 3 Material' }],
};

// A free student: no subscription, not bypass, projects not offered.
async function freeStudent(page, { courses = [], join = null } = {}) {
  const calls = { join: [] };
  await page.addInitScript(
    ({ key, session }) => { try { localStorage.setItem(key, JSON.stringify(session)); } catch (_) {} },
    { key: AUTH_KEY, session: mockSession() },
  );
  await page.route('**/@supabase/supabase-js@*', (r) => r.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase = { createClient: () => ({ auth: {'
      + ' getSession: async () => ({ data: { session: ' + JSON.stringify(mockSession()) + ' } }),'
      + ' onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),'
      + ' signOut: async () => ({}) } }) };',
  }));
  await page.route('**/api/me/menu', json({ isPaying: false, projectsEnabled: false, menu: [], settings: [] }));
  await page.route('**/api/me/credits', json({ creditBalance: 0, isBypass: false, subscription: null }));
  await page.route('**/api/my-sessions', json({ sessions: [] }));
  await page.route('**/api/projects', json({ projects: [] }));
  await page.route('**/api/courses', json({ courses }));
  await page.route(`**/api/courses/${COURSE_ID}/student-view`, json(VIEW));
  await page.route('**/api/courses/join', async (r) => {
    calls.join.push(JSON.parse(r.request().postData() || '{}'));
    const [status, body] = join || [404, { error: 'code_not_found' }];
    await r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // Destinations: answered with a blank page so the test can read where it landed.
  await page.route('**/probe.html?**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>probe</p>' }));
  await page.route('**/onboarding/course-student.html?**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>course</p>' }));
  return calls;
}

async function enterCode(page, code) {
  await page.goto('/onboarding/dashboard.html');
  await page.locator('#home-join-input').fill(code);
  await page.locator('#home-join-btn').click();
}

// ── §1 One code box ────────────────────────────────────────────────────────────
test('given a signed-in student, when they enter a valid course join code in the dashboard code box, then they are enrolled and land on that course\'s page', async ({ page }) => {
  const calls = await freeStudent(page, { join: [200, { courseId: COURSE_ID, title: VIEW.title, alreadyEnrolled: false, alreadyManager: false }] });
  await enterCode(page, 'RRVAY9');
  await page.waitForURL(`**/onboarding/course-student.html?id=${COURSE_ID}`);
  expect(calls.join).toEqual([{ code: 'RRVAY9' }]);
});

test('given a student already enrolled in that course, when they enter the same code again, then they land on the course with no error and no duplicate enrollment', async ({ page }) => {
  const calls = await freeStudent(page, { join: [200, { courseId: COURSE_ID, title: VIEW.title, alreadyEnrolled: true, alreadyManager: false }] });
  await enterCode(page, ' rrvay9 ');
  await page.waitForURL(`**/onboarding/course-student.html?id=${COURSE_ID}`);
  expect(calls.join.length).toBe(1);   // one join call; the server's enrollByCode answers alreadyEnrolled without inserting
});

test('given a code that is neither a probe nor a course, when they press Start, then they see "We couldn\'t find that code — check with your instructor" and stay on the dashboard', async ({ page }) => {
  await freeStudent(page);
  await enterCode(page, 'ZZZZZZ');
  await expect(page.locator('#home-join-error')).toHaveText('We couldn\'t find that code — check with your instructor');
  await expect(page.locator('#home-join-error')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/onboarding/dashboard.html');
  await expect(page.locator('#home-join-btn')).toBeEnabled();
});

test('given a valid probe code, when they enter it, then the probe still opens as today', async ({ page }) => {
  const calls = await freeStudent(page);
  await enterCode(page, PROBE_ID);
  await page.waitForURL(`**/probe.html?materialId=${PROBE_ID}`);
  expect(calls.join.length).toBe(0);
  // A pasted probe LINK too.
  await enterCode(page, `https://summitproficiency.com/probe.html?materialId=${PROBE_ID}`);
  await page.waitForURL(`**/probe.html?materialId=${PROBE_ID}`);
  expect(calls.join.length).toBe(0);
});

// ── §2 Course on the home screen ────────────────────────────────────────────────
test('given a student enrolled in a course, when they open the dashboard, then they see the course title and each item in it (probe first, then projects) with a Start button and a clear label: "Probe" vs "Project"', async ({ page }) => {
  await freeStudent(page, { courses: [{ id: COURSE_ID, title: VIEW.title, role: 'student' }] });
  await page.goto('/onboarding/dashboard.html');
  const section = page.locator('#home-courses');
  await expect(section).toBeVisible();
  await expect(section).toContainText(VIEW.title);
  const rows = section.locator('[data-course-item]');
  await expect(rows).toHaveCount(3);
  const expected = [['CS111 Exam 3 Material', 'Probe'], ['Trees', 'Project'], ['Linked Lists', 'Project']];
  for (let i = 0; i < expected.length; i++) {
    await expect(rows.nth(i)).toContainText(expected[i][0]);
    await expect(rows.nth(i).locator('[data-kind-label]')).toHaveText(expected[i][1]);
    await expect(rows.nth(i).getByRole('button', { name: 'Start' }).or(rows.nth(i).getByRole('link', { name: 'Start' }))).toBeVisible();
  }
});

test('given a student with no courses, when they open the dashboard, then no empty course section appears', async ({ page }) => {
  await freeStudent(page, { courses: [] });
  await page.goto('/onboarding/dashboard.html');
  await expect(page.locator('#home-join-input')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#home-courses')).toBeHidden();
});

// ── §3 No self-created projects ─────────────────────────────────────────────────
test('given a free user, when they open the dashboard, then they see no "+ New project" button', async ({ page }) => {
  await freeStudent(page);
  await page.goto('/onboarding/dashboard.html#projects');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#open-new-project')).toBeHidden();
});

// ── §4 Banner hidden ────────────────────────────────────────────────────────────
test('given a free user, when they open the dashboard, then the "Full access is by access code" banner is not shown', async ({ page }) => {
  await freeStudent(page);
  await page.goto('/onboarding/dashboard.html');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Full access is by access code')).toHaveCount(0);
  await expect(page.locator('#home-subscription')).toBeHidden();
});
