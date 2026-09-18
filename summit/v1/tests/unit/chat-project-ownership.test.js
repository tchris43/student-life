// @covers A2 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for the /api/chat session-start project-ownership check (node-2 fix).
//
// SECURITY BOUNDARY (IDOR / FERPA): a session's projectId scopes the A1/A2
// context builders, which fetch project source-file text + master gameplan +
// score gaps by projectId on the service-role client (no RLS). Before this fix,
// the session-start gate stored a body-supplied projectId WITHOUT an ownership
// check, so a user could start a session with a VICTIM's projectId and leak the
// victim's uploaded docs / gameplan / gaps. The sessions.project_id FK validates
// existence, not ownership. Fix: db.getProject(req.user_id, projectId) is
// owner-scoped (null on not-found OR not-owned) → 404 (no existence leak),
// mirroring requireProjectOwnership.
//
// Counter-example (negative control fails): removing the `if (projectIdFromBody)
// { getProject ... 404 }` guard — an attacker's projectId then reaches
// insertSessionStub + the context builders → 200 + victim data leak.
// Origin: Taylor 2026-06-12 cold-read (node 2); fixed 2026-06-15.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
// Pin the Curriculum Designer OFF for this suite. It is LIVE-ON in prod
// (CURRICULUM_DESIGNER_ENABLED=1 since 2026-07-14), and with it on a first turn
// on a null-master project routes to the DESIGN session BEFORE the ownership /
// probe gates these tests exercise. The gate is read at server.js module-load,
// so this must be set before require() (dotenv does not override an already-set
// var). These tests isolate the ownership + probe gates; the designer has its
// own coverage.
process.env.CURRICULUM_DESIGNER_ENABLED = '0';

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getProfile: db.getProfile,
  getProject: db.getProject,
  getProbeMaterialStatusById: db.getProbeMaterialStatusById,
  insertSessionStub: db.insertSessionStub,
  getProjectMasterGameplan: db.getProjectMasterGameplan,
  getProjectSourceText: db.getProjectSourceText,
  getMostRecentScoreGaps: db.getMostRecentScoreGaps,
  countClosedSessions: db.countClosedSessions,
  listProjectMemories: db.listProjectMemories,
  recordChatExchange: db.recordChatExchange,
  recordTokenUsage: db.recordTokenUsage,
};
function restoreDb() {
  Object.assign(db, ORIGINAL);
}

function newRecord() {
  return { getProjectCalls: [], insertCalls: [], sourceTextCalls: [] };
}

// First-turn gate mocks. getSessionMeta is stateful (null until stub inserted).
// Bypass profile so the paywall gate passes and we reach the ownership check.
function installMocks(record, { ownsProject, probe = null }) {
  db.isEnabled = () => true;
  let insertedMeta = null;
  db.getSessionMeta = async () => insertedMeta;
  db.getProfile = async (userId) => ({
    userId, creditBalance: 5, totalPaidSessions: 0, isBypass: true,
  });
  db.getProject = async (userId, projectId) => {
    record.getProjectCalls.push({ userId, projectId });
    if (!ownsProject) return null;
    // probe = { optIn, materialId, status } when the project opted into a probe.
    return {
      id: projectId, name: 'P', scopeDescription: 's', masterGameplan: null,
      probeOptIn: !!(probe && probe.optIn),
      probeMaterialId: probe ? probe.materialId : null,
    };
  };
  db.getProbeMaterialStatusById = async () => (probe ? { status: probe.status, reportMode: 'none' } : null);
  db.insertSessionStub = async (args) => {
    record.insertCalls.push(args);
    insertedMeta = {
      sessionId: args.sessionId, userId: args.userId,
      isBypassSession: args.isBypassSession, projectId: args.projectId ?? null,
      bypassProjectCurriculum: false, phase: 'intake', gameplan: null, consent: false,
    };
  };
  db.getProjectMasterGameplan = async () => null;
  db.getProjectSourceText = async (pid) => { record.sourceTextCalls.push(pid); return ''; };
  db.getMostRecentScoreGaps = async () => [];
  db.countClosedSessions = async () => 0;
  db.listProjectMemories = async () => [];
  db.recordChatExchange = () => true;
  db.recordTokenUsage = async () => {};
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
  return new Promise((resolve) => server.close(resolve));
});

