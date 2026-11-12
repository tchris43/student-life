// @covers L40
// The project grader (A4) never saw the course plan (Taylor, CS 111 Linked Lists copy,
// 2026-11-11). A3 posed "the longest sublist … that fits in forty minutes" (prod 24213);
// A4 graded "longest" as MOST MINUTES (scores 9d4b136d: "the method is about maximizing
// total time fitted, not just count") — the plan's own unit says "fit as many acts as
// possible". On another session A4 suggested "doubly-linked structures" as next work
// (scores 4d2437e1) though the plan's scope is "Singly linked lists". Cause: A4's message
// carried the transcript, A3's problem and the learner's answer — no scope, no units.
//
// Counter-example (run): drop courseScopeBlock from A4's user message → tests 1-2 red.
//
// Run: node --test tests/verify/grader-ignores-course-plan.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const ORIGINAL = { ...db };
function restoreDb() { Object.assign(db, ORIGINAL); }

// The Linked Lists template's real scope + its take-or-leave unit (trimmed).
const PLAN = {
  scope: 'Singly linked lists — structure, walking, recursion, and sublist search — as built in CS111',
  decomposition: [
    { unit_id: 'u1', label: 'First and rest', open_question: 'What is a running order?' },
    { unit_id: 'u4', label: 'Take or leave', open_question: 'The festival\'s last slot has a fixed length in minutes, and the stage manager wants to fit as many acts as possible into it from the stack, keeping them in their original order.' },
  ],
};

const SID = 'grader-plan-test-0001';
let server; let baseUrl; let lastUserMessage = '';

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); });
});
test.after(() => { restoreDb(); __setMockAnthropicClient(null); return new Promise((r) => server.close(r)); });

function mockScorer() {
  __setMockAnthropicClient({ messages: { create: async (req) => {
    const msg = req.messages[0];
    lastUserMessage = typeof msg.content === 'string' ? msg.content : msg.content.map((b) => b.text || '').join('');
    return { content: [{ type: 'tool_use', name: 'record_score', input: { score: 62, starting_point: 10, reasoning: 'r', gaps: 'g' } }],
      usage: { input_tokens: 100, output_tokens: 50 }, model: 'claude-opus-4-7' };
  } } });
}

function installMocks({ projectId = 'proj-1', plan = PLAN, planThrows = false } = {}) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  const meta = { sessionId: SID, userId: 'u1', phase: 'awaiting_close_response',
    pendingClose: { application_problem: 'You want the longest sublist — in original order — that fits in forty minutes.' },
    projectId, consent: true };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({ meta, messages: [{ role: 'user', content: 'Begin.' }, { role: 'assistant', content: 'the problem' }] });
  db.createScore = async () => ({ id: 'score-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
  db.setSessionCloseState = async () => {};
  db.recordChatExchange = () => true;
  db.getMostRecentScore = async () => null;
  db.getMostRecentProbeScore = async () => null;
  db.getProjectMasterGameplan = async () => { if (planThrows) throw new Error('read failed'); return plan; };
}

async function closeAndScore() {
  const res = await fetch(`${baseUrl}/api/chat`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: 'my answer' }] }) });
  const body = await res.text();
  const line = body.split('\n').find((l) => l.startsWith('data: ') && l.includes('"type":"score"'));
  assert.ok(line, 'a score event should have been emitted');
  return JSON.parse(line.slice(6));
}

test('given a project session on a course plan, when it is graded, then the grader sees the plan\'s own wording of the task ("as many acts as possible")', async (t) => {
  t.after(restoreDb); installMocks(); mockScorer();
  await closeAndScore();
  assert.match(lastUserMessage, /fit as many acts as possible/);
});

test('given a project session on a course plan, when it is graded, then the grader sees the course scope it must keep next-session work inside', async (t) => {
  t.after(restoreDb); installMocks(); mockScorer();
  await closeAndScore();
  assert.match(lastUserMessage, /Singly linked lists — structure, walking, recursion, and sublist search/);
});

test('given a session with no plan, when it is graded, then no course block is added and the score still lands', async (t) => {
  t.after(restoreDb); installMocks({ projectId: null, plan: null }); mockScorer();
  const evt = await closeAndScore();
  assert.doesNotMatch(lastUserMessage, /COURSE PLAN/);
  assert.equal(evt.payload.score, 62);
});

test('given the plan read fails, when the session is graded, then the score still lands', async (t) => {
  t.after(restoreDb); installMocks({ planThrows: true }); mockScorer();
  const evt = await closeAndScore();
  assert.equal(evt.payload.score, 62);
});
