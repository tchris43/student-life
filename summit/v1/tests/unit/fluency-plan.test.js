// Tests for the Fluency cross-project PLANNER (the global "GO" queue).
// Architecture B — domain-blocked walk: a read-only planner ranks the user's
// scopes (projects + standalone sessions) by which have due nodes today, using
// the EXISTING queue comparator. Reuses the single-scope drill untouched.
//
// Two seams:
//   - rankPlan (PURE) — filter due (buckets 0/1/2) + rank domains by top node.
//     Tested with hand-made bucket values, so NO coupling to the scoring formula.
//   - handleFluencyPlan — auth + entitlement boundary + the read/assemble wiring.
//
// TDD: written before the implementation (red first). Plan:
// notes/plans/fluency_cross_project_queue_plan.md
//
// Run: node --test tests/unit/fluency-plan.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { rankPlan, handleFluencyPlan } = require('../../lib/fluency-plan.js');
const { BUCKET } = require('../../lib/fluency-queue.js');

// A hand-made queue item ({ node, retention, automaticity, bucket }) — the shape
// buildQueue emits. We set bucket/scores directly so rankPlan is tested without
// running the strength formula.
function q(nodeId, bucket, retention = 0.5, automaticity = 0.5) {
  return { node: { id: nodeId }, retention, automaticity, bucket };
}

function fakeRes() {
  return {
    statusCode: null, jsonBody: null,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.jsonBody = o; return this; },
  };
}

// =================================================================
// rankPlan (PURE) — the due-filter + domain ranking
// =================================================================

// CE: filtering on the wrong bucket bound (e.g. <=3) → Done-only domains leak in.
test('rankPlan: a Done-only domain is dropped (nothing due today)', () => {
  const plan = rankPlan([
    { scopeId: 'A', scopeType: 'project', queue: [q('a1', BUCKET.DONE), q('a2', BUCKET.DONE)] },
    { scopeId: 'B', scopeType: 'project', queue: [q('b1', BUCKET.AT_RISK)] },
  ]);
  assert.deepEqual(plan.map((p) => p.scopeId), ['B'], 'only B has a due node');
});

// CE: dueCount counting the whole queue → Done nodes inflate the count.
test('rankPlan: dueCount counts only buckets 0/1/2, not Done', () => {
  const plan = rankPlan([
    { scopeId: 'A', scopeType: 'project', queue: [q('a1', BUCKET.UNKNOWN), q('a2', BUCKET.NOT_AUTOMATIC), q('a3', BUCKET.DONE)] },
  ]);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].dueCount, 2, 'a1 + a2 due; a3 Done excluded');
});

// AC5 — the load-bearing ordering claim.
// CE: sorting by dueCount or scopeId instead of the queue comparator → the
// At-risk domain does NOT come first.
test('rankPlan: domain whose top is At-risk sorts before Not-automatic-top domain', () => {
  const plan = rankPlan([
    // C has MORE due nodes but its most-urgent is only Not-automatic
    { scopeId: 'C', scopeType: 'project', queue: [q('c1', BUCKET.NOT_AUTOMATIC), q('c2', BUCKET.NOT_AUTOMATIC), q('c3', BUCKET.NOT_AUTOMATIC)] },
    // D has ONE due node but it is At-risk (more urgent bucket)
    { scopeId: 'D', scopeType: 'session', queue: [q('d1', BUCKET.AT_RISK)] },
  ]);
  assert.deepEqual(plan.map((p) => p.scopeId), ['D', 'C'], 'At-risk domain first, despite lower dueCount');
});

// CE: dropping the withinKey tiebreak → same-bucket domains keep arbitrary order.
test('rankPlan: same top-bucket domains break the tie by withinKey (closest-to-lost first)', () => {
  const plan = rankPlan([
    { scopeId: 'E', scopeType: 'project', queue: [q('e1', BUCKET.AT_RISK, 0.60)] }, // higher retention
    { scopeId: 'F', scopeType: 'project', queue: [q('f1', BUCKET.AT_RISK, 0.10)] }, // closer to lost
  ]);
  assert.deepEqual(plan.map((p) => p.scopeId), ['F', 'E'], 'lower retention (closer to lost) first');
});

