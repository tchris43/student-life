// Characterization tests for the projects API surface (migrations 012/013,
// shipped 2026-05-27/28). Two groups:
//
//   A1-A5  — requireProjectOwnership middleware: the per-request ownership
//            gate that lets handlers trust req.project. The load-bearing
//            behavior is 404-not-403 on a foreign/missing project (no
//            existence leak), plus the auth / db-availability / error branches.
//
//   A10-A12 — the Agent-4 memory-write gate inside scoreSession (reached via
//             POST /api/session/score). Pins WHEN a memory row is written:
//             project-scoped only on a non-empty memory_summary; global only
//             on the user's first-ever close with a useful landscape; and
//             NEITHER when the score failed to persist.
//
// Strategy mirrors paywall-gate.test.js: spawn the real Express app in-process,
// SUMMIT_TEST_AUTH=1 + X-Test-User-Id to skip JWT, mock db.* by reassigning
// exports (db is a CommonJS singleton). A10-A12 additionally inject a fake
// Anthropic client via the test-only __setMockAnthropicClient seam, since
// /api/session/score calls anthropicClient.messages.create directly with no
// TEST_MOCK_ANTHROPIC short-circuit of its own.
//
// CHARACTERIZATION tests — code already shipped; each documents its counter-example.
// Origin: Taylor 2026-05-28 — retroactive coverage for the projects sprint.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

// Snapshot the db methods these tests stub so each test restores cleanly.
const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProject: db.getProject,
  getSession: db.getSession,
  createScore: db.createScore,
  recordMemory: db.recordMemory,
  listProjectMemories: db.listProjectMemories,
  recordTokenUsage: db.recordTokenUsage,
  listEncodedNodeKeys: db.listEncodedNodeKeys,
};
function restoreDb() {
  Object.assign(db, ORIGINAL);
}

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  __setMockAnthropicClient(null);
  return new Promise((resolve) => server.close(resolve));
});

// =================================================================
// A1-A5 — requireProjectOwnership (via GET /api/projects/:id)
// =================================================================

