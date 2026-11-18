// TRUSTED TEST — Taylor 2026-11-18. Companion to project-creation-locked.test.js.
//
//   GIVEN the projects lock is on and PROJECTS_ALLOWED_USER_IDS names one user,
//   WHEN  that user and other students request project creation,
//   THEN  only the listed user gets a project; every other student still gets
//         "Projects are coming soon" with nothing written — and the menu shows the
//         create button to the listed user only.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, fakeDb, restoreDb, writes } = require('./helpers/server.js');

const LISTED = 'cofounder-user';
let srv;
test.before(async () => {
  delete process.env.PROJECTS_ENABLED;
  process.env.PROJECTS_ALLOWED_USER_IDS = ` ${LISTED} , someone-else `;
  srv = await start();
});
test.after(async () => {
  delete process.env.PROJECTS_ALLOWED_USER_IDS;
  restoreDb();
  await srv.close();
});

const SUB = { isActive: true, inGracePeriod: false, status: 'active',
  currentPeriodStart: '2026-11-01T00:00:00Z', currentPeriodEnd: '2026-12-01T00:00:00Z' };

function db(sub) {
  return fakeDb({
    getProfile: async () => ({ creditBalance: 0, isBypass: false }),
    getSubscription: async () => sub,
    getPeriodSpendUsd: async () => 0,
    getInstructorRole: async () => false,
    createProject: async () => ({ projectId: 'project-2', createdAt: '2026-11-18T00:00:00Z' }),
  });
}
const post = (user) => fetch(`${srv.baseUrl}/api/projects`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': user },
  body: JSON.stringify({ name: 'Rock U' }),
});
const menu = async (user) => (await (await fetch(`${srv.baseUrl}/api/me/menu`, {
  headers: { 'X-Test-User-Id': user } })).json()).projectsEnabled;

test('the listed user can create a project and sees the button, even unpaid', async () => {
  db(null);
  const res = await post(LISTED);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).projectId, 'project-2');
  assert.equal(await menu(LISTED), true);
  restoreDb();
});

test('an unlisted student — even a subscribed one — is still locked out, nothing written', async () => {
  for (const sub of [null, SUB]) {
    const calls = db(sub);
    const res = await post('pilot-student');
    const json = await res.json();
    assert.equal(res.status, 403);
    assert.match(json.message, /coming soon/i);
    assert.deepEqual(writes(calls), []);
    assert.equal(await menu('pilot-student'), false);
    restoreDb();
  }
});
