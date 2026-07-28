// Unit tests for the Fluency queue (Spec C slice 2). Pure — no DB. Tested
// against fixed data + a fixed config so we pin the bucketing + ordering, not
// Scott's threshold numbers.
//
// Run: node --test tests/unit/fluency-queue.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildQueue, classify, BUCKET } = require('../../lib/fluency-queue.js');
const { DAY_MS } = require('../../lib/fluency-strength.js');

const TEST_CONFIG = {
  initialHalfLifeDays: 1,
  resetHalfLifeDays: 0.5,
  multiplierByAssistance: { none: 2 },
  defaultMultiplier: 1,
  bjorkPeakRetrievability: 0.5,
  automaticity: {
    recencyHalfLifeDays: 7, accuracyWeight: 0.5, latencyWeight: 0.5,
    fastLatencyMs: 1000, slowLatencyMs: 5000,
  },
  thresholds: { retentionFloor: 0.6, automaticityTarget: 0.7 },
};

const BASE = Date.UTC(2026, 0, 1);
const at = (days) => BASE + days * DAY_MS;
const NOW = at(10);

// ---------- classify ----------

test('classify: UNKNOWN retention → bucket 0 (never drilled / originate)', () => {
  assert.equal(classify(null, 0.9, TEST_CONFIG), BUCKET.UNKNOWN);
});
test('classify: retention below floor → bucket 1 (at-risk)', () => {
  assert.equal(classify(0.3, 1.0, TEST_CONFIG), BUCKET.AT_RISK);
});
test('classify: retained but automaticity unknown → bucket 2', () => {
  assert.equal(classify(0.9, null, TEST_CONFIG), BUCKET.NOT_AUTOMATIC);
});
test('classify: retained but below automaticity target → bucket 2', () => {
  assert.equal(classify(0.9, 0.5, TEST_CONFIG), BUCKET.NOT_AUTOMATIC);
});
test('classify: retained + automatic → bucket 3 (done)', () => {
  assert.equal(classify(0.9, 0.8, TEST_CONFIG), BUCKET.DONE);
});

// ---------- buildQueue ----------

// Crafted nodes that land in each bucket at NOW = at(10):
const cReps = [
  { assistance_level: 'none', outcome: 'ok', created_at: at(0) },
  { assistance_level: 'none', outcome: 'ok', created_at: at(4) },
  { assistance_level: 'none', outcome: 'ok', created_at: at(9) }, // → retention ≈ 0.84 (retained)
];
const REPS = {
  B: [{ assistance_level: 'none', outcome: 'ok', created_at: at(0) }], // one old rep → retention ≈ 0 (at-risk)
  C: cReps,                                                            // retained, no speed → not-automatic
  D: cReps,                                                            // retained + speed → done
  // A: none → unknown
};
const SPEED = {
  D: [{ correct: true, latency_ms: 500, created_at: at(10) }], // fast + correct → automaticity 1.0
};

test('buildQueue: orders by bucket (Unknown → At-risk → Not-automatic → Done)', () => {
  const nodes = [{ id: 'D' }, { id: 'C' }, { id: 'A' }, { id: 'B' }]; // shuffled
  const q = buildQueue(nodes, REPS, SPEED, NOW, TEST_CONFIG);
  assert.deepEqual(q.map((s) => s.node.id), ['A', 'B', 'C', 'D']);
  assert.deepEqual(q.map((s) => s.bucket), [BUCKET.UNKNOWN, BUCKET.AT_RISK, BUCKET.NOT_AUTOMATIC, BUCKET.DONE]);
});

test('buildQueue: within at-risk, lowest retention first', () => {
  const reps = {
    B1: [{ assistance_level: 'none', outcome: 'ok', created_at: at(0) }],                                   // retention ≈ 0
    B2: [{ assistance_level: 'none', outcome: 'ok', created_at: at(0) }, { assistance_level: 'none', outcome: 'ok', created_at: at(4) }], // higher (still < floor)
  };
  const q = buildQueue([{ id: 'B2' }, { id: 'B1' }], reps, {}, NOW, TEST_CONFIG);
  assert.deepEqual(q.map((s) => s.node.id), ['B1', 'B2']);
  assert.ok(q[0].retention < q[1].retention);
});

test('buildQueue: empty surface → []', () => {
  assert.deepEqual(buildQueue([], {}, {}, NOW, TEST_CONFIG), []);
});

test('buildQueue: all-unknown nodes → all bucket 0', () => {
  const q = buildQueue([{ id: 'X' }, { id: 'Y' }], {}, {}, NOW, TEST_CONFIG);
  assert.deepEqual(q.map((s) => s.bucket), [BUCKET.UNKNOWN, BUCKET.UNKNOWN]);
});

// ---------- sharpenDue bump (#195 item 7) ----------

// A routed term/polish gap raises due-ness: a Done node with sharpenDue is
// promoted to At-risk so it re-surfaces. CE: dropping the bump leaves it Done (last).
test('buildQueue: sharpenDue promotes Done → At-risk', () => {
  const q = buildQueue([{ id: 'D', sharpenDue: true }], REPS, SPEED, NOW, TEST_CONFIG);
  assert.equal(q[0].bucket, BUCKET.AT_RISK, 'a marked Done node is bumped to At-risk');
});

// Promote-only: it must NOT demote an already-top Unknown node.
// CE: an unconditional `= AT_RISK` would push Unknown (0) down to At-risk (1).
test('buildQueue: sharpenDue never demotes Unknown', () => {
  const q = buildQueue([{ id: 'A', sharpenDue: true }], REPS, SPEED, NOW, TEST_CONFIG);
  assert.equal(q[0].bucket, BUCKET.UNKNOWN, 'Unknown stays top — sharpenDue only promotes');
});

// Not-automatic is also promoted to At-risk.
test('buildQueue: sharpenDue promotes Not-automatic → At-risk', () => {
  const q = buildQueue([{ id: 'C', sharpenDue: true }], REPS, SPEED, NOW, TEST_CONFIG);
  assert.equal(q[0].bucket, BUCKET.AT_RISK);
});

// applySharpenDue=false (the speed round) → the bump is skipped entirely.
// CE: if the speed round applied the bump, a marked Not-automatic node would be
// ejected from the exact-NOT_AUTOMATIC selection.
test('buildQueue: applySharpenDue=false leaves the bucket untouched', () => {
  const q = buildQueue([{ id: 'C', sharpenDue: true }], REPS, SPEED, NOW, TEST_CONFIG, false);
  assert.equal(q[0].bucket, BUCKET.NOT_AUTOMATIC, 'no bump when opted out (speed-round path)');
});

// A node without the field is unaffected (backward-compatible for existing callers).
test('buildQueue: no sharpenDue field → unchanged bucketing', () => {
  const q = buildQueue([{ id: 'D' }], REPS, SPEED, NOW, TEST_CONFIG);
  assert.equal(q[0].bucket, BUCKET.DONE);
});
