// @covers L42
// Session 1 of a course copy asks the student what they are into, but the answer
// lived only in session 1's transcript, so session 2+ lost it (Taylor, 2026-11-12).
// The answer is now stored on the student's copy (projects.learner_interest) and handed
// to the project tutor in every later session's context.
//
// Counter-examples: drop the save call in /api/chat → the "nursing" test goes red;
// drop the skip normalisation → the "skip" test stores "skip"; drop the block in
// buildProjectA3Context → the session-2 test goes red; drop the learnerInterest check
// in shouldAskInterest → the "already set" test goes red.
//
// Run: node --test tests/verify/course-interest-kept.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const server = require('../../server.js');
const { app } = server;
const { INTEREST_QUESTION, shouldAskInterest } = require('../../lib/course-interest.js');

const ORIGINAL = { ...db };
function restoreDb() { Object.assign(db, ORIGINAL); }

const STUDENT = 'student-1';
const MASTER = { scope: 'Trees', decomposition: [{ unit_id: 'u1', label: 'Shape', open_question: 'What does work.label give back?' }], curriculum: [{ units: ['u1'], session_index: 1 }, { units: ['u1'], session_index: 2 }] };
const BLOCK_HEAD = "---LEARNER'S INTEREST (asked in session 1)---";

function installMocks(record, { isTemplate = false, courseId = 'course-1', closed = 0, learnerInterest = null } = {}) {
  db.isEnabled = () => true;
  const meta = { sessionId: 'interest-0002', userId: STUDENT, phase: 'loop', projectId: 'copy-1',
    isBypassSession: true, accessMode: 'course', bypassProjectCurriculum: false, gameplan: null, consent: false };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.getProject = async () => ({ id: 'copy-1', name: 'Trees', isTemplate, courseId, masterGameplan: MASTER, learnerInterest });
  db.getProjectMasterGameplan = async () => MASTER;
  db.getProjectNextEpisode = async () => null;
  db.getProjectSourceText = async () => '';
  db.getMostRecentScoreGaps = async () => [];
  db.countClosedSessions = async () => closed;
  db.listProjectMemories = async () => [];
  db.listActiveStyleNodes = async () => [];
  db.recordTokenUsage = async () => {};
  db.recordChatExchange = (row) => { record.rows.push(row); return true; };
  db.getProjectLearnerInterest = async () => learnerInterest;
  db.saveProjectLearnerInterest = async (args) => { record.saved.push(args); return true; };
  return meta;
}

let httpServer; let baseUrl;
test.before(() => new Promise((resolve) => { httpServer = app.listen(0, () => { baseUrl = `http://localhost:${httpServer.address().port}`; resolve(); }); }));
test.after(() => { restoreDb(); return new Promise((resolve) => httpServer.close(resolve)); });

async function answer(text) {
  const res = await fetch(`${baseUrl}/api/chat`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': STUDENT },
    body: JSON.stringify({ sessionId: 'interest-0002', projectId: 'copy-1', messages: [
      { role: 'user', content: 'Begin.' },
      { role: 'assistant', content: INTEREST_QUESTION },
      { role: 'user', content: text },
    ] }) });
  const body = await res.text();
  // The save is fire-and-forget; give it a tick to land.
  await new Promise((r) => setTimeout(r, 20));
  return { status: res.status, body };
}

test('given a course copy whose session 1 asked the interest question, when the learner answers "nursing", then the copy\'s learner_interest is "nursing"', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record);
  const { status, body } = await answer('  nursing ');
  assert.equal(status, 200, body.slice(0, 300));
  assert.equal(record.saved.length, 1, 'the answer must be saved on the copy');
  assert.equal(record.saved[0].interest, 'nursing');
  assert.equal(record.saved[0].projectId, 'copy-1');
  assert.equal(record.saved[0].userId, STUDENT);
});

test('given a very long answer, when it is saved, then it is capped at 200 characters', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record);
  await answer('x'.repeat(500));
  assert.equal(record.saved.length, 1);
  assert.equal(record.saved[0].interest.length, 200);
});

test('given the learner answers "skip", then learner_interest is \'\' and session 2\'s context has no interest block', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record);
  await answer('Skip');
  assert.equal(record.saved.length, 1);
  assert.equal(record.saved[0].interest, '');

  const meta = installMocks({ rows: [], saved: [] }, { closed: 1, learnerInterest: '' });
  const prompt = await server.buildProjectA3Context('BASE', meta, 'interest-0002');
  assert.ok(!prompt.includes(BLOCK_HEAD), 'a declined interest must not produce a block');
});

test('given a stored interest, when session 2\'s context is built, then it contains the LEARNER\'S INTEREST block with the interest', async (t) => {
  t.after(restoreDb);
  const meta = installMocks({ rows: [], saved: [] }, { closed: 1, learnerInterest: 'nursing' });
  const prompt = await server.buildProjectA3Context('BASE', meta, 'interest-0002');
  assert.ok(prompt.includes(`${BLOCK_HEAD}\nnursing\n---END LEARNER'S INTEREST---`), prompt.slice(-400));
});

test('given no interest was ever asked (null), when session 2\'s context is built, then there is no interest block', async (t) => {
  t.after(restoreDb);
  const meta = installMocks({ rows: [], saved: [] }, { closed: 1, learnerInterest: null });
  const prompt = await server.buildProjectA3Context('BASE', meta, 'interest-0002');
  assert.ok(!prompt.includes(BLOCK_HEAD));
});

test('given learner_interest already set, then shouldAskInterest is false', () => {
  const base = { projectTrack: true, messages: [{ role: 'user', content: 'Begin.' }], closedSessions: 0 };
  const project = { isTemplate: false, courseId: 'course-1' };
  assert.equal(shouldAskInterest({ ...base, project: { ...project, learnerInterest: null } }), true);
  assert.equal(shouldAskInterest({ ...base, project: { ...project, learnerInterest: 'nursing' } }), false);
  assert.equal(shouldAskInterest({ ...base, project: { ...project, learnerInterest: '' } }), false);
});

test('given learner_interest already set, when the learner answers again, then nothing is written (first answer wins)', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record, { learnerInterest: 'nursing' });
  await answer('cooking');
  assert.equal(record.saved.length, 0);
});

test('given a template project, when the learner answers, then nothing is written', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record, { isTemplate: true });
  await answer('nursing');
  assert.equal(record.saved.length, 0);
});

test('given a non-course project, when the learner answers, then nothing is written', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record, { courseId: null });
  await answer('nursing');
  assert.equal(record.saved.length, 0);
});

test('given the save fails, when the learner answers, then the chat turn still completes', async (t) => {
  t.after(restoreDb);
  const record = { rows: [], saved: [] }; installMocks(record);
  db.saveProjectLearnerInterest = async () => { throw new Error('boom'); };
  const { status, body } = await answer('nursing');
  assert.equal(status, 200);
  assert.ok(body.includes('MOCK_REPLY'), body.slice(0, 300));
});
