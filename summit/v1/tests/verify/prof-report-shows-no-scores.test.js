// @covers L23
//
// BUG (Taylor, staging Pre-Test run 2026-09-30): the professor's class report shows
// a completed student with "0 of 0" topics and no scores — on every probe carved in
// the new shape (CS 111 V2/V3, CS 452, Econ 378, ...), on prod as well as staging.
//
// THE CAUSE, in plain words: db.getProbeReportsForMaterial built its topic-name map
// from `probe_payload.principle_hierarchy`, which new carves do not have (they store
// `decomposition[]` keyed by unit_id). An empty map makes shapeProfReport treat every
// score as an unknown principle and drop it. The scores themselves were stored
// correctly all along — only the lookup was blind.
//
// THE CONTRACT: for a new-shape carve, the labels are its NODES (unit_id -> label),
// so the Scorer's per-node scores survive and coverage reads 6 of 6 — not 6 of 43,
// which counting the recall leaves would give. An old-shape carve is unchanged.
//
// RED-BEFORE-GREEN: against the old line, principleLabels is {} for the new carve
// and the first test's deepEqual fails.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const probeV2 = require('../../lib/probe-v2.js');

// Just enough of supabase-js for getProbeReportsForMaterial: one maybeSingle read
// of the material, then one awaited list read of its sessions.
function fakeClient(material, sessions) {
  return {
    from(table) {
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        maybeSingle: async () => ({ data: material, error: null }),
        then(resolve) { return resolve({ data: table === 'sessions' ? sessions : [], error: null }); },
      };
      return chain;
    },
  };
}

const NEW_CARVE = {
  depth_target: 'd',
  decomposition: [
    { unit_id: 'p1_seq', label: 'Sequences', leaves: [{ leaf_key: 'p1_leaf_a', label: 'leaf a' }] },
    { unit_id: 'p2_dict', label: 'Dictionaries', leaves: [{ leaf_key: 'p2_leaf_b', label: 'leaf b' }] },
  ],
};
const SESSION = {
  session_id: 's1', user_id: 'u1', tester_name: 'Pat', probe_completion: 'complete',
  phase: 'probe_v2_report', disclosed_mode: 'named_gaps',
  probe_principle_gaps: [{ principle_id: 'p1_seq', score: 52 }, { principle_id: 'p2_dict', score: 18 }],
};

test.after(() => db.__setMockClient(null));

test('a new-shape carve labels its nodes, so scores survive', async () => {
  db.__setMockClient(fakeClient({ report_mode: 'named_gaps', probe_payload: NEW_CARVE }, [SESSION]));
  const data = await db.getProbeReportsForMaterial('m1', 'prof1');
  assert.deepEqual(data.principleLabels, { p1_seq: 'Sequences', p2_dict: 'Dictionaries' });

  const out = probeV2.shapeProfReport({ ...data, includeMisconceptions: false });
  const student = out.students[0];
  assert.deepEqual(student.coverage, { scanned: 2, total: 2 }, 'coverage should count nodes, not leaves');
  assert.equal(student.principleGaps.length, 2, 'the stored scores were dropped');
});

test('an old-shape carve is unchanged', async () => {
  const old = { principle_hierarchy: [{ id: 'p1', label: 'Elasticity' }] };
  db.__setMockClient(fakeClient({ report_mode: 'named_gaps', probe_payload: old }, []));
  const data = await db.getProbeReportsForMaterial('m1', 'prof1');
  assert.deepEqual(data.principleLabels, { p1: 'Elasticity' });
});
