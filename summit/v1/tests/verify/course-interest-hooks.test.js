// @covers L42
// Item 3b (Claude's spec, status.md 2026-11-12 10:10; Taylor approved the design 10:03):
// the prompt-only interest lens failed on staging. The one nursing use that held every
// time was plan DATA. So each student's interest becomes one stored "why this matters to
// you" sentence per principle, generated once, injected into each session's context.
//
// Counter-examples: drop the per-principle filter in buildInterestBlock → test 4 goes
// red; drop the `.is('interest_hooks', null)` guard → test 6 goes red; return hooks
// out of order or skip the count check → tests 1 / 3 go red; call the generator for a
// declined interest → test 2 goes red.
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.INTEREST_HOOKS_ENABLED = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const server = require('../../server.js');
const { app } = server;
const courseInterest = require('../../lib/course-interest.js');
const { INTEREST_QUESTION, buildInterestHooks, buildInterestBlock } = courseInterest;

const ORIGINAL_DB = { ...db };
const ORIGINAL_CI = { ...courseInterest };
function restore() { Object.assign(db, ORIGINAL_DB); Object.assign(courseInterest, ORIGINAL_CI); db.__setMockClient(null); }

const MASTER = {
  scope: 'Linked Lists',
  decomposition: [
    { unit_id: 'u1', label: 'First and rest', open_question: 'Q1' },
    { unit_id: 'u2', label: 'Walker versus list', open_question: 'Q2' },
    { unit_id: 'u3', label: 'Answer from the rest', open_question: 'Q3' },
  ],
  curriculum: [{ session_index: 1, units: ['u1', 'u2'] }, { session_index: 2, units: ['u3'] }],
};
const toolReply = (input) => ({ content: [{ type: 'tool_use', name: 'emit_interest_hooks', input }] });

// ---- buildInterestHooks (pure apart from the injected model call) ----

test('1 — given an interest and a 3-principle plan, when buildInterestHooks runs, then it returns one non-empty hook per principle, in plan order', async () => {
  let seen = null;
  const call = async (system, messages, tool) => { seen = { system, messages, tool };
    return toolReply({ hooks: [
      { unit_id: 'u2', hook: 'A med pass walks the list without changing it.' },
      { unit_id: 'u1', hook: 'A care plan is one order, then the rest.' },
      { unit_id: 'u3', hook: 'Handoff report trusts the next nurse.' },
    ] }); };
  const hooks = await buildInterestHooks({ interest: 'nursing major', master: MASTER, callModelWithTool: call });
  assert.deepEqual(hooks.map((h) => h.unitId), ['u1', 'u2', 'u3']);
  assert.deepEqual(hooks.map((h) => h.principleIndex), [0, 1, 2]);
  assert.ok(hooks.every((h) => typeof h.hook === 'string' && h.hook.trim()));
  assert.match(JSON.stringify(seen.messages), /nursing major/);
});

test('3 — given the model call fails or returns junk, when buildInterestHooks runs, then it returns null and never throws', async () => {
  const fails = async () => { throw new Error('vendor down'); };
  assert.equal(await buildInterestHooks({ interest: 'nursing', master: MASTER, callModelWithTool: fails }), null);
  const missing = async () => toolReply({ hooks: [{ unit_id: 'u1', hook: 'x' }] });            // 1 of 3
  assert.equal(await buildInterestHooks({ interest: 'nursing', master: MASTER, callModelWithTool: missing }), null);
  const empty = async () => toolReply({ hooks: [{ unit_id: 'u1', hook: '' }, { unit_id: 'u2', hook: 'y' }, { unit_id: 'u3', hook: 'z' }] });
  assert.equal(await buildInterestHooks({ interest: 'nursing', master: MASTER, callModelWithTool: empty }), null);
  const noTool = async () => ({ content: [{ type: 'text', text: 'sure!' }] });
  assert.equal(await buildInterestHooks({ interest: 'nursing', master: MASTER, callModelWithTool: noTool }), null);
});

// ---- the tutor's block ----

const HOOKS = [
  { principleIndex: 0, unitId: 'u1', hook: 'HOOK-ONE' },
  { principleIndex: 1, unitId: 'u2', hook: 'HOOK-TWO' },
  { principleIndex: 2, unitId: 'u3', hook: 'HOOK-THREE' },
];