test('rankPlan: empty entries → []', () => {
  assert.deepEqual(rankPlan([]), []);
});

test('rankPlan: strips the internal top field — contract is { scopeId, scopeType, dueCount }', () => {
  const [row] = rankPlan([{ scopeId: 'A', scopeType: 'project', queue: [q('a1', BUCKET.UNKNOWN)] }]);
  assert.deepEqual(Object.keys(row).sort(), ['dueCount', 'scopeId', 'scopeType']);
});

// =================================================================
// handleFluencyPlan — auth + entitlement + read/assemble
// =================================================================

const FLAG = 'FLUENCY_ENCODING_ENABLED';
let savedFlag;
test.beforeEach(() => { savedFlag = process.env[FLAG]; });
test.afterEach(() => {
  if (savedFlag === undefined) delete process.env[FLAG]; else process.env[FLAG] = savedFlag;
});

// db double: one node per scope, no logs → every node scores Unknown → all due.
function planDb(scopes, overrides = {}) {
  return {
    scopesSeen: [],
    async listFluencyScopesForUser(userId) { this.scopesSeen.push(userId); return scopes; },
    async getFluencyRepsByNodeIds() { return []; },
    async getFluencySpeedItemsByNodeIds() { return []; },
    ...overrides,
  };
}

test('handleFluencyPlan: no user_id → 401', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  await handleFluencyPlan({ user_id: null }, res, { db: planDb([]) });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.jsonBody, { error: 'sign_in_required' });
});

// CE: gating after the read → an un-entitled request still hits the db.
test('handleFluencyPlan: un-entitled → 402 before any db read', async () => {
  delete process.env[FLAG];
  const res = fakeRes();
  const db = planDb([{ scopeId: 'A', scopeType: 'project', nodes: [{ id: 'a1' }] }]);
  await handleFluencyPlan({ user_id: 'u' }, res, { db });
  assert.equal(res.statusCode, 402);
  assert.deepEqual(res.jsonBody, { error: 'not_entitled' });
  assert.equal(db.scopesSeen.length, 0, 'must not read scopes when un-entitled');
});

test('handleFluencyPlan: entitled, two scopes with due nodes → 200 ordered plan', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  // no logs → both nodes Unknown (bucket 0) → both due. Order stable by comparator.
  const db = planDb([
    { scopeId: 'A', scopeType: 'project', nodes: [{ id: 'a1' }] },
    { scopeId: 'B', scopeType: 'session', nodes: [{ id: 'b1' }] },
  ]);
  await handleFluencyPlan({ user_id: 'u' }, res, { db });
  assert.equal(res.statusCode, 200);
  assert.equal(res.jsonBody.plan.length, 2);
  assert.deepEqual(res.jsonBody.plan.map((p) => p.scopeId).sort(), ['A', 'B']);
  assert.ok(res.jsonBody.plan.every((p) => p.dueCount === 1));
});

// AC3/F8: nothing due anywhere → empty plan (200, not an error).
test('handleFluencyPlan: zero scopes → 200 { plan: [] }', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  await handleFluencyPlan({ user_id: 'u' }, res, { db: planDb([]) });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.jsonBody, { plan: [] });
});

// F8: db read failure (null) must degrade to an empty plan, never a 500/throw.
test('handleFluencyPlan: listFluencyScopesForUser returns null → 200 { plan: [] }', async () => {
  process.env[FLAG] = '1';
  const res = fakeRes();
  const db = planDb(null, { async listFluencyScopesForUser() { return null; } });
  await handleFluencyPlan({ user_id: 'u' }, res, { db });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.jsonBody, { plan: [] });
});
