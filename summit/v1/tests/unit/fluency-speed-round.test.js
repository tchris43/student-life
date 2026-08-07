// Tests for speed-round item selection (Spec C, TD6). PURE — no DB.
// Pins: draws the NOT-automatic bucket only, turns cued links into items, skips
// links with no cue, respects the caps.
//
// Run: node --test tests/unit/fluency-speed-round.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildSpeedRound, CANONICAL_LINK_KEY } = require('../../lib/fluency-speed-round.js');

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
  assert.deepEqual(items[0], { nodeId: 'n1', nodeKey: 'p1', linkKey: 'L1', cue: 'q1', target: 's1', kind: 'conceptual', source: 'sharp' });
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

test('buildSpeedRound: no nodes / no cued links and no canonical → empty', () => {
  assert.deepEqual(buildSpeedRound([], {}, {}, {}, NOW), []);
  // n1 is not-automatic, its links have no cues, and it carries no canonical → no items
  assert.deepEqual(buildSpeedRound([NODES[0]], { n1: REPS.n1 }, {}, { n1: [{ linkKey: 'L', sharpSentence: 's', cue: null }] }, NOW), []);
});

// ---------------------------------------------------------------------------
// #251 — the CANONICAL fallback. Fluency drill v7.0 retires `sharpen`, so the
// sharp bank stops being written and every newly-built node would otherwise
// produce zero speed items — the round would silently empty out.
// ---------------------------------------------------------------------------

const CANON_NODE = {
  id: 'n1', nodeKey: 'p1', type: 'leaf', label: 'Exile context', canonicalText: 'Babylon dominant, Cyrus rising.',
};

test('buildSpeedRound: a node with no cued sharp link falls back to its canonical', () => {
  const items = buildSpeedRound([CANON_NODE], { n1: REPS.n1 }, {}, {}, NOW);
  assert.deepEqual(items, [{
    nodeId: 'n1',
    nodeKey: 'p1',
    linkKey: CANONICAL_LINK_KEY,
    cue: 'Exile context',
    target: 'Babylon dominant, Cyrus rising.',
    kind: 'conceptual',
    source: 'canonical',
  }]);
  // CE: fails if the fallback is dropped — the exact silent failure #251 exists to
  // prevent, where a v7.0-built node is never speed-tested and its automaticity
  // stays UNKNOWN forever. Also fails if the target leaks the label instead of the
  // canonical, which would score the learner against the question.
});

test('buildSpeedRound: an existing cued sharp link WINS over the canonical', () => {
  const items = buildSpeedRound([CANON_NODE], { n1: REPS.n1 }, {}, { n1: [{ linkKey: 'L1', sharpSentence: 's1', cue: 'q1' }] }, NOW);
  assert.deepEqual(items.map((i) => i.linkKey), ['L1']);
  assert.equal(items[0].target, 's1');
  // CE: fails if the two sources MERGE instead of taking priority — a learner with
  // a sharp bank would then get their own sentence AND the canonical for the same
  // node, double-counting one node's automaticity in a single round.
});

test('buildSpeedRound: canonical fallback needs BOTH a label and a canonical', () => {
  const noLabel = { id: 'n1', nodeKey: 'p1', canonicalText: 'text but no question' };
  const noCanon = { id: 'n1', nodeKey: 'p1', label: 'question but nothing to score' };
  assert.deepEqual(buildSpeedRound([noLabel], { n1: REPS.n1 }, {}, {}, NOW), []);
  assert.deepEqual(buildSpeedRound([noCanon], { n1: REPS.n1 }, {}, {}, NOW), []);
  // CE: fails if either guard is dropped. Without the label guard the learner gets
  // an item with no question; without the canonical guard the target is null/empty
  // — and checkSpeedItem scores an EMPTY target as CORRECT (targetCoverage returns
  // 1 for a token-less target), so every such item would log free automaticity.
});
