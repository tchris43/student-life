// Tests for the Curriculum Designer (Master Builder Phase 1):
//   1. classifyDesignTurn — the pure per-turn decision (proposal_ready /
//      proposal_invalid / elicit).
//   2. POST /api/projects/:id/curriculum/approve — validate + promote (AC6/F1).
//   3. PUT  /api/projects/:id/curriculum — edit-after-start (AC11-13/F3).
//
// Run: node --test tests/unit/curriculum-designer.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');
const { classifyDesignTurn } = require('../../lib/curriculum-designer.js');

// A structurally + dependency-valid master_gameplan.
function validMaster() {
  return {
    scope: 'Intro micro',
    standard_of_mastery: { target: 'conceptual', mastery_unit: 'mechanisms', done_looks_like: 'derives it', depth: 'p1' },
    decomposition: [
      { unit_id: 'p1', label: 'Supply', depends_on: [] },
      { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] },
    ],
    curriculum: [
      { session_index: 1, units: ['p1', 'p2'], focus: 'market', rationale: 'foundation' },
    ],
    decomposed_source_material: 'supply up, demand down',
    completion: { model: 'fixed-arc', criteria: 'done when session_index > curriculum.length' },
  };
}
// An orphan (p3 never taught) → validateMaster hard error.
function invalidMaster() {
  const m = validMaster();
  m.decomposition.push({ unit_id: 'p3', label: 'Orphan', depends_on: [] });
  return m;
}

// =====================================================================
// 1. classifyDesignTurn (pure)
// =====================================================================
const vmOk = () => ({ valid: true });
const vmBad = () => ({ valid: false, errors: [{ code: 'orphan_unit', unit_id: 'p3' }] });

test('classifyDesignTurn: no tool call → elicit (validator not consulted)', () => {
  let called = false;
  const r = classifyDesignTurn({ toolDetected: false, toolInputParsed: null }, () => { called = true; return { valid: true }; });
  assert.equal(r.kind, 'elicit');
  assert.equal(called, false, 'validator must not run when no proposal was made');
});

test('classifyDesignTurn: valid proposal → proposal_ready with the draft', () => {
  const draft = validMaster();
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: draft }, vmOk);
  assert.equal(r.kind, 'proposal_ready');
  assert.equal(r.draft, draft);
});

test('classifyDesignTurn: invalid proposal → proposal_invalid with errors, no persist signal', () => {
  const draft = invalidMaster();
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: draft }, vmBad);
  assert.equal(r.kind, 'proposal_invalid');
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
});

test('classifyDesignTurn: tool detected but parse failed (null input) → elicit', () => {
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: null }, vmOk);
  assert.equal(r.kind, 'elicit');
});

// =====================================================================
// 2 + 3. Endpoints
// =====================================================================
const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProject: db.getProject,
  getSessionMeta: db.getSessionMeta,
  setProjectMasterGameplan: db.setProjectMasterGameplan,
  updateSessionPhase: db.updateSessionPhase,
  countClosedSessions: db.countClosedSessions,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

function baseMocks(rec) {
  db.isEnabled = () => true;
  db.getProject = async (userId, projectId) => ({ id: projectId, name: 'P', scopeDescription: 's', masterGameplan: null });
  db.setProjectMasterGameplan = async ({ projectId, gameplan }) => { rec.promotes.push({ projectId, gameplan }); };
  db.updateSessionPhase = async ({ sessionId, phase }) => { rec.phaseUpdates.push({ sessionId, phase }); };
  db.countClosedSessions = async () => rec.closedCount;
}

let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); });
});
test.after(() => { restoreDb(); return new Promise((resolve) => server.close(resolve)); });

const VALID_SID = 'design-sess-0001'; // passes isValidSessionId (8-64 [A-Za-z0-9_-])
function approve(userId, projectId, sessionId) {
  return fetch(`${baseUrl}/api/projects/${projectId}/curriculum/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ sessionId }),
  });
}
function editCurriculum(userId, projectId, gameplan) {
  return fetch(`${baseUrl}/api/projects/${projectId}/curriculum`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ gameplan }),
  });
}

// ---- approve (AC6/F1) ----
test('approve: valid draft → promotes master + closes design session + 200 started', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const draft = validMaster();
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: draft });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).started, true);
  assert.equal(rec.promotes.length, 1, 'master must be promoted');
  assert.deepEqual(rec.promotes[0].gameplan, draft);
  assert.ok(rec.phaseUpdates.some((u) => u.phase === 'closed'), 'design session must be closed');
  restoreDb();
});

test('approve: invalid draft (orphan) → 409 curriculum_invalid, NOT promoted (F1)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: invalidMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0, 'a broken curriculum must never be promoted');
  restoreDb();
});

test('approve: no draft stored yet → 409 no_draft', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: null });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'no_draft');
  restoreDb();
});

test('approve: session belongs to a different project → 404 (no leak)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'OTHER', phase: 'design', gameplan: validMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 404);
  assert.equal(rec.promotes.length, 0);
  restoreDb();
});

test('approve: not a design session → 409 not_a_design_session', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'loop', gameplan: validMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'not_a_design_session');
  restoreDb();
});

// ---- edit-after-start (AC11-13/F3) ----
test('edit: valid curriculum → 200 updated + recomputed complete-state (AC12/AC13)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 1 }; // 1 closed session
  baseMocks(rec);
  const res = await editCurriculum('owner', 'proj1', validMaster()); // 1-rung arc
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.updated, true);
  assert.equal(json.curriculumRungs, 1);
  assert.equal(json.projectComplete, true, '1 closed >= 1 rung → complete (AC13 shrink-to-complete)');
  assert.equal(rec.promotes.length, 1);
  restoreDb();
});

test('edit: invalid curriculum (orphan) → 409, prior master untouched (F3)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const res = await editCurriculum('owner', 'proj1', invalidMaster());
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0, 'invalid edit must not write the master');
  restoreDb();
});

test('edit: missing gameplan body → 400', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const res = await fetch(`${baseUrl}/api/projects/proj1/curriculum`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'owner' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
  restoreDb();
});
