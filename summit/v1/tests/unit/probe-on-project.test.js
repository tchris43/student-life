// Probe-on-project (migration 040, plan §2.1) — classifier unit + the
// POST /api/projects/:id/probe endpoint contract.
//
// Harness mirrors probe-v2-routes.test.js: real app via app.listen(0),
// SUMMIT_TEST_AUTH + X-Test-User-Id for auth, db.* mocked directly. The
// fire-and-forget decompose is made deterministic by mocking
// probeV2.runDecomposer (not the live model) so the autoPublish branch is
// assertable.
//
// Run: node --test tests/unit/probe-on-project.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const probeV2 = require('../../lib/probe-v2.js');
const { classifyProjectProbe, isProbeStatusGating } = require('../../lib/probe-on-project.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProject: db.getProject,
  getProjectSourceText: db.getProjectSourceText,
  createProbeMaterial: db.createProbeMaterial,
  setProjectProbe: db.setProjectProbe,
  setProbePayload: db.setProbePayload,
  publishProbeMaterial: db.publishProbeMaterial,
  markProbeMaterialFailed: db.markProbeMaterialFailed,
  getProbeMaterialConfig: db.getProbeMaterialConfig,
  getProjectIsTemplate: db.getProjectIsTemplate,
  getProbeMaterialStatusById: db.getProbeMaterialStatusById,
  runDecomposer: probeV2.runDecomposer,
};
function restore() {
  Object.assign(db, {
    isEnabled: ORIGINAL.isEnabled,
    getProject: ORIGINAL.getProject,
    getProjectSourceText: ORIGINAL.getProjectSourceText,
    createProbeMaterial: ORIGINAL.createProbeMaterial,
    setProjectProbe: ORIGINAL.setProjectProbe,
    setProbePayload: ORIGINAL.setProbePayload,
    publishProbeMaterial: ORIGINAL.publishProbeMaterial,
    markProbeMaterialFailed: ORIGINAL.markProbeMaterialFailed,
    getProbeMaterialConfig: ORIGINAL.getProbeMaterialConfig,
    getProjectIsTemplate: ORIGINAL.getProjectIsTemplate,
    getProbeMaterialStatusById: ORIGINAL.getProbeMaterialStatusById,
  });
  probeV2.runDecomposer = ORIGINAL.runDecomposer;
}

const AUTH = { 'X-Test-User-Id': 'u1' };
let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restore(); return new Promise((r) => server.close(r)); });

function post(path, { headers = {}, body = {} } = {}) {
  return fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}
function get(path, { headers = {} } = {}) {
  return fetch(`${baseUrl}${path}`, { headers });
}
// A deferred whose .promise resolves when .resolve() is called — lets a test
// await a fire-and-forget job reaching a specific db call.
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

// ── classifier (D2) ───────────────────────────────────────────────────
test('classifyProjectProbe: course_id null → learner', () => {
  assert.equal(classifyProjectProbe({ courseId: null, isTemplate: false }), 'learner');
  // is_template is irrelevant without a course (a personal project is never a template)
  assert.equal(classifyProjectProbe({ courseId: null, isTemplate: true }), 'learner');
});
test('classifyProjectProbe: course + template → professor_template', () => {
  assert.equal(classifyProjectProbe({ courseId: 'c1', isTemplate: true }), 'professor_template');
});
test('classifyProjectProbe: course + not template → student_copy', () => {
  assert.equal(classifyProjectProbe({ courseId: 'c1', isTemplate: false }), 'student_copy');
});

// ── gating predicate (§2.4) ───────────────────────────────────────────
test('isProbeStatusGating: decomposing/ready gate; published/failed/null do not', () => {
  assert.equal(isProbeStatusGating('decomposing'), true);
  assert.equal(isProbeStatusGating('ready'), true);
  assert.equal(isProbeStatusGating('published'), false);
  assert.equal(isProbeStatusGating('failed'), false);   // Taylor 2026-06-25 — failed stays usable
  assert.equal(isProbeStatusGating(null), false);
});

// ── GET /api/projects/:id exposes the gate flag for the UI ─────────────
test('GET /api/projects/:id: opted-in + decomposing → probeGated true', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p1', name: 'P', probeOptIn: true, probeMaterialId: 'm1', sourceFiles: [], sessions: [] });
  db.getProbeMaterialStatusById = async () => ({ status: 'decomposing', reportMode: 'none' });

  const res = await get('/api/projects/p1', { headers: AUTH });
  assert.equal(res.status, 200);
  const { project } = await res.json();
  assert.equal(project.probeGated, true);
  assert.equal(project.probeStatus, 'decomposing');
});

test('GET /api/projects/:id: no probe opted in → probeGated false, no status read', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p2', name: 'P', probeOptIn: false, probeMaterialId: null, sourceFiles: [], sessions: [] });
  let statusRead = false;
  db.getProbeMaterialStatusById = async () => { statusRead = true; return null; };

  const res = await get('/api/projects/p2', { headers: AUTH });
  assert.equal(res.status, 200);
  const { project } = await res.json();
  assert.equal(project.probeGated, false);
  assert.equal(statusRead, false, 'no probe opted in → skip the status read');
});

// ── endpoint guards ───────────────────────────────────────────────────
test('POST /probe: student copy → 409 copy_inherits_probe (never self-decomposes)', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p3', name: 'C', courseId: 'c1', isTemplate: false, probeMaterialId: null });
  let minted = false;
  db.createProbeMaterial = async () => { minted = true; return 'm'; };

  const res = await post('/api/projects/p3/probe', { headers: AUTH });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'copy_inherits_probe');
  assert.equal(minted, false, 'must NOT mint a material for a copy');
});

