// @covers C7
//
// RULING #109 (2026-10-05). When the end-of-intake hand-off skips the probe
// conversion because terms or consent are missing (#106), the session continues as
// tutoring and A2 runs. Before this, A2's gameplan was then persisted as the
// project's MASTER gameplan — and a project with a master is no longer eligible for
// the diagnostic: the probe-first door only fires with no master, and every later
// turn/session routes to the project track. So the one probe that student was
// meant to take was silently lost for good.
//
// THE CONTRACT:
//   1. skipped for missing agreements -> the master gameplan is NOT written;
//   2. so the session finishes on the STANDALONE track (standard Agent 3 with its own
//      session gameplan, standalone scoring and memory) — isProjectTrackSession is
//      false while no master exists;
//   3. the project stays eligible: the next session still resolves to the probe,
//      and once the agreements are on file the hand-off converts it.
//   A normal first session (no probe, or a probe that converted) is unchanged.
//
// HOW: the hand-off runs after A1's model stream, which the gate's mock model never
// reaches, so the decision is the pure function the server calls —
// firstSessionProbe.shouldPersistProjectMaster — plus a source pin that the master
// write is guarded by it, plus the real isProjectTrackSession / fork functions.
//
// RED-BEFORE-GREEN (2026-10-05): against eb8a127 shouldPersistProjectMaster does not
// exist and the master write is unconditional on a project's first synthesis.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const firstSessionProbe = require('../../lib/first-session-probe.js');
const { isProjectTrackSession } = require('../../lib/project-track.js');

const BASE = { synthesisSucceeded: true, projectId: 'p1', masterBeforeA2: null };

test('1. skipped for missing agreements -> the master gameplan is NOT written', () => {
  assert.equal(typeof firstSessionProbe.shouldPersistProjectMaster, 'function');
  assert.equal(firstSessionProbe.shouldPersistProjectMaster({ ...BASE, probeSkippedForAgreements: true }), false);
});

test('unchanged: a normal first project session still writes its master', () => {
  assert.equal(typeof firstSessionProbe.shouldPersistProjectMaster, 'function');
  assert.equal(firstSessionProbe.shouldPersistProjectMaster({ ...BASE, probeSkippedForAgreements: false }), true);
  assert.equal(firstSessionProbe.shouldPersistProjectMaster({ ...BASE, synthesisSucceeded: false, probeSkippedForAgreements: false }), false);
  assert.equal(firstSessionProbe.shouldPersistProjectMaster({ ...BASE, masterBeforeA2: { curriculum: [] }, probeSkippedForAgreements: false }), false);
  assert.equal(firstSessionProbe.shouldPersistProjectMaster({ ...BASE, projectId: null, probeSkippedForAgreements: false }), false);
});

test('server.js: the master write is guarded by it, and the skip is derived from the hand-off gate', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const writeAt = src.indexOf('await db.setProjectMasterGameplan({\n                projectId: existingSessionMeta.projectId,');
  assert.notEqual(writeAt, -1, 'the first-session master write must still exist');
  const guardAt = src.lastIndexOf('firstSessionProbe.shouldPersistProjectMaster(', writeAt);
  assert.ok(guardAt !== -1 && writeAt - guardAt < 600, 'the write must sit directly under shouldPersistProjectMaster');
  assert.match(src, /const probeSkippedForAgreements = !!forkMaterial && !probeMaterial;/);
});

function fakeDb(master) {
  return { isEnabled: () => true, getProjectMasterGameplan: async () => master };
}
const META = { projectId: 'p1', userId: 'u1', bypassProjectCurriculum: false };

test('2. with no master written, the session (and its later turns) stay on the standalone track', async () => {
  assert.equal(await isProjectTrackSession(META, { db: fakeDb(null) }), false);
  // ...whereas writing the master would have flipped it to the project track:
  assert.equal(await isProjectTrackSession(META, { db: fakeDb({ curriculum: [{ id: 'r1' }] }) }), true);
});

test('3. the next session still forks to the probe once the agreements are on file', async () => {
  const deps = {
    getProjectProbeRouting: async () => ({ stage: 'first_session', probeOptIn: true, probeMaterialId: 'm1', courseId: null }),
    getProbeMaterialStatusById: async () => ({ status: 'published', reportMode: 'named_gaps' }),
    getPublishedProbeMaterialByCourse: async () => null,
  };
  const fork = await firstSessionProbe.resolveIntakeProbeFork(deps, 'u1', 'p1');
  assert.deepEqual(fork, { materialId: 'm1', reportMode: 'named_gaps' }, 'stage stays first_session -> still probe-bound');
  const converts = await firstSessionProbe.gateIntakeProbeFork(fork, { getProbeStartAgreements: async () => ({ terms: true, consent: true }) }, 'u1');
  assert.deepEqual(converts, fork, 'with agreements on file the hand-off converts');
});
