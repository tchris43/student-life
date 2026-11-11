// @covers L35
// A NEW STUDENT'S WHOLE COURSE PATH, AGAINST A REAL SERVER AND THE STAGING DATABASE.
//
// Signs up through the form -> types the course join code into the dashboard box ->
// sees the course and its project -> presses Start with no paywall -> the project
// opens on the TEMPLATE'S carve, and no decompose job is kicked for the copy.
//
// WHY A REAL SERVER, NOT STUBS. The bug this guards (prod 2026-11-11, fixed a684398)
// lived in the server: getOrCreateStudentCopy copied the template's text but not its
// carve, so the session-start gate saw "has source, never decomposed" and kicked a
// fresh decompose for every student. A test that fakes the server's answers cannot
// see that. So this spec starts its OWN server (mock AI, staging database) and
// leaves every API real; only the model is stubbed (TEST_MOCK_ANTHROPIC=1).
// The node-level guard for the same bug, which DOES run in the deploy gate, is
// tests/verify/course-copy-recarves.test.js.
//
// SKIPPED ("SETUP:") without staging keys in summit/v1/.env.pilot (PILOT_DB_URL,
// PILOT_DB_ANON_KEY, PILOT_DB_SERVICE_KEY) — which is the deploy gate. Run it by hand:
//   npx playwright test tests/browser/student-course-path.spec.js
//
// WORLD. Each run makes its own instructor, course (unique title + join code) and
// template project whose carve is already 'ready', then deletes the course, the
// template and the student's copy afterwards. The two auth users are left behind,
// like every pilot account (staging is schema-only test data, ruling #66).
//
// Seen RED on c51256c (the commit before a684398) at the decompose step, GREEN on main.
// Counter-example: drop the carve columns from getOrCreateStudentCopy's insert ->
// the copy is not 'ready', /api/chat answers 409 decompose_pending, red.

const { test, expect } = require('@playwright/test');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const V1 = path.join(__dirname, '..', '..');
require('dotenv').config({ path: path.join(V1, '.env.pilot'), quiet: true });

const STAGING = {
  url: process.env.PILOT_DB_URL,
  anon: process.env.PILOT_DB_ANON_KEY,
  service: process.env.PILOT_DB_SERVICE_KEY,
};
const HAS_STAGING = !!(STAGING.url && STAGING.anon && STAGING.service);
// AUDIT: hard stop — this spec signs people up and writes courses. Never production.
const PRODUCTION_SUPABASE_REF = 'fqrbvnmkwabruuxeeyge';
if (STAGING.url && STAGING.url.includes(PRODUCTION_SUPABASE_REF)) {
  throw new Error('Refusing to run student-course-path against the PRODUCTION Supabase project.');
}

const PORT = Number(process.env.COURSE_PATH_PORT || 3093);
const BASE_URL = `http://localhost:${PORT}`;

const PROSE = 'Trees. A tree has a label and a list of branches, and each branch is itself a tree. '
  + 'A leaf is a tree with no branches. To gather every label, visit the root, then gather each branch.';
const DECOMPOSITION = [
  { unit_id: 'tree_structure', title: 'What a tree is', leaves: [{ leaf_key: 'tree_structure_l1', label: 'a branch is itself a tree' }] },
  { unit_id: 'tree_gather', title: 'Gathering labels', leaves: [{ leaf_key: 'tree_gather_l1', label: 'visit the root, then each branch' }] },
];
const LINKS = [{ from_unit_id: 'tree_structure', to_unit_id: 'tree_gather', statement: 'Because a branch is a whole tree, gathering recurses.' }];

test.describe.configure({ mode: 'serial' });
test.skip(!HAS_STAGING, 'SETUP: needs PILOT_DB_URL, PILOT_DB_ANON_KEY and PILOT_DB_SERVICE_KEY (staging) in summit/v1/.env.pilot');

let server = null;
let serverLog = '';
let db = null;
const world = {};

