// #187 re-decompose cost-loop fix — FLAG-ON endpoint behavior for the decomposed-
// source READ ERROR. Separate file because DECOMPOSE_SPLIT_ENABLED is read once at
// server.js module load, so the flag-on path can only be exercised by setting the env
// BEFORE requiring the app (each --test file is its own process → isolated).
//
// Contract (flag-on):
//   - stored-prose read ERROR  → 503 'decompose_read_unavailable' (retryable blip),
//                                NOT a misleading 409 'curriculum_invalid'.
//   - stored-prose GENUINELY ABSENT (null) → 409 'curriculum_invalid' (decompose never
//                                completed = F2) — the error-vs-absent distinction.
//
// Run: node --test tests/unit/decompose-split-read-error-flag-on.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
process.env.DECOMPOSE_SPLIT_ENABLED = '1'; // MUST be set before requiring server.js

const db = require('../../db.js');
const { app } = require('../../server.js');

// A structurally + dependency-valid master, WITHOUT decomposed_source_material — the
// flag-on draft shape (prose lives on the project, not in the draft). So approve/PUT
// must read the stored prose, which is where the read error is reached.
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

// COUNTER-EXAMPLE: revert getProjectDecomposedSource to swallow the error (return null)
// → this returns 409 (looks genuinely absent) instead of 503 → a transient blip tells
// the learner their finished design is invalid.
test('approve[flag-on]: stored-prose READ ERROR → 503 retryable (not a false curriculum_invalid)', async () => {
  const rec = { promotes: [] };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: proselessMaster() });
  db.getProjectDecomposedSource = async () => { throw new Error('read replica lag'); };
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'decompose_read_unavailable');
  assert.equal(rec.promotes.length, 0, 'nothing promoted on a read error');
  restoreDb();
});

// The error-vs-absent distinction: a genuine null (decompose never ran) is NOT a blip
// → 409, not 503.
test('approve[flag-on]: stored-prose GENUINELY ABSENT (null) → 409 curriculum_invalid (F2)', async () => {
  const rec = { promotes: [] };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: proselessMaster() });
  db.getProjectDecomposedSource = async () => null;
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409, 'genuine absence is a real promotion failure, not a retryable blip');
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0);
  restoreDb();
});

test('PUT /curriculum[flag-on]: blanked prose + stored-prose READ ERROR → 503 retryable', async () => {
  const rec = { promotes: [] };
  baseMocks(rec);
  const blanked = proselessMaster();
  blanked.decomposed_source_material = '   '; // blanked → triggers the stored read
  db.getProjectDecomposedSource = async () => { throw new Error('read replica lag'); };
  const res = await editCurriculum('owner', 'proj1', blanked);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'decompose_read_unavailable');
  assert.equal(rec.promotes.length, 0, 'nothing written on a read error');
  restoreDb();
});
