// @covers X7
//
// SYMPTOM: a school learner's project carve ran on the school's AI, but its two
// follow-ups did not: the leaf triage and the scoped re-carve called the gateway with
// no learner identity, so they ran on Summit's key (ruling #122: all learner paths).
//
// WHAT THIS PINS:
//   1. leaf triage passes the learner's userId (routing only — the row stays ownerless,
//      so it does not newly count toward the spend cap)
//   2. the decompose runner hands its userId to the triage
//   3. the re-carve drain looks up the project owner and passes it to the re-carve
//      call (routing only, ownerless row)
//   4. switch ON and that owner lookup FAILS: the drain fails closed — no model call,
//      and the parked requests are left untouched (no attempt spent)
//   5. switch OFF: no owner lookup at all (production unchanged)
//
// COUNTER-EXAMPLE: drop userId from either call, or let the drain proceed (on Summit's
// AI) after a failed lookup.
//
// Run: node --test tests/verify/school-learner-carve-followups-on-summit-ai.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const triage = require('../../lib/leaf-triage.js');
const drain = require('../../lib/recarve-drain.js');

const silent = { log() {}, error() {}, warn() {} };
const UNITS = [{ unit_id: 'u1', label: 'U', leaves: [{ leaf_key: 'u1.a', label: 'a', kind: 'conceptual' }] }];

const saved = {};
for (const k of ['LEAF_TRIAGE_ENABLED', 'SCOPED_RECARVE_ENABLED', 'SCHOOL_AI_SETTINGS_ENABLED']) saved[k] = process.env[k];
test.afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

test('1. leaf triage passes the learner userId, metered without an owner', async () => {
  process.env.LEAF_TRIAGE_ENABLED = '1';
  const seen = [];
  await triage.triageDecomposition({
    callModelWithTool: async (_s, _m, _t, opts) => { seen.push(opts); return { content: [] }; },
  }, { projectId: 'p1', userId: 'u-learner', units: UNITS, logger: silent });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].userId, 'u-learner');
  assert.equal(seen[0].meterWithoutOwner, true);
});

test('2. the decompose runner hands its userId to the triage', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', 'decompose-runner.js'), 'utf8');
  assert.match(src, /triageDecomposition\(deps, \{ projectId, userId, units: finalUnits, logger \}\)/);
});

function drainDeps({ owner = 'u-owner', ownerError = null } = {}) {
  const rec = { calls: [], ownerLookups: 0, setPending: [] };
  const deps = {
    loadRecallPrompt: () => 'RECALL PROMPT',
    callModelWithTool: async (_s, _m, _t, opts) => { rec.calls.push(opts); throw new Error('stop here'); },
    db: {
      getPendingRecarveRequests: async () => [{ unitId: 'u9', missing: 'x', why: 'y', attempts: 0 }],
      getProjectDecomposition: async () => UNITS,
      getProjectDecompositionLinks: async () => [],
      getProjectOwnerStrict: async () => { rec.ownerLookups += 1; if (ownerError) throw ownerError; return owner; },
      setPendingRecarveRequests: async (pid, list) => { rec.setPending.push(list); },
      setProjectDecomposition: async () => ({ updated: true }),
    },
  };
  return { deps, rec };
}

test('3. the re-carve drain passes the project owner to the re-carve call, metered without an owner', async () => {
  process.env.SCOPED_RECARVE_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  const { deps, rec } = drainDeps();
  await drain.drainPendingRecarves(deps, { projectId: 'p1', logger: silent });
  assert.ok(rec.calls.length >= 1);
  assert.equal(rec.calls[0].userId, 'u-owner');
  assert.equal(rec.calls[0].meterWithoutOwner, true);
});

test('4. switch on + owner lookup fails: no model call, requests left parked', async () => {
  process.env.SCOPED_RECARVE_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  const { deps, rec } = drainDeps({ ownerError: new Error('db down') });
  const r = await drain.drainPendingRecarves(deps, { projectId: 'p1', logger: silent });
  assert.equal(rec.calls.length, 0, 'never runs on Summit\'s AI when the school cannot be told');
  assert.equal(r.reason, 'owner_lookup_failed');
  assert.equal(rec.setPending.length, 0, 'parked requests untouched — no attempt spent');
});

test('5. switch off: no owner lookup at all', async () => {
  process.env.SCOPED_RECARVE_ENABLED = '1';
  delete process.env.SCHOOL_AI_SETTINGS_ENABLED;
  const { deps, rec } = drainDeps();
  await drain.drainPendingRecarves(deps, { projectId: 'p1', logger: silent });
  assert.equal(rec.ownerLookups, 0);
});