test('4 — given stored hooks, when the block is built for session 2, then it carries exactly session 2\'s principles\' hooks with the open-with-this instruction', () => {
  const block = buildInterestBlock('nursing major', { hooks: HOOKS, sessionUnits: ['u3'], master: MASTER });
  assert.match(block, /nursing major/);
  assert.match(block, /HOOK-THREE/);
  assert.doesNotMatch(block, /HOOK-ONE|HOOK-TWO/);
  assert.match(block, /word for word/i);
  assert.match(block, /Answer from the rest/);
});

test('5 — given the interest is saved but hooks are not stored yet, when the block is built, then it falls back to the interest-only block', () => {
  const plain = buildInterestBlock('nursing major');
  assert.equal(buildInterestBlock('nursing major', { hooks: null, sessionUnits: ['u3'], master: MASTER }), plain);
  assert.match(plain, /nursing major/);
  assert.doesNotMatch(plain, /word for word/i);
});

// ---- the chat turn ----

let httpServer; let baseUrl;
test.before(() => new Promise((resolve) => { httpServer = app.listen(0, () => { baseUrl = `http://localhost:${httpServer.address().port}`; resolve(); }); }));
test.after(() => { restore(); return new Promise((resolve) => httpServer.close(resolve)); });

function installChatMocks(record) {
  db.isEnabled = () => true;
  const meta = { sessionId: 'hooks-0001', userId: 'student-1', phase: 'loop', projectId: 'copy-1', isBypassSession: true,
    accessMode: 'course', bypassProjectCurriculum: false, gameplan: null, consent: false };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [] });
  db.getProject = async () => ({ id: 'copy-1', name: 'Linked Lists', isTemplate: false, courseId: 'course-1', masterGameplan: MASTER, learnerInterest: null });
  db.getProjectMasterGameplan = async () => MASTER;
  db.getProjectNextEpisode = async () => null;
  db.getProjectSourceText = async () => '';
  db.getMostRecentScoreGaps = async () => [];
  db.countClosedSessions = async () => 0;
  db.listProjectMemories = async () => [];
  db.listActiveStyleNodes = async () => [];
  db.recordTokenUsage = async () => {};
  db.recordChatExchange = () => true;
  db.getProjectLearnerInterest = async () => null;
  db.getProjectInterestHooks = async () => null;
  db.saveProjectLearnerInterest = async (a) => { record.savedInterest.push(a); return true; };
  db.saveProjectInterestHooks = async (a) => { record.savedHooks.push(a); return true; };
  courseInterest.buildInterestHooks = async (a) => { record.generated.push(a); return HOOKS; };
}
async function answer(text) {
  const res = await fetch(`${baseUrl}/api/chat`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'student-1' },
    body: JSON.stringify({ sessionId: 'hooks-0001', projectId: 'copy-1', messages: [
      { role: 'user', content: 'Begin.' }, { role: 'assistant', content: INTEREST_QUESTION }, { role: 'user', content: text } ] }) });
  await res.text();
  await new Promise((r) => setTimeout(r, 30));   // generation is fire-and-forget
}

test('2 — given the student declines ("skip"), when the answer is saved, then no hooks are generated and none stored', async (t) => {
  t.after(restore);
  const record = { savedInterest: [], savedHooks: [], generated: [] }; installChatMocks(record);
  await answer('skip');
  assert.equal(record.savedInterest.length, 1);
  assert.equal(record.savedInterest[0].interest, '');
  assert.equal(record.generated.length, 0, 'no model call for a declined interest');
  assert.equal(record.savedHooks.length, 0);
});

test('2b — given the student answers "nursing major", when the answer is saved, then hooks are generated once and stored on that copy', async (t) => {
  t.after(restore);
  const record = { savedInterest: [], savedHooks: [], generated: [] }; installChatMocks(record);
  await answer('nursing major');
  assert.equal(record.generated.length, 1);
  assert.equal(record.generated[0].interest, 'nursing major');
  assert.equal(record.savedHooks.length, 1);
  assert.deepEqual(record.savedHooks[0], { userId: 'student-1', projectId: 'copy-1', hooks: HOOKS });
});

