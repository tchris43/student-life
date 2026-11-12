// @covers L42
// A course copy skips the intake, so nothing asked the student what they are into and
// the tutor's world could never use it (Taylor, 2026-11-12). Session 1 of a course copy
// must open by asking — a fixed question the server sends itself, no model call.
//
// Test names: (a) is Taylor's; the two "does not ask" cases are its negatives.
// Counter-examples (run): remove the interest short-circuit from /api/chat → (a) red
// (the mock tutor reply comes back instead); drop the closedSessions check → the
// session-2 test goes red.
//
// Run: node --test tests/verify/course-session-skips-interest.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');
const { INTEREST_QUESTION } = require('../../lib/course-interest.js');

const ORIGINAL = { ...db };
function restoreDb() { Object.assign(db, ORIGINAL); }

const STUDENT = 'student-1';
const MASTER = { scope: 'Trees', decomposition: [{ unit_id: 'u1', label: 'Shape', open_question: 'What does work.label give back?' }], curriculum: [{ units: ['u1'], session_index: 1 }] };

function installMocks(record, { isTemplate = false, courseId = 'course-1', closed = 0 } = {}) {
  db.isEnabled = () => true;
  const meta = { sessionId: 'interest-0001', userId: STUDENT, phase: 'loop', projectId: 'copy-1',
    isBypassSession: true, accessMode: 'course', bypassProjectCurriculum: false, gameplan: null, consent: false };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.getProject = async () => ({ id: 'copy-1', name: 'Trees', isTemplate, courseId, masterGameplan: MASTER });
  db.getProjectMasterGameplan = async () => MASTER;
  db.getProjectNextEpisode = async () => null;
  db.getProjectSourceText = async () => '';
  db.getMostRecentScoreGaps = async () => [];
  db.countClosedSessions = async () => closed;
  db.listProjectMemories = async () => [];
  db.listActiveStyleNodes = async () => [];
  db.recordTokenUsage = async () => {};
  db.recordChatExchange = (row) => { record.rows.push(row); return true; };
}

let server; let baseUrl;
test.before(() => new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); }));
test.after(() => { restoreDb(); return new Promise((resolve) => server.close(resolve)); });

async function kickoff() {
  const res = await fetch(`${baseUrl}/api/chat`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': STUDENT },
    body: JSON.stringify({ sessionId: 'interest-0001', messages: [{ role: 'user', content: 'Begin.' }], projectId: 'copy-1' }) });
  const body = await res.text();
  const done = body.split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6))).find((e) => e.type === 'done');
  return { status: res.status, body, reply: done && done.fullResponse };
}

test('(a) the first turn of session 1 asks about interests', async (t) => {
  t.after(restoreDb);
  const record = { rows: [] }; installMocks(record);
  const { status, reply, body } = await kickoff();
  assert.equal(status, 200, body.slice(0, 300));
  assert.equal(reply, INTEREST_QUESTION);
  assert.equal(record.rows.length, 1, 'the question must be saved as the tutor\'s first message');
  assert.equal(record.rows[0].assistantContent, INTEREST_QUESTION);
});

test('given session 2 of a course copy, when it opens, then the tutor opens normally (no interest question)', async (t) => {
  t.after(restoreDb);
  installMocks({ rows: [] }, { closed: 1 });
  const { reply } = await kickoff();
  assert.notEqual(reply, INTEREST_QUESTION);
});

test('given a professor\'s template (not a student copy), when session 1 opens, then the tutor opens normally', async (t) => {
  t.after(restoreDb);
  installMocks({ rows: [] }, { isTemplate: true });
  const { reply } = await kickoff();
  assert.notEqual(reply, INTEREST_QUESTION);
});