async function getProjectReq({ headers = {}, id = 'p1' } = {}) {
  return fetch(`${baseUrl}/api/projects/${id}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// A1: no JWT → 401 sign_in_required, before any db lookup.
// CE: removing the !req.user_id check → unauthed users reach the handler.
test('A1: requireProjectOwnership — no JWT → 401 sign_in_required, db not hit', async (t) => {
  let getProjectCalls = 0;
  db.isEnabled = () => true;
  db.getProject = async () => { getProjectCalls += 1; return null; };
  t.after(restoreDb);

  const res = await getProjectReq(); // no X-Test-User-Id
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'sign_in_required');
  assert.equal(getProjectCalls, 0, 'must not query the db when unauthenticated');
});

// A2: db disabled → 503 db_unavailable.
// CE: skipping the isEnabled check → getProject called on a null client → 500/crash.
test('A2: requireProjectOwnership — db.isEnabled()=false → 503 db_unavailable', async (t) => {
  db.isEnabled = () => false;
  db.getProject = async () => { throw new Error('should not be called'); };
  t.after(restoreDb);

  const res = await getProjectReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'db_unavailable');
});

// A3: getProject returns null (not owned OR doesn't exist) → 404 project_not_found.
// HIGH-IMPACT. CE: returning 403 (or a "not yours" message) leaks the
// existence of foreign projects, enabling enumeration. Must be 404, identical
// to the missing-project response.
test('A3: requireProjectOwnership — getProject null → 404 (NOT 403), no leak', async (t) => {
  db.isEnabled = () => true;
  db.getProject = async () => null;
  t.after(restoreDb);

  const res = await getProjectReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 404, 'foreign/missing project must be 404');
  assert.notEqual(res.status, 403, 'must NOT be 403 — that leaks existence');
  assert.equal((await res.json()).error, 'project_not_found');
});

// A4: getProject throws → 500 project_lookup_failed.
// CE: an unhandled rejection in the middleware → request hangs / generic 500.
test('A4: requireProjectOwnership — getProject throws → 500 project_lookup_failed', async (t) => {
  db.isEnabled = () => true;
  db.getProject = async () => { throw new Error('pg connection reset'); };
  const origErr = console.error;
  console.error = () => {};
  t.after(() => { restoreDb(); console.error = origErr; });

  const res = await getProjectReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'project_lookup_failed');
});

// A5: getProject returns a project → handler runs with req.project populated.
// CE: middleware not calling next() on success → handler never runs / hangs.
test('A5: requireProjectOwnership — owned project → 200 with req.project', async (t) => {
  const project = { id: 'p1', name: 'Calculus', sourceFiles: [], sessions: [] };
  db.isEnabled = () => true;
  db.getProject = async (userId, projectId) => {
    assert.equal(userId, 'u1');
    assert.equal(projectId, 'p1');
    return project;
  };
  t.after(restoreDb);

  const res = await getProjectReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).project, project);
});

// =================================================================
// F1-F3 — GET /api/projects/:id/fluency-status (course-map term ticks)
// =================================================================
// The course map's "which terms has the learner built" read. Behind the same
// requireProjectOwnership gate (A1-A5 pin the middleware generically); these
// pin the ENDPOINT wiring: it returns the db's encodedNodeKeys, scopes the read
// to the project id, and — load-bearing — a non-owner never reaches the Fluency
// read (privacy boundary: one learner's encoded terms must not leak to another).

async function getFluencyStatusReq({ headers = {}, id = 'p1' } = {}) {
  return fetch(`${baseUrl}/api/projects/${id}/fluency-status`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// F1: owned project → 200 { encodedNodeKeys }, read scoped to the project id.
// CE: passing the wrong scope (e.g. a session id) → wrong/empty tick set.
test('F1: fluency-status — owned project → 200 encodedNodeKeys, scoped to project id', async (t) => {
  let calledScope = null;
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p1', name: 'Recursion', sourceFiles: [], sessions: [] });
  db.listEncodedNodeKeys = async ({ scopeId }) => { calledScope = scopeId; return ['leaf-a', 'leaf-b']; };
  t.after(restoreDb);

  const res = await getFluencyStatusReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).encodedNodeKeys, ['leaf-a', 'leaf-b']);
  assert.equal(calledScope, 'p1', 'scope_id for a project = the project id');
});

// F2: non-owner (getProject null) → 404, and the Fluency read is NEVER reached.
// HIGH-IMPACT privacy boundary. CE: wiring the handler without the ownership
// middleware (or reading fluency data before the null-check) → a stranger's
// encoded-term set leaks, and 404-not-403 no longer holds.
test('F2: fluency-status — non-owner → 404, fluency read not reached (no leak)', async (t) => {
  let reads = 0;
  db.isEnabled = () => true;
  db.getProject = async () => null; // not owned OR missing
  db.listEncodedNodeKeys = async () => { reads += 1; return ['secret-leaf']; };
  t.after(restoreDb);

  const res = await getFluencyStatusReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 404, 'foreign/missing project → 404');
  assert.notEqual(res.status, 403, 'must NOT be 403 — that leaks existence');
  assert.equal((await res.json()).error, 'project_not_found');
  assert.equal(reads, 0, 'a non-owner must never trigger the fluency read');
});

// F3: db read throws → 500 fluency_status_failed (handler guards the throw).
// CE: an unhandled rejection → request hangs / generic 500 with no shape.
test('F3: fluency-status — db read throws → 500 fluency_status_failed', async (t) => {
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p1', name: 'x', sourceFiles: [], sessions: [] });
  db.listEncodedNodeKeys = async () => { throw new Error('pg down'); };
  const origErr = console.error;
  console.error = () => {};
  t.after(() => { restoreDb(); console.error = origErr; });

  const res = await getFluencyStatusReq({ headers: { 'X-Test-User-Id': 'u1' } });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'fluency_status_failed');
});

// =================================================================
// A10-A12 — Agent-4 memory-write gate (via POST /api/session/score)
// =================================================================

// A valid record_score tool input (passes SCORING_TOOL_SCHEMA Ajv). memory_summary
// is optional; tests add/omit it.
function validScore(extra = {}) {
  return {
    score: 72,
    starting_point: 60,
    reasoning: 'Learner reasoned through the causal chain with two nudges.',
    gaps: 'Edge cases around the boundary condition still shaky.',
    ...extra,
  };
}

// Installs a fake Anthropic client returning one forced record_score tool_use.
function mockAgent4Returning(scoreInput) {
  __setMockAnthropicClient({
    messages: {
      create: async () => ({
        content: [{ type: 'tool_use', name: 'record_score', input: scoreInput }],
        usage: { input_tokens: 100, output_tokens: 50 },
        model: 'claude-opus-4-7',
      }),
    },
  });
}

// Default db wiring for a successful score. Each test overrides what it cares
// about. `record` collects recordMemory calls — the assertion target.
function installScoreMocks(record, { sessionMeta, globalsExisting = [] }) {
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  db.getSession = async () => ({
    meta: sessionMeta,
    messages: [
      { role: 'user', content: 'I want to understand recursion.' },
      { role: 'assistant', content: 'Let us build the base case first.' },
    ],
  });
  db.createScore = async () => ({ id: 'score-row-1' });
  db.listProjectMemories = async () => globalsExisting;
  db.recordMemory = async (args) => {
    record.recordMemoryCalls.push(args);
    return { memoryId: 'm-' + record.recordMemoryCalls.length, createdAt: 't' };
  };
}

async function postScore({ userId = 'u1', sessionId = 'score-test-abc123' } = {}) {
  return fetch(`${baseUrl}/api/session/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ sessionId }),
  });
}