async function waitForServer() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`server exited (${server.exitCode}):\n${serverLog.slice(-2000)}`);
    try {
      const res = await fetch(`${BASE_URL}/supabase-config.js`);
      if (res.ok) {
        // The page must sign in to STAGING — the same project this spec seeds.
        const body = await res.text();
        if (!body.includes(new URL(STAGING.url).host)) throw new Error('server is not pointed at staging');
        return;
      }
    } catch (err) {
      if (/not pointed at staging/.test(err.message)) throw err;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server never answered on ${BASE_URL}:\n${serverLog.slice(-2000)}`);
}

test.beforeAll(async () => {
  test.setTimeout(120_000);
  // AUDIT: every value below is EXPLICIT on purpose. server.js loads summit/v1/.env,
  // which points at PRODUCTION and holds a real model key — dotenv never overrides a
  // variable that is already set, even to '', so setting them here is what keeps this
  // run on staging and off the paid model.
  server = spawn(process.execPath, ['server.js'], {
    cwd: V1,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: 'test',
      TEST_MOCK_ANTHROPIC: '1',
      ANTHROPIC_API_KEY: 'blank-for-course-path-spec',
      SUMMIT_TEST_AUTH: '1',
      SENTRY_ENABLED: '0',
      SUPABASE_URL: STAGING.url,
      SUPABASE_SERVICE_KEY: STAGING.service,
      SUPABASE_ANON_KEY: STAGING.anon,
      SUPABASE_TODOS_URL: '',
      SUPABASE_TODOS_SERVICE_KEY: '',
      TYPESAFE_API_KEY: '',
      // Production's flags for the path under test: with DECOMPOSE_SPLIT_ENABLED off the
      // session-start gate never runs and this spec would pass on the broken code.
      DECOMPOSE_SPLIT_ENABLED: '1',
      CURRICULUM_DESIGNER_ENABLED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  await waitForServer();

  // db.js reads SUPABASE_* lazily on first call; point this worker's copy at staging.
  process.env.SUPABASE_URL = STAGING.url;
  process.env.SUPABASE_SERVICE_KEY = STAGING.service;
  db = require('../../db.js');
  const Accounts = require('../pilot/helpers/accounts.js');

  // The instructor and their course: unique title + join code per run.
  const tag = crypto.randomBytes(4).toString('hex');
  const instructor = await Accounts.createReadyAccount(BASE_URL, {
    email: `summit-pilot+course-path-prof-${tag}@example.com`,
    password: process.env.PILOT_PASSWORD || 'pilot-pass-123',
    role: 'Instructor',
  });
  world.ownerId = instructor.userId;
  world.title = `Course path ${tag}`;
  world.joinCode = `CP${tag.toUpperCase()}`;
  const course = await db.createCourse({ userId: world.ownerId, title: world.title, joinCode: world.joinCode });
  world.courseId = course.courseId;

  // The template project, with source and a carve that is already 'ready' — written
  // through the same db.js functions the decompose runner uses.
  const item = await db.createCourseItem({ ownerId: world.ownerId, courseId: world.courseId, name: 'Trees', itemType: 'project' });
  world.templateId = item.itemId;
  await db.createProjectSourceFile({ projectId: world.templateId, filename: 'trees.md', mimeType: 'text/markdown', parsedText: PROSE });
  await db.setProjectDecomposeOutput(world.templateId, { prose: PROSE, decomposition: DECOMPOSITION, links: LINKS });
  const stamped = await db.setProjectDecomposeStatus(world.templateId, { status: 'ready' });
  if (!stamped.updated) throw new Error('could not mark the template carve ready');
});

test.afterAll(async () => {
  try {
    if (db && world.copyId && world.studentId) await db.deleteProject({ userId: world.studentId, projectId: world.copyId });
    if (db && world.courseId) await db.deleteCourse({ ownerId: world.ownerId, courseId: world.courseId });
  } catch (err) {
    console.warn(`[student-course-path] cleanup failed (staging rows left for course ${world.courseId}): ${err.message}`);
  }
  if (server && server.exitCode === null) server.kill();
});

async function copyRow(copyId) {
  const { createClient } = require('@supabase/supabase-js');
  const admin = createClient(STAGING.url, STAGING.service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.from('projects')
    .select('id, user_id, template_project_id, decompose_status, decompose_attempts, master_decomposition, master_decomposition_links, master_decomposed_source')
    .eq('id', copyId).maybeSingle();
  if (error) throw new Error(`reading copy ${copyId}: ${error.message}`);
  return data;
}

test('given a course whose project template is already carved, when a new student signs up, enters the join code in the dashboard box and starts the project, then they see the course and its project, meet no paywall, and the project opens on the template\'s carve with no new decompose job', async ({ browser }) => {
  test.setTimeout(4 * 60_000);
  const { signUp } = require('../pilot/helpers/world.js');
  const context = await browser.newContext({ baseURL: BASE_URL });
  context.setDefaultTimeout(20_000);
  const page = await context.newPage();

  // 1. Signs up through the real form.
  await test.step('signs up', () => signUp(test, page, { label: 'course-path-student' }));

  // 2. The course join code in the dashboard box lands on the course page.
  await test.step('enters the join code in the dashboard box', async () => {
    await page.goto('/onboarding/dashboard.html');
    await page.locator('#home-join-input').fill(world.joinCode);
    await page.locator('#home-join-btn').click();
    await page.waitForURL(`**/onboarding/course-student.html?id=${world.courseId}`);
  });

  // 3. Sees the course with its items.
  const row = page.locator('.item-row');
  await test.step('sees the course and its project', async () => {
    await expect(page.getByText(world.title).first()).toBeVisible();
    await expect(row.filter({ hasText: 'Trees' })).toHaveCount(1);
  });

  // 4. Start — no paywall; lands on the project.
  let startStatus = null;
  let firstChat = null;
  page.on('response', async (res) => {
    if (res.url().includes(`/items/${world.templateId}/start`)) startStatus = res.status();
    if (!firstChat && new URL(res.url()).pathname === '/api/chat' && res.request().method() === 'POST') {
      firstChat = { status: res.status(), body: await res.text().catch(() => '') };
    }
  });
  await test.step('starts the course project with no paywall', async () => {
    await row.filter({ hasText: 'Trees' }).getByRole('button', { name: 'Start' }).click();
    await page.waitForURL((u) => u.pathname === '/' && u.searchParams.has('projectId'));
    expect(startStatus).toBe(200);
    expect(page.url()).not.toContain('paywall');
    world.copyId = new URL(page.url()).searchParams.get('projectId');
    expect(world.copyId).not.toBe(world.templateId);
  });

  // 5. The project opens on the template's carve; no decompose job for the copy.
  await test.step('opens on the template\'s carve with no new decompose job', async () => {
    const copy = await copyRow(world.copyId);
    world.studentId = copy.user_id;   // for cleanup
    expect(copy.template_project_id).toBe(world.templateId);
    expect(copy.master_decomposition).toEqual(DECOMPOSITION);
    expect(copy.master_decomposition_links).toEqual(LINKS);
    expect(copy.master_decomposed_source).toBe(PROSE);
    // The project opens on the intake chooser; the session-start call (/api/chat) fires
    // when the student picks the conversation. The gate there either lets the copy
    // through or answers 409 decompose_pending and bounces to the project page.
    await page.getByRole('button', { name: /Design with Summit/ }).click();
    await expect.poll(() => firstChat, { timeout: 30_000 }).not.toBeNull();
    expect(firstChat.body).not.toContain('decompose_pending');
    expect(new URL(page.url()).pathname).toBe('/');
    const after = await copyRow(world.copyId);
    expect(after.decompose_status).toBe('ready');
    expect(after.decompose_attempts || 0).toBe(0);
  });

  await context.close();
});
