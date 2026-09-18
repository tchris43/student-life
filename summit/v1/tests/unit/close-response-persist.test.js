// @covers L8 (seeded from risk_register.md — claim not yet confirmed by a human)
// Contract test — the learner's TRANSFER-PROBLEM answer is persisted to `messages`.
//
// WHY THIS EXISTS (2026-08-03). The closing transfer problem is the one unaided
// attempt a whole session builds toward. Its answer used to be handed to A4, scored,
// and then DROPPED — `server.js` carried a TODO saying so, on the reasoning that the
// `scores` row was the canonical record. It isn't, for the two consumers that read
// `messages`: a later A3 turn, and the learner re-reading their own transcript.
//
// The live cost (session c2f6dadf, Taylor as learner): he answered at 20:03, asked
// "how did I do in the final problem?" at 20:04, and Summit told him
//   "You haven't answered it yet — your last message was the question, not your attempt."
// The agent was reading the transcript and the transcript genuinely lacked his answer.
// Silent (nothing errored) and expensive (Summit contradicted the learner about their
// own work, and the capstone answer was unrecoverable).
//
// Counter-examples — the edits that MUST turn these red:
//   * deleting the recordChatExchange in the awaiting_close success branch → test 1
//   * moving it before scoreSession, so a FAILED score still persists → test 3
//   * pasting the score JSON in as the assistant turn (pollutes replayed context,
//     which is why the assistant side is a short fixed line) → test 2
//   * writing a label the DB CHECK rejects → the drift test in this file
//
// Run: node --test tests/unit/close-response-persist.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../../db.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getSession: db.getSession,
  createScore: db.createScore,
  recordMemory: db.recordMemory,
  listProjectMemories: db.listProjectMemories,
  recordTokenUsage: db.recordTokenUsage,
  setSessionCloseState: db.setSessionCloseState,
  recordChatExchange: db.recordChatExchange,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

const SID = 'close-persist-test-0001';
const ANSWER = 'substring signals sliding window; nearest wrong pattern is brute force; O(n); ask about empty string';

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restoreDb(); __setMockAnthropicClient(null); return new Promise((r) => server.close(r)); });

function mockScorer({ ok = true } = {}) {
  __setMockAnthropicClient({
    messages: {
      create: async () => (ok
        ? {
          content: [{
            type: 'tool_use',
            name: 'record_score',
            input: { score: 72, starting_point: 60, reasoning: 'Reasoned it through.', gaps: 'Boundary cases shaky.' },
          }],
          usage: { input_tokens: 100, output_tokens: 50 },
          model: 'claude-opus-4-7',
        }
        : { content: [{ type: 'text', text: 'no tool call' }], usage: { input_tokens: 100, output_tokens: 50 }, model: 'claude-opus-4-7' }),
    },
  });
}

function installCloseMocks(record) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  const meta = {
    sessionId: SID, userId: 'u1', phase: 'awaiting_close_response',
    pendingClose: { application_problem: 'Apply the framework to a new problem.' },
    tasteVariant: null, consent: true, testerName: 'taylor',
  };
  db.getSessionMeta = async () => meta;
  db.getSession = async () => ({
    meta,
    messages: [
      { role: 'user', content: 'teach me' },
      { role: 'assistant', content: 'here is the transfer problem' },
    ],
  });
  db.createScore = async () => ({ id: 'score-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
  db.setSessionCloseState = async (args) => { record.closeStates.push(args); };
  db.recordChatExchange = (args) => { record.exchanges.push(args); return true; };
}

function postClose() {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: ANSWER }] }),
  });
}

test('close: the learner answer IS written to messages (not just scored)', async (t) => {
  t.after(restoreDb);
  const record = { closeStates: [], exchanges: [] };
  installCloseMocks(record);
  mockScorer({ ok: true });

  const res = await postClose();
  await res.text();

  assert.equal(res.status, 200);
  assert.ok(record.closeStates.some((c) => c.phase === 'closed'), 'sanity: the close happened');
  assert.equal(record.exchanges.length, 1, 'exactly one transcript write for the close turn');
  assert.equal(record.exchanges[0].userContent, ANSWER,
    'the capstone answer must reach the transcript — a later turn reads `messages`, not `scores`');
  assert.equal(record.exchanges[0].sessionId, SID);
});

test('close: the label is agent4 and the assistant side is a short line, NOT the score payload', async (t) => {
  t.after(restoreDb);
  const record = { closeStates: [], exchanges: [] };
  installCloseMocks(record);
  mockScorer({ ok: true });

  await (await postClose()).text();

  const written = record.exchanges[0];
  assert.equal(written.agent, 'agent4', 'label must match what migration 065 permits');
  assert.equal(typeof written.assistantContent, 'string');
  assert.ok(written.assistantContent.length < 200,
    'this row is replayed as conversation context — a score dump here would corrupt later turns');
  assert.ok(!/"score"|starting_point|\{/.test(written.assistantContent),
    'the score payload must NOT be pasted in as if the tutor had said it');
});

test('close: a FAILED score does not persist a scored-looking exchange (it rolls back to loop)', async (t) => {
  t.after(restoreDb);
  const record = { closeStates: [], exchanges: [] };
  installCloseMocks(record);
  mockScorer({ ok: false });

  await (await postClose()).text();

  assert.ok(record.closeStates.some((c) => c.phase === 'loop'), 'sanity: rolled back to loop');
  assert.equal(record.exchanges.length, 0,
    'the learner is still chatting in this session — a closed-looking exchange would be a lie');
});

// ── The drift guard ──────────────────────────────────────────────────
// A persist label the DB CHECK rejects is dropped SILENTLY (recordChatExchange is
// fire-and-forget → Postgres 23514 → swallowed to a [PERSIST-FAILURE] log while
// message_count keeps climbing). That exact drift has cost transcripts THREE times
// (migrations 033, 047, plus the #185 near-miss). The existing regression test for it
// (tests/live_messages_agent_constraint.js) hits the REAL Supabase and is excluded
// from the deploy gate — so nothing in the gate could catch the mismatch. This closes
// that hole by checking code against the migration FILES, which the gate can read.
test('drift: every PERSIST_AGENT_LABELS value is permitted by the latest messages_agent_check migration', () => {
  const dir = path.join(__dirname, '../../migrations');
  const defining = fs.readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => {
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      return sql.includes('messages_agent_check') && /ADD\s+CONSTRAINT/i.test(sql);
    })
    .sort();
  assert.ok(defining.length > 0, 'no migration defines messages_agent_check');

  // Latest wins — migrations are applied in filename order, so the last one to ADD
  // the constraint is the shape the live DB ends up with.
  const latest = defining[defining.length - 1];
  const sql = fs.readFileSync(path.join(dir, latest), 'utf8');
  // Take the CHECK body only, so a label mentioned in a comment can't count as
  // permitted. Handles both `IN ('a','b')` and `= ANY (ARRAY['a','b'])` spellings.
  const checkBody = sql.slice(sql.search(/CHECK\s*\(/i));
  const permitted = new Set((checkBody.match(/'([a-z0-9_]+)'/gi) || []).map((s) => s.slice(1, -1)));

  const missing = db.PERSIST_AGENT_LABELS.filter((l) => !permitted.has(l));
  assert.deepEqual(missing, [],
    `${latest} does not permit ${JSON.stringify(missing)} — those writes will be SILENTLY dropped. `
    + 'Widen the CHECK in a new migration in the SAME commit as the PERSIST_AGENT_LABELS change.');
});