// ---- A10: project-scoped memory ----

// A10a: memory_summary present + non-empty + projectId set → recordMemory
// called once with the project scope.
// CE: writing when memory_summary is absent/blank → empty memory rows.
test('A10a: non-empty memory_summary on a project session → project memory written', async (t) => {
  const record = { recordMemoryCalls: [] };
  installScoreMocks(record, {
    sessionMeta: {
      sessionId: 'score-test-abc123',
      userId: 'u1',
      projectId: 'proj-9',
      gameplan: null, // null → global path skipped, isolates the project write
      consent: true,
    },
  });
  mockAgent4Returning(validScore({ memory_summary: 'Taylor reaches for chess analogies; strong on base cases.' }));
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200);

  assert.equal(record.recordMemoryCalls.length, 1, 'exactly one memory write');
  const call = record.recordMemoryCalls[0];
  assert.equal(call.projectId, 'proj-9', 'project-scoped (projectId set)');
  assert.equal(call.userId, 'u1');
  assert.equal(call.memoryText, 'Taylor reaches for chess analogies; strong on base cases.');
  assert.equal(call.consent, true);
});

// A10b: memory_summary omitted → NO project memory write (and gameplan=null so
// no global write either → recordMemory not called at all).
// CE: writing on absent/blank summary → junk empty rows.
test('A10b: omitted memory_summary → no project memory write', async (t) => {
  const record = { recordMemoryCalls: [] };
  installScoreMocks(record, {
    sessionMeta: { sessionId: 'score-test-abc123', userId: 'u1', projectId: 'proj-9', gameplan: null, consent: true },
  });
  mockAgent4Returning(validScore()); // no memory_summary
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200);
  assert.equal(record.recordMemoryCalls.length, 0, 'no memory write when memory_summary absent');
});

// ---- A11: global background memory (first-ever close) ----

