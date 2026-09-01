// Tests for buildEscalationContext — the grain partition between the rep ledger
// and the ladder (shared-todo #324).
//
// This is the seam where migration 094's storage convention meets Scott's
// pedagogy, and getting it backwards is SILENT in both directions: a movement
// counted as a leaf inflates that leaf's retention, and a leaf counted as a
// movement opens a rung the learner never earned.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { buildEscalationContext } = require('../../lib/fluency-drill.js');

const NODES = [
  { id: 't1', nodeKey: 'unit_1_a', label: 'One', parentNodeKey: null, canonicalText: 'frame' },
  { id: 'l1', nodeKey: 'leaf_one', label: 'Leaf', parentNodeKey: 'unit_1_a', canonicalText: 'bruised reed' },
];

const row = (over) => ({
  assistance_level: 'none', outcome: 'pass', created_at: '2026-01-01T00:00:00.000Z', ...over,
});

test('a NULL level reads as a legacy leaf, never as a chunk production', () => {
  // Migration 094's stated convention: NULL means the row predates chunk drilling.
  // Counter-example: `r.level === 'leaf'`, which would silently discard every rep
  // written before 094 and reset the promotion progress of every existing learner.
  const ctx = buildEscalationContext({
    allNodes: NODES,
    repsByNodeId: { l1: [row({ level: null }), row({ level: 'leaf' })] },
    sessionReps: [],
  }, { sessionId: 's' });
  assert.strictEqual(ctx.repsByLeafId.l1.length, 2);
});

test('a movement rep never lands in the LEAF ledger', () => {
  // The reason 094 exists: without the grain split a movement recitation lands
  // looking like a leaf rep and inflates that leaf's retention.
  // Counter-example: passing the ungrouped rows straight through as repsByLeafId.
  const ctx = buildEscalationContext({
    allNodes: NODES,
    repsByNodeId: { t1: [row({ level: 'movement' })], l1: [row({ level: 'leaf' })] },
    sessionReps: [],
  }, { sessionId: 's' });
  assert.strictEqual(ctx.repsByLeafId.t1.length, 0, 'the trunk row is not a leaf rep');
  assert.strictEqual(ctx.movementReps.length, 1);
});

test('session reps come from the scope-keyed read, not the node-keyed one', () => {
  // A session rep is node-less, so it can NEVER appear in repsByNodeId — that map
  // is keyed by node id and its query filters .in('node_id', ids). Migration 094
  // called this out: "#324 certification will need its own reader."
  // Counter-example: deriving sessionReps by filtering repsByNodeId, which yields
  // an empty list forever and freezes the cumulative rung at span 1-2.
  const ctx = buildEscalationContext({
    allNodes: NODES,
    repsByNodeId: {},
    sessionReps: [row({ level: 'session', span_end: 3 })],
  }, { sessionId: 's' });
  assert.strictEqual(ctx.sessionReps.length, 1);
  assert.strictEqual(ctx.sessionReps[0].span_end, 3);
});

test('a missing session read degrades to an empty ledger, never to a crash', () => {
  // An un-migrated or failing read must cost a re-offered span, not the turn.
  // Counter-example: reading ctx.sessionReps.filter(...) with no guard.
  const ctx = buildEscalationContext({ allNodes: NODES, repsByNodeId: {} }, { sessionId: 's' });
  assert.deepStrictEqual(ctx.sessionReps, []);
});

test('the scope id reaches the context, so a session rep can be identified at all', () => {
  // A node-less rep is rejected outright by db.appendFluencyRep without a scopeId.
  // Counter-example: forgetting to thread scope through, which surfaces only at
  // the moment a learner finishes their first whole-session production.
  const ctx = buildEscalationContext(
    { allNodes: NODES, repsByNodeId: {}, sessionReps: [] },
    { projectId: 'proj-42' },
  );
  assert.strictEqual(ctx.scopeId, 'proj-42');
});

test('the ladder is built from ALL nodes, not from the drillable leaf queue', () => {
  // The queue holds drillable LEAVES; the ladder needs the trunks too. Counter-
  // example: passing orderedNodes, which contains no trunks and yields an empty
  // ladder — the drill would then never leave the leaf rung, silently.
  const ctx = buildEscalationContext({
    allNodes: NODES, repsByNodeId: {}, sessionReps: [],
  }, { sessionId: 's' });
  assert.strictEqual(ctx.ladder.length, 1);
  assert.strictEqual(ctx.ladder[0].leaves.length, 1);
});
