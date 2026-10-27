// CM-13 / CM-19b — challenge problems become materials (lib/probe/modes/challenge/material.js)
// and the routes in front of them (server.js /api/challenge/*). The database and the
// generator are faked; no model is called. Rulings #164 (items 9, 11, 13), #165.
// Run: node --test tests/unit/challenge-material.test.js
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const material = require('../../lib/probe/modes/challenge/material.js');

const PROBLEM = { title: 'Quiet Stretch', statement: 's', reference_solution: 'def f(): pass', verified: { checked: 38 } };

function fakeDb({ count = 0, published = false } = {}) {
  const calls = [];
  const rec = (name) => async (...args) => { calls.push([name, ...args]); return name === 'createProbeMaterial' ? 'mat-1' : undefined; };
  return {
    calls,
    countChallengeMaterialsSince: async () => count,
    createProbeMaterial: rec('createProbeMaterial'),
    setProbePayload: rec('setProbePayload'),
    setProbeMaterialTitle: rec('setProbeMaterialTitle'),
    publishProbeMaterial: rec('publishProbeMaterial'),
    markProbeMaterialFailed: rec('markProbeMaterialFailed'),
    getProbeMaterialConfig: async () => ({ status: published ? 'published' : 'ready', probeConfig: { pedagogy: 'challenge', audience: 'class', difficulty: 'Hard', focus: 'heaps' } }),
    replaceProbePayload: async (...a) => { calls.push(['replaceProbePayload', ...a]); return true; },
  };
}
const names = (db) => db.calls.map((c) => c[0]);
const inline = { runInBackground: async (fn) => fn() };   // run the background job now, for the test

test('self-serve: the row is created generating, then filled and PUBLISHED once the problem verifies', async () => {
  const db = fakeDb();
  let job;
  const id = await material.startChallengeMaterial({ ownerUserId: 'stu', audience: 'self', difficulty: 'Easy' },
    { db, generate: async () => PROBLEM, runInBackground: (fn) => { job = fn; } });
  assert.equal(id, 'mat-1');
  assert.deepEqual(names(db), ['createProbeMaterial'], 'the response returns before generation');
  assert.equal(db.calls[0][1].payloadStatus, 'decomposing');
  assert.deepEqual(db.calls[0][1].probeConfig, { pedagogy: 'challenge', audience: 'self', difficulty: 'Easy', focus: null });
  await job();
  assert.deepEqual(names(db), ['createProbeMaterial', 'setProbePayload', 'setProbeMaterialTitle', 'publishProbeMaterial']);
});

test('class: the problem is held for the professor\'s review — never published by generation', async () => {
  const db = fakeDb();
  await material.startChallengeMaterial({ ownerUserId: 'prof', audience: 'class', reportMode: 'named_gaps', courseId: 'c1' }, { db, generate: async () => PROBLEM, ...inline });
  assert.ok(!names(db).includes('publishProbeMaterial'));
  assert.equal(db.calls[0][1].reportMode, 'named_gaps');
  // COUNTER-EXAMPLE: publish both audiences and a professor's class sees an unreviewed problem.
});

test('a self-serve problem never carries a report mode or a course: nobody else sees a student\'s practice', async () => {
  const db = fakeDb();
  await material.startChallengeMaterial({ ownerUserId: 'stu', audience: 'self', reportMode: 'named_gaps', courseId: 'c1' }, { db, generate: async () => PROBLEM, ...inline });
  assert.equal(db.calls[0][1].reportMode, 'none');
  assert.equal(db.calls[0][1].courseId, null);
});

test('the sixth problem in a day is refused before anything is created (#164 item 11)', async () => {
  const db = fakeDb({ count: 5 });
  await assert.rejects(() => material.startChallengeMaterial({ ownerUserId: 'stu', audience: 'self' }, { db, generate: async () => PROBLEM, ...inline }), (e) => e.code === 'daily_limit');
  assert.equal(db.calls.length, 0);
});

test('generation that fails marks the material failed, so the page stops waiting', async () => {
  const db = fakeDb();
  const err = console.error; console.error = () => {};
  try {
    await material.startChallengeMaterial({ ownerUserId: 'stu', audience: 'self' }, { db, generate: async () => { throw Object.assign(new Error('x'), { code: 'unverified' }); }, ...inline });
  } finally { console.error = err; }
  assert.deepEqual(names(db), ['createProbeMaterial', 'markProbeMaterialFailed']);
});

test('regenerate replaces an unpublished assignment; a published one is refused', async () => {
  const db = fakeDb();
  await material.regenerateChallengeMaterial({ materialId: 'mat-1', ownerUserId: 'prof' }, { db, generate: async () => PROBLEM });
  assert.ok(names(db).includes('replaceProbePayload'));
  await assert.rejects(() => material.regenerateChallengeMaterial({ materialId: 'mat-1', ownerUserId: 'prof' }, { db: fakeDb({ published: true }), generate: async () => PROBLEM }), (e) => e.code === 'published');
});

test('the professor\'s review includes the reference; it is built only from the owner-scoped lookup', () => {
  const v = material.reviewView({ status: 'ready', payload: PROBLEM });
  assert.equal(v.reference_solution, 'def f(): pass');
});

// ── the routes: dark by default ─────────────────────────────────────────────
const { app } = require('../../server.js');
async function call(method, path, body) {
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  try {
    const res = await fetch(`http://localhost:${server.address().port}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' }, body: body ? JSON.stringify(body) : undefined });
    return res.status;
  } finally { await new Promise((r) => server.close(r)); }
}

test('with CHALLENGE_MODE_ENABLED off, every challenge route is not-found (#164 item 13)', async (t) => {
  const flag = process.env.CHALLENGE_MODE_ENABLED;
  t.after(() => { if (flag === undefined) delete process.env.CHALLENGE_MODE_ENABLED; else process.env.CHALLENGE_MODE_ENABLED = flag; });
  delete process.env.CHALLENGE_MODE_ENABLED;
  assert.equal(await call('POST', '/api/challenge/problems', { audience: 'self' }), 404);
  assert.equal(await call('GET', '/api/challenge/problems/m1'), 404);
  assert.equal(await call('POST', '/api/challenge/problems/m1/regenerate'), 404);
});
