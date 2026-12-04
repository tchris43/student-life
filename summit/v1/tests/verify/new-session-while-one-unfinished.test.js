// @covers L55
// A NEW PROJECT SESSION STARTS WHILE AN EARLIER ONE IS STILL UNFINISHED (Scott's ruling
// on #308 q2, 2026-08-24; Taylor "build it live" 2026-12-04).
// Only a CLOSED session advances the arc: the scorer, the memory writer and the next
// world script all run off the close. A student who walks away mid-session and starts
// fresh gets a second copy of the same session with no closed one behind it. The
// project page already sends them back to the newest unfinished session, but the server
// accepted a fresh start from any other door (dashboard link, old tab, ?new=1).
// Scott: the arc stalls until that session is closed.
//
// Counter-example (run it): delete the session_unfinished check in /api/chat -> (a) goes
// red (status 200: a second session is created).
//
// Run: node --test tests/verify/new-session-while-one-unfinished.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = { ...db };
function restore() { Object.assign(db, ORIGINAL); }

const STUDENT = 'student-stall';
const MASTER = {
  scope: 'Trees',
  decomposition: [{ unit_id: 'u1', label: 'Shape' }, { unit_id: 'u2', label: 'Recursion' }],
  curriculum: [{ units: ['u1'], session_index: 1 }, { units: ['u2'], session_index: 2 }],
};

function installMocks({ unfinished = null, master = MASTER, record = {} } = {}) {
  record.stubs = [];
  record.lookups = [];
  db.isEnabled = () => true;
  let meta = null;
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.getProfile = async () => ({ id: STUDENT, creditBalance: 0, isBypass: true, credit_balance: 0, is_bypass: true });
  db.getSubscription = async () => null;
  db.getProject = async () => ({ id: 'proj-1', name: 'Trees', isTemplate: false, courseId: null, masterGameplan: master });
  db.getProjectMasterGameplan = async () => master;
  db.getProjectProbeRouting = async () => null;
  db.getPublishedProbeMaterialByCourse = async () => null;
  db.getActiveProbeSessionForProject = async () => null;
  db.countClosedSessions = async () => 1;
  db.findUnfinishedProjectSession = async (args) => { record.lookups.push(args); return unfinished; };
  db.insertSessionStub = async (row) => {
    record.stubs.push(row);
    meta = {
      sessionId: row.sessionId, userId: STUDENT, phase: 'intake', projectId: row.projectId,
      isBypassSession: true, accessMode: 'credits', bypassProjectCurriculum: !!row.bypassProjectCurriculum, gameplan: null,
    };
  };
  db.getProjectNextEpisode = async () => ({ session_index: 2 });
  db.getProjectSourceText = async () => '';
  db.getMostRecentScoreGaps = async () => [];
  db.listProjectMemories = async () => [];
  db.listActiveStyleNodes = async () => [];
  db.recordTokenUsage = async () => {};
  db.recordChatExchange = () => true;
  db.updateSessionPhase = async () => {};
  return record;
}

let server; let baseUrl;
test.before(() => new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); }));
test.after(() => { restore(); return new Promise((resolve) => server.close(resolve)); });

async function start(body = {}) {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': STUDENT },
    body: JSON.stringify({ sessionId: 'new-0002', messages: [{ role: 'user', content: 'Begin.' }], projectId: 'proj-1', ...body }),
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* SSE */ }
  return { status: res.status, json, text };
}

test('(a) given session 1 was never finished, when the student starts a new session in that project, then they are sent back to session 1', async (t) => {
  t.after(restore);
  const record = installMocks({ unfinished: 'old-0001' });
  const r = await start();
  assert.equal(r.status, 409, `expected a refusal, got ${r.status}: ${r.text.slice(0, 160)}`);
  assert.equal(r.json && r.json.error, 'session_unfinished');
  assert.equal(r.json && r.json.sessionId, 'old-0001');
  assert.equal(record.stubs.length, 0, 'no second session may be created');
});

test('given nothing is unfinished, when the student starts a new session, then it starts', async (t) => {
  t.after(restore);
  const record = installMocks({ unfinished: null });
  const r = await start();
  assert.equal(r.status, 200, r.text.slice(0, 200));
  assert.equal(record.stubs.length, 1);
});

test('given an unfinished session, when the student asks an off-plan question (standalone in project), then it still starts', async (t) => {
  t.after(restore);
  const record = installMocks({ unfinished: 'old-0001' });
  const r = await start({ bypassCurriculum: true });
  assert.notEqual(r.status, 409, r.text.slice(0, 200));
  assert.equal(record.stubs.length, 1);
});
