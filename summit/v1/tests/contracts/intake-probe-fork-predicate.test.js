// @covers C7
//
// CONTRACT — "will this session become a probe at end of intake?" (rulings #104,
// #108, 2026-10-05).
//
// Two places must give the SAME answer to that question:
//   - the END-OF-INTAKE HAND-OFF (server.js, probeForkPromise -> convertSessionToProbeV2),
//     which converts the session into a probe;
//   - the FIRST-TURN agreements check (server.js session-start gate, #104), which
//     refuses to START such a session without terms + consent.
// If the first-turn check says "no" where the hand-off says "yes", a session slips
// past the check and becomes a probe (only #106's hand-off skip then saves it). If it
// says "yes" where the hand-off says "no", a plain tutoring session is blocked.
//
// BOTH NOW CALL ONE FUNCTION: firstSessionProbe.resolveIntakeProbeFork. This file
// pins its behaviour against an independent truth table, and then drives the real
// first-turn HTTP path for every combination to show the check refuses EXACTLY when
// the predicate says the hand-off would convert.
//
// THE TABLE: stage x own probe x course probe x curriculum present.
//   converts  <=>  stage === 'first_session'
//                  AND (own probe published  OR  course-wide probe published)
// CURRICULUM IS DELIBERATELY NOT A TERM. Ruling #108 asked for a "no curriculum /
// no master gameplan" condition "so it matches the hand-off's own predicate" — but
// the hand-off has no such condition (probeForkPromise reads stage, probe opt-in,
// material and course only). Adding it to the first-turn check would make the two
// DISAGREE in exactly the curriculum-present + first_session + published cells, so it
// was not added; the curriculum dimension is enumerated here to prove both ignore it.
//
// COUNTER-EXAMPLE (run 2026-10-05): add `&& !master` to the first-turn check -> the
// four curriculum-present converting cells go red (session created, not refused).

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
delete process.env.CURRICULUM_DESIGNER_ENABLED;

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const firstSessionProbe = require('../../lib/first-session-probe.js');
const { app } = require('../../server.js');

const REAL_DB_ENV = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const STAGES = ['first_session', 'normal'];
const OWN = ['none', 'published', 'failed'];
const COURSE = ['none', 'published'];
const CURRICULUM = [false, true];

function expectedConverts({ stage, own, course }) {
  return stage === 'first_session' && (own === 'published' || course === 'published');
}

function projectRow({ stage, own, course }) {
  return {
    stage,
    probeOptIn: own !== 'none',
    probeMaterialId: own !== 'none' ? 'own-m' : null,
    courseId: course !== 'none' ? 'c1' : null,
  };
}
function fakeDeps(cell) {
  const proj = projectRow(cell);
  return {
    getProjectProbeRouting: async () => proj,
    getProbeMaterialStatusById: async () => (cell.own === 'none' ? null : { status: cell.own, reportMode: 'named_gaps' }),
    getPublishedProbeMaterialByCourse: async () => (cell.course === 'published' ? { materialId: 'course-m', reportMode: 'none' } : null),
  };
}

const CELLS = [];
for (const stage of STAGES) for (const own of OWN) for (const course of COURSE) for (const curriculum of CURRICULUM) {
  CELLS.push({ stage, own, course, curriculum });
}
const label = (c) => `stage=${c.stage} own=${c.own} course=${c.course} curriculum=${c.curriculum ? 'yes' : 'no'}`;

// ── 1. the shared predicate (what the hand-off uses) matches the table ──────────
for (const cell of CELLS) {
  test(`hand-off predicate: ${label(cell)} -> ${expectedConverts(cell) ? 'converts' : 'tutoring'}`, async () => {
    assert.equal(typeof firstSessionProbe.resolveIntakeProbeFork, 'function', 'one shared predicate must exist');
    const out = await firstSessionProbe.resolveIntakeProbeFork(fakeDeps(cell), 'u1', 'p1');
    assert.equal(!!out, expectedConverts(cell));
  });
}

// ── 2. the real first-turn path refuses exactly where the hand-off would convert ─
const KEYS = ['isEnabled', 'getSessionMeta', 'getProfile', 'getProject', 'getProjectProbeRouting',
  'getProbeMaterialStatusById', 'getPublishedProbeMaterialByCourse', 'getProjectMasterGameplan',
  'countClosedSessions', 'insertSessionStub', 'getProbeStartAgreements'];
const ORIGINAL = {};
for (const k of KEYS) ORIGINAL[k] = db[k];
function restore() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;
test.before(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
test.after(() => {
  restore();
  if (REAL_DB_ENV.url) process.env.SUPABASE_URL = REAL_DB_ENV.url;
  if (REAL_DB_ENV.key) process.env.SUPABASE_SERVICE_KEY = REAL_DB_ENV.key;
  return new Promise((r) => server.close(r));
});

for (const cell of CELLS) {
  const want = expectedConverts(cell);
  test(`first-turn check: ${label(cell)} -> ${want ? 'REFUSED (403)' : 'starts'}`, async (t) => {
    t.after(restore);
    const fd = fakeDeps(cell);
    const stubs = [];
    db.isEnabled = () => true;
    db.getSessionMeta = async () => null;
    db.getProfile = async () => ({ userId: 'u1', isBypass: true, creditBalance: 0 });
    db.getProject = async () => projectRow(cell);
    db.getProjectProbeRouting = fd.getProjectProbeRouting;
    db.getProbeMaterialStatusById = fd.getProbeMaterialStatusById;
    db.getPublishedProbeMaterialByCourse = fd.getPublishedProbeMaterialByCourse;
    db.getProjectMasterGameplan = async () => (cell.curriculum ? { curriculum: [{ id: 'r1' }, { id: 'r2' }] } : null);
    db.countClosedSessions = async () => 0;
    db.insertSessionStub = async (row) => { stubs.push(row); };
    db.getProbeStartAgreements = async () => ({ terms: false, consent: false });

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], sessionId: '33333333-3333-4333-8333-333333333333', projectId: 'p1' }),
    });
    await res.text();
    if (want) {
      assert.equal(res.status, 403, 'the hand-off would convert, so the first turn must refuse');
      assert.equal(stubs.length, 0, 'and create nothing');
    } else {
      assert.notEqual(res.status, 403, 'the hand-off would NOT convert, so a plain session must start');
      assert.equal(stubs.length, 1);
    }
  });
}