function postFirstTurn({ userId, body = {} }) {
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({
      sessionId: 'cpo-' + Math.random().toString(36).slice(2, 10),
      messages: [{ role: 'user', content: 'hi' }],
      consent: false,
      ...body,
    }),
  });
}

// NEGATIVE CONTROL — the security assertion.
// Attacker supplies a victim's projectId they don't own → 404 BEFORE any
// project read or stub insert (no data leak, no existence leak).
test('first turn with an unowned projectId is rejected 404 before any project read', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: false });
  const res = await postFirstTurn({ userId: 'attacker', body: { projectId: 'victim-project' } });
  assert.equal(res.status, 404, 'unowned projectId was not rejected (no ownership gate)');
  const json = await res.json();
  assert.equal(json.error, 'project_not_found');
  // The leak-prevention assertions: no session created, no project data fetched.
  assert.equal(record.insertCalls.length, 0, 'insertSessionStub ran for an unowned project');
  assert.equal(record.sourceTextCalls.length, 0, 'getProjectSourceText leaked victim data');
  restoreDb();
});

// POSITIVE CONTROL — the owner can still start a project session.
test('first turn with an owned projectId is allowed (not 404)', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: true });
  const res = await postFirstTurn({ userId: 'owner', body: { projectId: 'owned-project' } });
  assert.notEqual(res.status, 404, 'owner was blocked from their own project');
  assert.equal(record.insertCalls.length, 1, 'owner session was not created');
  res.body?.cancel?.();
  restoreDb();
});

// STANDALONE — no projectId → ownership check is skipped entirely.
test('first turn with no projectId skips the ownership check', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: false });
  const res = await postFirstTurn({ userId: 'solo', body: {} });
  assert.notEqual(res.status, 404, 'standalone session was wrongly blocked');
  assert.equal(record.getProjectCalls.length, 0, 'getProject called for a standalone session');
  res.body?.cancel?.();
  restoreDb();
});

// ── whole-project probe gate (migration 040, plan §2.4) ────────────────
// A project whose probe is still being prepared blocks session start with 409.
test('first turn is gated 409 probe_preparing while the probe is decomposing (no session created)', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: true, probe: { optIn: true, materialId: 'm1', status: 'decomposing' } });
  const res = await postFirstTurn({ userId: 'owner', body: { projectId: 'p1' } });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'probe_preparing');
  assert.equal(record.insertCalls.length, 0, 'session must NOT start while the probe is preparing');
  restoreDb();
});

test('first turn is gated 409 while the probe is ready (awaiting prof publish)', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: true, probe: { optIn: true, materialId: 'm1', status: 'ready' } });
  const res = await postFirstTurn({ userId: 'owner', body: { projectId: 'p1' } });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'probe_preparing');
  restoreDb();
});

test('first turn is NOT gated once the probe is published (session starts)', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: true, probe: { optIn: true, materialId: 'm1', status: 'published' } });
  const res = await postFirstTurn({ userId: 'owner', body: { projectId: 'p1' } });
  assert.notEqual(res.status, 409, 'a published probe must not gate');
  assert.equal(record.insertCalls.length, 1, 'session should start normally');
  res.body?.cancel?.();
  restoreDb();
});

test('first turn is NOT gated when the probe decompose failed (project stays usable)', async () => {
  const record = newRecord();
  installMocks(record, { ownsProject: true, probe: { optIn: true, materialId: 'm1', status: 'failed' } });
  const res = await postFirstTurn({ userId: 'owner', body: { projectId: 'p1' } });
  assert.notEqual(res.status, 409, 'a failed probe must NOT gate the project');
  assert.equal(record.insertCalls.length, 1, 'session should start (falls through to normal flow)');
  res.body?.cancel?.();
  restoreDb();
});
