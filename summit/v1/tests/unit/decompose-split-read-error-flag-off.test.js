// #187 re-decompose cost-loop fix — FLAG-OFF INVARIANCE for the decomposed-source
// read. The hard requirement: flag-off must stay byte-identical INCLUDING the read-
// error path. Only the flag-on path stores prose separately, so flag-off must NOT
// consult getProjectDecomposedSource at approve/PUT at all — a transient read blip can
// therefore never turn into a 503 there.
//
// This file FORCES the flag off before requiring the app (the local .env sets it ON,
// and dotenv does not override an already-set process.env key), so the assertion holds
// regardless of the developer's .env.
//
// COUNTER-EXAMPLE: drop the DECOMPOSE_SPLIT_ENABLED gate on approve/PUT's read → the
// throwing read IS consulted flag-off → 503, breaking flag-off byte-identity.
//
// Run: node --test tests/unit/decompose-split-read-error-flag-off.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.DECOMPOSE_SPLIT_ENABLED = '0'; // force OFF before require (dotenv won't override)

const db = require('../../db.js');
const { app } = require('../../server.js');

function proselessMaster() {
  return {
    scope: 'Intro micro',
    standard_of_mastery: { target: 'conceptual', mastery_unit: 'mechanisms', done_looks_like: 'derives it', depth: 'p1' },
    decomposition: [
      { unit_id: 'p1', label: 'Supply', depends_on: [] },
      { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] },
    ],
    curriculum: [{ session_index: 1, units: ['p1', 'p2'], focus: 'market', rationale: 'foundation' }],
    completion: { model: 'fixed-arc', criteria: 'done when session_index > curriculum.length' },
  };
}

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProject: db.getProject,
  getSessionMeta: db.getSessionMeta,
  setProjectMasterGameplan: db.setProjectMasterGameplan,
  getProjectDecomposedSource: db.getProjectDecomposedSource,
};
function restoreDb() { Object.assign(db, ORIGINAL); }
function baseMocks(rec) {
  db.isEnabled = () => true;
  db.getProject = async (userId, projectId) => ({ id: projectId, name: 'P', scopeDescription: 's', masterGameplan: { scope: 'x' } });
  db.setProjectMasterGameplan = async ({ projectId, gameplan }) => { rec.promotes.push({ projectId, gameplan }); };
  // Wired to THROW — the whole point is proving flag-off never calls it.
  db.getProjectDecomposedSource = async () => { throw new Error('read replica lag'); };
}

let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); });
});
test.after(() => { restoreDb(); return new Promise((resolve) => server.close(resolve)); });

const VALID_SID = 'design-sess-0001';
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

test('approve[flag-off]: throwing stored-prose read is NOT consulted → 409, never 503', async () => {
  const rec = { promotes: [] };
  baseMocks(rec);
  // prose-less draft: flag-ON this triggers the read; flag-OFF it must be skipped.
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: proselessMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.notEqual(res.status, 503, 'flag-off must never 503 on the stored read (it is not consulted)');
  assert.equal(res.status, 409, 'a prose-less draft is a genuine promotion failure flag-off');
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0);
  restoreDb();
});

test('PUT /curriculum[flag-off]: throwing stored-prose read is NOT consulted → 409, never 503', async () => {
  const rec = { promotes: [] };
  baseMocks(rec);
  const blanked = proselessMaster();
  blanked.decomposed_source_material = '   '; // blanked: flag-ON triggers the read; flag-OFF skips it
  const res = await editCurriculum('owner', 'proj1', blanked);
  assert.notEqual(res.status, 503, 'flag-off must never 503 on the stored read (it is not consulted)');
  assert.equal(res.status, 409, 'blanked prose is a genuine promotion failure flag-off');
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0);
  restoreDb();
});
