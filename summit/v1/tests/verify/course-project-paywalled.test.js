// @covers L34
// A student who joins a course with its code cannot use the course: its projects
// hit the paywall, and the home screen never shows the course (handoff 2026-11-11,
// "CS 111 — Exam 3 Review", join code RRVAY9). This file pins the SERVER half; the
// page half is tests/browser/dashboard-course-access.spec.js.
//
// Test names are Taylor's (handoff §3 and §5); the student-view probe list is the
// data §2 needs ("probe first, then projects").
//
// Counter-examples:
//   - drop the course check from the session-start gate → "an unpaid student enrolled
//     in a course … no paywall" goes red with a 402.
//   - cover a course copy without re-checking enrollment → "not enrolled … refused"
//     goes red (a student dropped from the course keeps free sessions).
//   - make /api/me/menu say projectsEnabled from the switch alone → "free user … no
//     + New project" goes red.
//   - leave student-view without probes → the course probe never reaches the page.
//
// Run: node --test tests/verify/course-project-paywalled.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.CURRICULUM_DESIGNER_ENABLED = '0';   // read at module load; keeps a first turn on the gate path
delete process.env.PAYWALL_DISABLED;

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = { ...db };
function restoreDb() { Object.assign(db, ORIGINAL); }

const COURSE = 'course-1';
const OWNER = 'prof-1';
const STUDENT = 'student-1';

// An unpaid student (0 credits, no bypass, no subscription) holding a COPY of a
// course project. `enrolled` decides whether they are still in the course.
function installMocks(record, { enrolled }) {
  db.isEnabled = () => true;
  let insertedMeta = null;
  db.getSessionMeta = async () => insertedMeta;
  db.getProfile = async (userId) => ({ userId, creditBalance: 0, totalPaidSessions: 0, isBypass: false });
  db.getSubscription = async () => null;
  db.getPeriodSpendUsd = async () => 0;
  db.getInstructorRole = async () => false;
  db.getProject = async (userId, projectId) => (userId === STUDENT && projectId === 'copy-1'
    ? { id: 'copy-1', name: 'Trees', scopeDescription: null, masterGameplan: null, isTemplate: false,
        courseId: COURSE, probeOptIn: false, probeMaterialId: null }
    : null);
  db.getCourseLight = async (id) => (id === COURSE ? { id: COURSE, title: 'CS 111', description: null, owner_id: OWNER } : null);
  db.isEnrolledIn = async (userId, courseId) => enrolled && userId === STUDENT && courseId === COURSE;
  db.getCourseTemplateItem = async (courseId, itemId) => (courseId === COURSE && itemId === 'tpl-1'
    ? { id: 'tpl-1', course_id: COURSE, unlock_at: null, item_type: 'project', is_template: true } : null);
  db.getOrCreateStudentCopy = async () => { record.copies += 1; return { copyId: 'copy-1', created: true }; };
  db.insertSessionStub = async (args) => {
    record.insertCalls.push(args);
    insertedMeta = { sessionId: args.sessionId, userId: args.userId, isBypassSession: args.isBypassSession,
      accessMode: args.accessMode, projectId: args.projectId ?? null, bypassProjectCurriculum: false,
      phase: 'intake', gameplan: null, consent: false };
  };
  db.getProjectMasterGameplan = async () => null;
  db.getProjectSourceText = async () => '';
  db.getMostRecentScoreGaps = async () => [];
  db.countClosedSessions = async () => 0;
  db.listProjectMemories = async () => [];
  db.recordChatExchange = () => true;
  db.recordTokenUsage = async () => {};
  db.atomicDecrementCredit = async () => { record.decrements += 1; return { success: false, reason: 'insufficient_credits' }; };
}

let server; let baseUrl;
test.before(() => new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); }));
test.after(() => { restoreDb(); return new Promise((resolve) => server.close(resolve)); });

const as = (userId) => ({ 'Content-Type': 'application/json', 'X-Test-User-Id': userId });
function firstTurn(userId, projectId) {
  return fetch(`${baseUrl}/api/chat`, { method: 'POST', headers: as(userId), body: JSON.stringify({
    sessionId: 'cpp-' + Math.random().toString(36).slice(2, 10),
    messages: [{ role: 'user', content: 'hi' }], consent: false, projectId,
  }) });
}

