// Tests for speed-round item selection (Spec C, TD6). PURE — no DB.
// Pins: draws the NOT-automatic bucket only, turns cued links into items, skips
// links with no cue, respects the caps.
//
// Run: node --test tests/unit/fluency-speed-round.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildSpeedRound } = require('../../lib/fluency-speed-round.js');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 6, 1);

// n1 → NOT-automatic: one rep just now (retention ≈ 1 ≥ floor), no speed items
//      (automaticity UNKNOWN). This is the bucket the speed round measures.
// n2 → AT-risk: one rep 30 days ago (retention ≈ 0 < floor) — a RETENTION
//      problem, must NOT be selected.
// n3 → DONE: recent rep + a fast/correct speed item (automaticity ≈ 1) — already
//      automatic, must NOT be selected.
const NODES = [
  { id: 'n1', nodeKey: 'p1', type: 'leaf' },
  { id: 'n2', nodeKey: 'p2', type: 'leaf' },
  { id: 'n3', nodeKey: 'p3', type: 'leaf' },
];
const REPS = {
  n1: [{ node_id: 'n1', assistance_level: 'none', outcome: 'pass', created_at: NOW }],
  n2: [{ node_id: 'n2', assistance_level: 'none', outcome: 'pass', created_at: NOW - 30 * DAY }],
  n3: [{ node_id: 'n3', assistance_level: 'none', outcome: 'pass', created_at: NOW }],
};
const SPEED = {
  n3: [{ node_id: 'n3', correct: true, latency_ms: 500, created_at: NOW }],
};
const SHARP = {
  n1: [
    { linkKey: 'L1', sharpSentence: 's1', cue: 'q1' },
    { linkKey: 'L2', sharpSentence: 's2', cue: 'q2' },
    { linkKey: 'L3', sharpSentence: 's3', cue: null }, // no cue → skipped
  ],
  n2: [{ linkKey: 'L1', sharpSentence: 'x', cue: 'qx' }],
  n3: [{ linkKey: 'L1', sharpSentence: 'y', cue: 'qy' }],
};

// CE: selecting AT_RISK or DONE nodes → the round measures the wrong thing
// (a fading node is a retention problem; a done node is already automatic).
test('buildSpeedRound: draws only the not-yet-automatic node', () => {
  const items = buildSpeedRound(NODES, REPS, SPEED, SHARP, NOW);
  assert.deepEqual([...new Set(items.map((i) => i.nodeKey))], ['p1']); // only n1
});

// CE (F10): including a link with no cue → an item with no question.
test('buildSpeedRound: only cued links become items; uncued skipped', () => {
  const items = buildSpeedRound(NODES, REPS, SPEED, SHARP, NOW);
  assert.deepEqual(items.map((i) => i.linkKey), ['L1', 'L2']); // L3 has no cue
  assert.deepEqual(items[0], { nodeId: 'n1', nodeKey: 'p1', linkKey: 'L1', cue: 'q1', target: 's1', kind: 'conceptual' });
});

test('buildSpeedRound: caps items per node', () => {
  const items = buildSpeedRound(NODES, REPS, SPEED, SHARP, NOW, { maxLinksPerNode: 1 });
  assert.equal(items.length, 1);
  assert.equal(items[0].linkKey, 'L1');
});

test('buildSpeedRound: caps nodes drawn', () => {
  // two not-automatic nodes, cap to 1
  const nodes = [{ id: 'a', nodeKey: 'a' }, { id: 'b', nodeKey: 'b' }];
  const reps = {
    a: [{ node_id: 'a', assistance_level: 'none', outcome: 'pass', created_at: NOW }],
    b: [{ node_id: 'b', assistance_level: 'none', outcome: 'pass', created_at: NOW }],
  };
  const sharp = { a: [{ linkKey: 'L', sharpSentence: 's', cue: 'q' }], b: [{ linkKey: 'L', sharpSentence: 's', cue: 'q' }] };
  const items = buildSpeedRound(nodes, reps, {}, sharp, NOW, { maxNodes: 1 });
  assert.equal([...new Set(items.map((i) => i.nodeKey))].length, 1);
});

test('buildSpeedRound: no nodes / no cued links → empty', () => {
  assert.deepEqual(buildSpeedRound([], {}, {}, {}, NOW), []);
  // n1 is not-automatic but its links have no cues → no items
  assert.deepEqual(buildSpeedRound([NODES[0]], { n1: REPS.n1 }, {}, { n1: [{ linkKey: 'L', sharpSentence: 's', cue: null }] }, NOW), []);
});
