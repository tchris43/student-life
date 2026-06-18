// Unit tests for Why Summit batch 2 — variant threading + the probe seed block.
// Covers: db.getLatestCompletedProbeReport (mock client), server.selectAgent1Prompt
// (variant vs standard), server.buildWhySummitSeedBlock (mocked db methods).
//
// The A2/A3 inline prompt picks (meta.tasteVariant ? '*_why_summit' : base) are
// trivial ternaries mirroring the A1 selection tested here; their end-to-end
// coverage lands with the in-process /api/chat test in batch 7.
//
// Run: node --test tests/unit/why-summit-threading.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const server = require('../../server.js');

// ---- db.getLatestCompletedProbeReport -------------------------------------

// Fake client supporting .from('sessions').select().eq()*.order().limit().maybeSingle()
function fakeSessionsClient({ row = null, error = null } = {}) {
  const ctx = { where: {}, order: null, limited: false };
  const builder = {
    select() { return builder; },
    eq(c, v) { ctx.where[c] = v; return builder; },
    order(c, opts) { ctx.order = { c, opts }; return builder; },
    limit() { ctx.limited = true; return builder; },
    async maybeSingle() { return { data: row, error }; },
  };
  return { from() { return builder; }, __ctx: ctx };
}

test.afterEach(() => db.__setMockClient(null));

test('getLatestCompletedProbeReport: completed probe → {studentReport, materialId}, correct filters+order', async () => {
  const client = fakeSessionsClient({ row: { probe_student_report: 'you hit a wall at marginal cost', material_id: 'm-1' } });
  db.__setMockClient(client);
  const r = await db.getLatestCompletedProbeReport('u1');
  assert.deepEqual(r, { studentReport: 'you hit a wall at marginal cost', materialId: 'm-1' });
  // Counter-example: fails if the helper drops the completion filter or the
  // newest-first ordering (which would seed A1 from a stale/incomplete probe).
  assert.equal(client.__ctx.where.user_id, 'u1');
  assert.equal(client.__ctx.where.phase, 'probe_v2_report');
  assert.equal(client.__ctx.where.probe_completion, 'complete');
  assert.equal(client.__ctx.order.c, 'probe_scored_at');
  assert.equal(client.__ctx.order.opts.ascending, false);
});

test('getLatestCompletedProbeReport: no row → null', async () => {
  db.__setMockClient(fakeSessionsClient({ row: null }));
  assert.equal(await db.getLatestCompletedProbeReport('u1'), null);
});

test('getLatestCompletedProbeReport: row with empty student_report → null', async () => {
  db.__setMockClient(fakeSessionsClient({ row: { probe_student_report: null, material_id: 'm-1' } }));
  // Counter-example: fails if the helper returns a report object whose
  // studentReport is null — buildWhySummitSeedBlock would then emit an empty seed.
  assert.equal(await db.getLatestCompletedProbeReport('u1'), null);
});

test('getLatestCompletedProbeReport: query error → null', async () => {
  db.__setMockClient(fakeSessionsClient({ error: { message: 'boom' } }));
  assert.equal(await db.getLatestCompletedProbeReport('u1'), null);
});

// ---- server.selectAgent1Prompt --------------------------------------------

test('selectAgent1Prompt: why_summit variant → agent1_why_summit (before the projectId branch)', async () => {
  // No projectId on the session (free taste is standalone) — the variant branch
  // must still win. Counter-example: fails if the why_summit check is placed
  // after the `!projectId → agent1` early return.
  assert.equal(await server.selectAgent1Prompt({ tasteVariant: 'why_summit' }), 'agent1_why_summit');
});

test('selectAgent1Prompt: standard standalone session → agent1 (variant branch does not hijack)', async () => {
  assert.equal(await server.selectAgent1Prompt({}), 'agent1');
  assert.equal(await server.selectAgent1Prompt({ tasteVariant: null }), 'agent1');
});

// ---- server.buildWhySummitSeedBlock ---------------------------------------

test('buildWhySummitSeedBlock: report present → contains report prose + SHORTEN directive', async () => {
  const origEnabled = db.isEnabled;
  const origReport = db.getLatestCompletedProbeReport;
  db.isEnabled = () => true;
  db.getLatestCompletedProbeReport = async () => ({ studentReport: 'PROBE_PROSE_MARKER', materialId: 'm-1' });
  try {
    const block = await server.buildWhySummitSeedBlock('u1');
    assert.match(block, /PROBE_PROSE_MARKER/);
    // Counter-example (A7): fails if the seed forgets to tell A1 not to re-run its
    // own diagnostic / generative opening — A1 would cold-start on a probed learner.
    assert.match(block, /Rule 3 Probe|generative opening|already done/i);
  } finally {
    db.isEnabled = origEnabled;
    db.getLatestCompletedProbeReport = origReport;
  }
});

test('buildWhySummitSeedBlock: no completed probe → "" (F3 fallback)', async () => {
  const origEnabled = db.isEnabled;
  const origReport = db.getLatestCompletedProbeReport;
  db.isEnabled = () => true;
  db.getLatestCompletedProbeReport = async () => null;
  try {
    assert.equal(await server.buildWhySummitSeedBlock('u1'), '');
  } finally {
    db.isEnabled = origEnabled;
    db.getLatestCompletedProbeReport = origReport;
  }
});

test('buildWhySummitSeedBlock: db disabled → ""', async () => {
  const origEnabled = db.isEnabled;
  db.isEnabled = () => false;
  try {
    assert.equal(await server.buildWhySummitSeedBlock('u1'), '');
  } finally {
    db.isEnabled = origEnabled;
  }
});