// A11a: first-ever close (no existing globals) + useful landscape → global
// memory written with project_id=null and the landscape payload.
// CE: never writing globals → returning users repeat full intake forever.
test('A11a: first-ever close + useful landscape → global memory written', async (t) => {
  const record = { recordMemoryCalls: [] };
  installScoreMocks(record, {
    sessionMeta: {
      sessionId: 'score-test-abc123',
      userId: 'u1',
      projectId: null, // standalone → project path skipped, isolates global write
      gameplan: {
        background_landscape: { items: ['CS undergrad', 'built a Node app'] },
        analogical_domain: 'video games',
      },
      consent: true,
    },
    globalsExisting: [], // first-ever
  });
  mockAgent4Returning(validScore()); // no memory_summary → project path also skipped
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200);

  assert.equal(record.recordMemoryCalls.length, 1, 'exactly one (global) memory write');
  const call = record.recordMemoryCalls[0];
  assert.equal(call.projectId, null, 'global memory → project_id NULL');
  assert.match(call.memoryText, /background_landscape/, 'payload carries the landscape');
  assert.match(call.memoryText, /video games/, 'payload carries the analogical domain');
});

// A11b: NOT first-ever (a global already exists) → no global write.
// CE: writing every session → duplicate/contradictory globals accumulate.
test('A11b: existing global memory → no second global write', async (t) => {
  const record = { recordMemoryCalls: [] };
  installScoreMocks(record, {
    sessionMeta: {
      sessionId: 'score-test-abc123',
      userId: 'u1',
      projectId: null,
      gameplan: { background_landscape: { items: ['x'] }, analogical_domain: 'y' },
      consent: true,
    },
    globalsExisting: [{ id: 'existing-global', memoryText: '{...}' }], // already has one
  });
  mockAgent4Returning(validScore());
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200);
  assert.equal(record.recordMemoryCalls.length, 0, 'no global write when one already exists');
});

// A11c: first-ever but landscape has no usable content → no global write.
// CE: writing on an empty landscape → junk global that A1 then trusts.
test('A11c: first-ever but empty landscape → no global write', async (t) => {
  const record = { recordMemoryCalls: [] };
  installScoreMocks(record, {
    sessionMeta: {
      sessionId: 'score-test-abc123',
      userId: 'u1',
      projectId: null,
      gameplan: { background_landscape: { items: [] }, analogical_domain: null }, // empty
      consent: true,
    },
    globalsExisting: [],
  });
  mockAgent4Returning(validScore());
  t.after(restoreDb);

  const res = await postScore();
  assert.equal(res.status, 200);
  assert.equal(record.recordMemoryCalls.length, 0, 'no global write when landscape is empty');
});

// ---- A12: both writes gated on persisted ----

// A12: createScore throws (persistence failed) → persisted=false → NEITHER
// memory write fires, even though both gates would otherwise pass. Endpoint
// still returns 200 with persisted:false (the score is the learner's).
// CE: writing memory when the score didn't persist → orphaned memory rows
// pointing at a score that doesn't exist.
test('A12: score-persist failure → no memory writes, still 200 persisted:false', async (t) => {
  const record = { recordMemoryCalls: [] };
  installScoreMocks(record, {
    sessionMeta: {
      sessionId: 'score-test-abc123',
      userId: 'u1',
      projectId: 'proj-9',
      gameplan: { background_landscape: { items: ['x'] }, analogical_domain: 'y' },
      consent: true,
    },
    globalsExisting: [],
  });
  db.createScore = async () => { throw new Error('insert failed: pg down'); };
  mockAgent4Returning(validScore({ memory_summary: 'would-be-written if persisted' }));
  const origErr = console.error;
  console.error = () => {};
  t.after(() => { restoreDb(); console.error = origErr; });

  const res = await postScore();
  assert.equal(res.status, 200, 'score still returned to the learner');
  const body = await res.json();
  assert.equal(body.persisted, false, 'persisted:false when createScore threw');
  assert.equal(record.recordMemoryCalls.length, 0,
    'NEITHER project nor global memory written when score did not persist');
});