test('POST /probe: project already has a probe → 409 probe_already_exists', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p4', name: 'A', courseId: null, isTemplate: false, probeMaterialId: 'm-existing' });
  let minted = false;
  db.createProbeMaterial = async () => { minted = true; return 'm'; };

  const res = await post('/api/projects/p4/probe', { headers: AUTH });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'probe_already_exists');
  assert.equal(minted, false);
});

test('POST /probe: empty source material → 400 no_source_material, project untouched', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p1', name: 'P', courseId: null, isTemplate: false, probeMaterialId: null });
  db.getProjectSourceText = async () => '   ';
  let linked = false;
  db.setProjectProbe = async () => { linked = true; };

  const res = await post('/api/projects/p1/probe', { headers: AUTH });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'no_source_material');
  assert.equal(linked, false, 'no opt-in recorded when there is nothing to decompose');
});

// ── happy paths + autoPublish branch ──────────────────────────────────
test('POST /probe: learner project → 202, mints with project_id, links opt-in, AUTO-PUBLISHES', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p1', name: 'My Project', courseId: null, isTemplate: false, probeMaterialId: null });
  db.getProjectSourceText = async () => 'real material about market failures';
  let mintArgs = null;
  db.createProbeMaterial = async (args) => { mintArgs = args; return 'm-new'; };
  let linkArgs = null;
  db.setProjectProbe = async (pid, uid, fields) => { linkArgs = { pid, uid, fields }; };
  probeV2.runDecomposer = async () => ({ principle_hierarchy: [], seeds: [], depth_target: 1 });
  db.setProbePayload = async () => {};
  const published = deferred();
  let publishedId = null;
  db.publishProbeMaterial = async (mid) => { publishedId = mid; published.resolve(); };

  const res = await post('/api/projects/p1/probe', { headers: AUTH });
  assert.equal(res.status, 202);
  const j = await res.json();
  assert.equal(j.materialId, 'm-new');
  assert.equal(j.status, 'decomposing');
  // minted against the project, course_id null (not the legacy course fork)
  assert.equal(mintArgs.projectId, 'p1');
  assert.equal(mintArgs.courseId, null);
  assert.equal(mintArgs.reportMode, 'none');
  // opt-in recorded + linked to the new material
  assert.equal(linkArgs.fields.probeOptIn, true);
  assert.equal(linkArgs.fields.probeMaterialId, 'm-new');
  // the fire-and-forget job auto-publishes (no professor review)
  await published.promise;
  assert.equal(publishedId, 'm-new');
});

test('POST /probe: professor template → 202, decomposes but does NOT auto-publish (stops at ready for review)', async (t) => {
  t.after(restore);
  db.isEnabled = () => true;
  db.getProject = async () => ({ id: 'p2', name: 'Course Item', courseId: 'c1', isTemplate: true, probeMaterialId: null });
  db.getProjectSourceText = async () => 'course material';
  db.createProbeMaterial = async () => 'm-tpl';
  db.setProjectProbe = async () => {};
  probeV2.runDecomposer = async () => ({ principle_hierarchy: [], seeds: [], depth_target: 1 });
  const readied = deferred();
  db.setProbePayload = async () => { readied.resolve(); };
  let publishCalled = false;
  db.publishProbeMaterial = async () => { publishCalled = true; };

  const res = await post('/api/projects/p2/probe', { headers: AUTH });
  assert.equal(res.status, 202);
  // wait for the job to reach 'ready', then confirm it did NOT publish
  await readied.promise;
  await new Promise((r) => setImmediate(r)); // let any (wrong) publish microtask run
  assert.equal(publishCalled, false, 'template must wait for explicit prof publish');
});

// ── leak guard: GET …/payload never returns a learner's own answer key ─
// (spec failure 11 — the highest-value security boundary in this build)
test('GET payload: learner project material → 404 even for the owner (never expose the answer key)', async (t) => {
  t.after(restore);
  // owner-scope passes (the learner owns the material), but the project is not a template
  db.getProbeMaterialConfig = async () => ({ payload: { seeds: [{ answer: 'SECRET' }] }, status: 'published', reportMode: 'none', projectId: 'p1' });
  db.getProjectIsTemplate = async () => false;

  const res = await get('/api/probe/v2/material/m-learner/payload', { headers: AUTH });
  assert.equal(res.status, 404);
  const body = await res.text();
  assert.ok(!body.includes('SECRET'), 'the answer key must never appear in the response body');
});

test('GET payload: professor template material → 200 with payload (review is allowed)', async (t) => {
  t.after(restore);
  db.getProbeMaterialConfig = async () => ({ payload: { seeds: [{ answer: 'KEY' }] }, status: 'ready', reportMode: 'none', projectId: 'p2' });
  db.getProjectIsTemplate = async () => true;

  const res = await get('/api/probe/v2/material/m-tpl/payload', { headers: AUTH });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.deepEqual(j.payload, { seeds: [{ answer: 'KEY' }] });
});

test('GET payload: legacy material with no project link → 200 (unchanged behavior)', async (t) => {
  t.after(restore);
  db.getProbeMaterialConfig = async () => ({ payload: { seeds: [] }, status: 'published', reportMode: 'none', projectId: null });
  let templateChecked = false;
  db.getProjectIsTemplate = async () => { templateChecked = true; return null; };

  const res = await get('/api/probe/v2/material/m-legacy/payload', { headers: AUTH });
  assert.equal(res.status, 200);
  assert.equal(templateChecked, false, 'no project link → skip the template check entirely');
});