test('given an unpaid student enrolled in a course, when they start a course project, then a session starts with no paywall or credit error', async () => {
  const record = { insertCalls: [], decrements: 0, copies: 0 };
  installMocks(record, { enrolled: true });
  const start = await fetch(`${baseUrl}/api/courses/${COURSE}/items/tpl-1/start`, { method: 'POST', headers: as(STUDENT) });
  assert.equal(start.status, 200, 'the course item did not start');
  const { copyId } = await start.json();

  const res = await firstTurn(STUDENT, copyId);
  const body = await res.text();
  assert.notEqual(res.status, 402, `paywalled: ${body}`);
  assert.ok(!/insufficient_credits|no_access/.test(body), `credit error in the stream: ${body.slice(0, 300)}`);
  assert.equal(record.insertCalls.length, 1, 'no session was created');
  assert.equal(record.insertCalls[0].accessMode, 'course', 'the session must record that the course paid for it');
  assert.equal(record.insertCalls[0].isBypassSession, true, 'every credit decrement skips on this flag');
  assert.equal(record.decrements, 0, 'a course session must never touch credits');
  restoreDb();
});

test('given an unpaid student who is not enrolled, when they request that course\'s project, then they are refused', async () => {
  const record = { insertCalls: [], decrements: 0, copies: 0 };
  installMocks(record, { enrolled: false });
  const start = await fetch(`${baseUrl}/api/courses/${COURSE}/items/tpl-1/start`, { method: 'POST', headers: as(STUDENT) });
  assert.equal(start.status, 404, 'a student outside the course got its project');
  assert.equal(record.copies, 0);
  // A copy kept from before they left the course is NOT a free pass.
  const res = await firstTurn(STUDENT, 'copy-1');
  assert.equal(res.status, 402, 'a student no longer in the course still got a free session');
  assert.equal(record.insertCalls.length, 0);
  restoreDb();
});

test('given a free user, when they open the dashboard, then they see no "+ New project" button, and POST to create a project is still refused by the server', async () => {
  const record = { insertCalls: [], decrements: 0, copies: 0 };
  installMocks(record, { enrolled: true });
  const saved = process.env.PROJECTS_ENABLED;
  try {
    // The button follows /api/me/menu's projectsEnabled. With the projects switch
    // OFF (prod today) nobody gets it; with it ON a free user still must not.
    for (const flag of ['0', '1']) {
      process.env.PROJECTS_ENABLED = flag;
      const menu = await (await fetch(`${baseUrl}/api/me/menu`, { headers: as(STUDENT) })).json();
      assert.equal(menu.projectsEnabled, false, `free user offered + New project with PROJECTS_ENABLED=${flag}`);
    }
    process.env.PROJECTS_ENABLED = '0';
    const create = await fetch(`${baseUrl}/api/projects`, { method: 'POST', headers: as(STUDENT), body: JSON.stringify({ name: 'Mine' }) });
    assert.equal(create.status, 403);
  } finally {
    if (saved === undefined) delete process.env.PROJECTS_ENABLED; else process.env.PROJECTS_ENABLED = saved;
    restoreDb();
  }
});

test('the course student view lists the course\'s published probes, so the home screen can show the probe first', async () => {
  const record = { insertCalls: [], decrements: 0, copies: 0 };
  installMocks(record, { enrolled: true });
  db.getCourseStudentView = async () => ({ id: COURSE, title: 'CS 111', description: null, isOwner: false,
    items: [{ id: 'tpl-1', name: 'Trees', itemType: 'project', unlockAt: null, copyId: null }] });
  db.listPublishedCourseProbes = async (courseId) => (courseId === COURSE ? [{ materialId: 'mat-1', title: 'Exam 3 probe' }] : []);
  const res = await fetch(`${baseUrl}/api/courses/${COURSE}/student-view`, { headers: as(STUDENT) });
  assert.equal(res.status, 200);
  const view = await res.json();
  assert.deepEqual(view.probes, [{ materialId: 'mat-1', title: 'Exam 3 probe' }]);
  restoreDb();
});