test('3b — given generation returns null, when the answer is saved, then nothing is stored', async (t) => {
  t.after(restore);
  const record = { savedInterest: [], savedHooks: [], generated: [] }; installChatMocks(record);
  courseInterest.buildInterestHooks = async (a) => { record.generated.push(a); return null; };
  await answer('nursing major');
  assert.equal(record.generated.length, 1);
  assert.equal(record.savedHooks.length, 0);
});

// ---- the database guard ----

function chainClient(log, result = { data: [{ id: 'copy-1' }], error: null }) {
  const chain = new Proxy({}, { get(_, prop) {
    if (prop === 'then') return (res, rej) => Promise.resolve(result).then(res, rej);
    return (...args) => { log.push([prop, ...args]); return chain; };
  } });
  return { from: (t) => { log.push(['from', t]); return chain; } };
}

test('6 — given hooks already stored, when save runs again, then the write only matches a row whose hooks are still empty (first write wins), scoped to the owner', async (t) => {
  t.after(restore);
  const log = []; db.__setMockClient(chainClient(log));
  await db.saveProjectInterestHooks({ userId: 'student-1', projectId: 'copy-1', hooks: HOOKS });
  const calls = log.map((c) => c[0] + ':' + JSON.stringify(c.slice(1)));
  assert.ok(calls.includes('is:["interest_hooks",null]'), calls.join('\n'));
  assert.ok(calls.includes('eq:["user_id","student-1"]'), calls.join('\n'));
  assert.ok(calls.some((c) => c.startsWith('update:') && c.includes('interest_hooks')));
});

test('7 — given student A\'s copy has hooks, when student B gets a copy of the same template, then B\'s new copy carries no hooks', async (t) => {
  t.after(restore);
  const log = [];
  const template = { id: 'tpl-1', name: 'Linked Lists', is_template: true, course_id: 'course-1', master_gameplan: MASTER, interest_hooks: HOOKS };
  const chain = (result) => new Proxy({}, { get(_, prop) {
    if (prop === 'then') return (res, rej) => Promise.resolve(result).then(res, rej);
    if (prop === 'maybeSingle' || prop === 'single') return async () => result;
    return (...args) => { log.push([prop, ...args]); return chain(result); };
  } });
  // Query 1: "does B already have a copy?" → no. Query 2: the template (with A's hooks on it,
  // the worst case). Query 3+: the insert.
  const results = [{ data: null, error: null }, { data: template, error: null }];
  db.__setMockClient({ from: () => chain(results.length ? results.shift() : { data: { id: 'copy-b' }, error: null }) });
  try { await db.getOrCreateStudentCopy({ userId: 'student-b', templateProjectId: 'tpl-1' }); } catch (_) { /* the mock can't complete every step */ }
  const inserts = log.filter((c) => c[0] === 'insert');
  assert.ok(inserts.length >= 1, 'a copy insert was attempted');
  for (const ins of inserts) assert.ok(!('interest_hooks' in ins[1]) && !('learner_interest' in ins[1]), JSON.stringify(ins[1]));
});

test('8 — given the production server (branch "production", no variable), then hooks are OFF; staging (branch "main") ON; "0" forces off', () => {
  const save = { b: process.env.RENDER_GIT_BRANCH, f: process.env.INTEREST_HOOKS_ENABLED };
  try {
    delete process.env.INTEREST_HOOKS_ENABLED;
    process.env.RENDER_GIT_BRANCH = 'production'; assert.equal(courseInterest.hooksEnabled(), false);
    process.env.RENDER_GIT_BRANCH = 'main'; assert.equal(courseInterest.hooksEnabled(), true);
    process.env.INTEREST_HOOKS_ENABLED = '0'; assert.equal(courseInterest.hooksEnabled(), false);
    delete process.env.RENDER_GIT_BRANCH; delete process.env.INTEREST_HOOKS_ENABLED; assert.equal(courseInterest.hooksEnabled(), false);
  } finally {
    if (save.b === undefined) delete process.env.RENDER_GIT_BRANCH; else process.env.RENDER_GIT_BRANCH = save.b;
    if (save.f === undefined) delete process.env.INTEREST_HOOKS_ENABLED; else process.env.INTEREST_HOOKS_ENABLED = save.f;
  }
});
