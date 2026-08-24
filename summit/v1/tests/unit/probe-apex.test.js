// probe-apex — the funnel's SAFE half: where should the scan OPEN?
//
// Specs drafted by Claude from notes/specs/gap_finder_funnel_plan.md §4 and
// notes/specs/gap_finder_intent_spec.md's funnel section. Taylor reviews, prunes,
// or extends — per CLAUDE.md's TDD division of labour, test specs on load-bearing
// code are his to rule on, not mine to pick silently.
//
// WHAT IS BEING PINNED. A dependency map is not a list, and the scan currently
// opens wherever the model lands. The funnel says open at the APEX of each
// cluster — the concept nothing else depends on — because a learner who has the
// apex has implied everything under it. This module answers only "where do we
// open, and in what order", and deliberately does NOT infer anything about
// concepts that were never probed: that is the half whose threshold the data does
// not support yet (78% at 70, 13 pairs at 80 — see the plan doc §3).
//
// The real maps this was checked against, read from the live DB 2026-08-24 and
// run through analyzeMap: DFS with Memoization (13 concepts, 5 apexes, best reach
// 8), AI building (24, 7, 13), Interview Prep (31, 15, best reach only 5), Maze
// (11, 5, 6), Monopolies (10, 3, 7), UI (21, 10, 6), Economics (18, 7, 5).
// Interview Prep is NOT a set of independent families as earlier notes assumed —
// it is one cluster fanning into fifteen shallow tops.

'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const apex = require('../../lib/probe-apex.js');

// A three-rung ladder: base <- recursive <- unwind. `depends_on` names
// PREREQUISITES, so `unwind` is the apex — nothing depends on it.
const LADDER = {
  principle_hierarchy: [
    { id: 'base', label: 'The base case', depends_on: [] },
    { id: 'rec', label: 'The recursive case', depends_on: ['base'] },
    { id: 'unwind', label: 'The unwind', depends_on: ['rec'] },
  ],
};

// Two independent families, each two deep — two clusters, two apexes. Kept as a
// fixture for the cluster arithmetic, NOT as a model of a real material (see the
// fan test below for that).
const TWO_FAMILIES = {
  principle_hierarchy: [
    { id: 'a1', label: 'Sliding window', depends_on: [] },
    { id: 'a2', label: 'Window invariants', depends_on: ['a1'] },
    { id: 'b1', label: 'Topological sort', depends_on: [] },
    { id: 'b2', label: 'Cycle detection', depends_on: ['b1'] },
  ],
};

// ── clusters + apexes ────────────────────────────────────────────────

test('a ladder has ONE cluster and ONE apex — the concept nothing depends on', () => {
  const out = apex.analyzeMap(LADDER);
  assert.strictEqual(out.clusters.length, 1);
  assert.deepStrictEqual(out.apexes.map((a) => a.id), ['unwind']);
});

test('the apex carries its label, so the scan config can name it', () => {
  const out = apex.analyzeMap(LADDER);
  assert.strictEqual(out.apexes[0].label, 'The unwind');
});

test('two independent families give two clusters and two apexes', () => {
  const out = apex.analyzeMap(TWO_FAMILIES);
  assert.strictEqual(out.clusters.length, 2);
  assert.deepStrictEqual(out.apexes.map((a) => a.id).sort(), ['a2', 'b2']);
});

// REACH is the whole point of the funnel: it is how many concepts an apex would
// speak for. It is reported so a caller can spend a short scan where it buys the
// most — NOT so anything gets marked understood.
test('reach counts the concepts beneath an apex, not including itself', () => {
  const out = apex.analyzeMap(LADDER);
  assert.strictEqual(out.apexes[0].reach, 2);        // base + rec
});

test('apexes come back ranked by reach, deepest leverage first', () => {
  const map = {
    principle_hierarchy: [
      { id: 'x1', label: 'x1', depends_on: [] },
      { id: 'x2', label: 'x2', depends_on: ['x1'] },
      { id: 'x3', label: 'x3', depends_on: ['x2'] },   // reach 2
      { id: 'y1', label: 'y1', depends_on: [] },
      { id: 'y2', label: 'y2', depends_on: ['y1'] },   // reach 1
    ],
  };
  assert.deepStrictEqual(apex.analyzeMap(map).apexes.map((a) => a.id), ['x3', 'y2']);
});

// A cluster can top out in more than one place — two problems that share a
// prerequisite. Both are apexes; neither may be dropped, because dropping one
// leaves a branch of the cluster with no way in.
test('a cluster with two tops reports BOTH apexes', () => {
  const map = {
    principle_hierarchy: [
      { id: 'root', label: 'root', depends_on: [] },
      { id: 'l', label: 'left', depends_on: ['root'] },
      { id: 'r', label: 'right', depends_on: ['root'] },
    ],
  };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.clusters.length, 1);
  assert.deepStrictEqual(out.apexes.map((a) => a.id).sort(), ['l', 'r']);
});

// ── shape: the read that tells us whether a short scan can cover a map ──

test('shape: a chain of concepts reads as a ladder', () => {
  assert.strictEqual(apex.analyzeMap(LADDER).shape, 'ladder');
});

// REPLACES an earlier test that built six DISCONNECTED families and expected a
// 'star'. Running this over the seven live materials showed that shape never
// occurs: every real map is one cluster (Economics has two). The hard map,
// Interview Prep, is one root fanning into fifteen shallow tops — so that is what
// the fixture models, and 'fan' is what it is called.
test('shape: one root fanning into many shallow tops reads as a fan', () => {
  const map = {
    principle_hierarchy: [
      { id: 'root', label: 'root', depends_on: [] },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: 't' + i, label: 'top ' + i, depends_on: ['root'],
      })),
    ],
  };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.clusters.length, 1);       // NOT disconnected
  assert.strictEqual(out.apexes.length, 8);
  assert.strictEqual(out.maxReach, 1);              // no top speaks for anything
  assert.strictEqual(out.shape, 'fan');
});

// The discriminator is REACH, not tidiness: a map with one deep spine is a ladder
// even when it also sprouts shallow tops. DFS is this case in real life — 5 apexes,
// but the best of them reaches 8 of 13 concepts.
test('shape: a deep spine with a few shallow tops is still a ladder', () => {
  const map = {
    principle_hierarchy: [
      { id: 'a', label: 'a', depends_on: [] },
      { id: 'b', label: 'b', depends_on: ['a'] },
      { id: 'c', label: 'c', depends_on: ['b'] },
      { id: 'd', label: 'd', depends_on: ['c'] },   // reach 3 of 5
      { id: 'e', label: 'e', depends_on: ['a'] },   // reach 1
    ],
  };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.maxReach, 3);
  assert.strictEqual(out.shape, 'ladder');
});

test('meanReach averages across apexes, so one deep top cannot hide the rest', () => {
  const map = {
    principle_hierarchy: [
      { id: 'a', label: 'a', depends_on: [] },
      { id: 'b', label: 'b', depends_on: ['a'] },
      { id: 'c', label: 'c', depends_on: ['b'] },   // apex, reach 2
      { id: 'z', label: 'z', depends_on: [] },      // apex, reach 0 — its own cluster
    ],
  };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.maxReach, 2);
  assert.strictEqual(out.meanReach, 1);             // (2 + 0) / 2
});

// ── the maps a model actually produces ───────────────────────────────

test('a dangling depends_on reference is dropped, not treated as a concept', () => {
  const map = {
    principle_hierarchy: [
      { id: 'a', label: 'a', depends_on: ['ghost'] },   // 'ghost' is not in the map
      { id: 'b', label: 'b', depends_on: ['a'] },
    ],
  };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.conceptCount, 2);
  assert.deepStrictEqual(out.apexes.map((a) => a.id), ['b']);
});

// A CYCLE means no node has zero dependents, so the obvious implementation
// returns NO apex and the scan gets no opening at all — silently, on a map that
// looks fine. The fallback must still name somewhere to start.
test('a cycle still yields an apex rather than an empty list', () => {
  const map = {
    principle_hierarchy: [
      { id: 'a', label: 'a', depends_on: ['c'] },
      { id: 'b', label: 'b', depends_on: ['a'] },
      { id: 'c', label: 'c', depends_on: ['b'] },
    ],
  };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.apexes.length > 0, true);
  assert.strictEqual(out.hasCycle, true);
});

test('a self-dependency does not make a concept its own prerequisite', () => {
  const map = { principle_hierarchy: [{ id: 'a', label: 'a', depends_on: ['a'] }] };
  const out = apex.analyzeMap(map);
  assert.strictEqual(out.hasCycle, false);
  assert.deepStrictEqual(out.apexes.map((a) => a.id), ['a']);
});

test('a duplicated edge does not inflate reach', () => {
  const map = {
    principle_hierarchy: [
      { id: 'a', label: 'a', depends_on: [] },
      { id: 'b', label: 'b', depends_on: ['a', 'a'] },
    ],
  };
  assert.strictEqual(apex.analyzeMap(map).apexes[0].reach, 1);
});

// ── first use / malformed input ──────────────────────────────────────

test('an empty or missing hierarchy returns an empty analysis, never a throw', () => {
  for (const bad of [null, undefined, {}, { principle_hierarchy: [] }, { principle_hierarchy: 'nope' }]) {
    const out = apex.analyzeMap(bad);
    assert.strictEqual(out.conceptCount, 0);
    assert.deepStrictEqual(out.apexes, []);
    assert.deepStrictEqual(out.clusters, []);
    assert.strictEqual(out.shape, 'unknown');
  }
});

test('a half-formed concept row is dropped rather than rendered as a blank step', () => {
  const map = {
    principle_hierarchy: [
      { id: 'a', label: 'a', depends_on: [] },
      { id: '', label: 'no id' },
      { label: 'no id at all' },
      { id: 'c' },                       // no label
      null,
    ],
  };
  assert.strictEqual(apex.analyzeMap(map).conceptCount, 1);
});

// ── THE PRIVACY LINE (same rule as lib/probe-spine.js) ───────────────
// probe_payload is the answer key. This module's output reaches a PROMPT and may
// reach a browser, so it is an ALLOWLIST: id, label, and the derived counts.
// Nothing else. A denylist leaks by default the day the Decomposer emits a new
// field, and nothing fails loudly when it does.
test('no field beyond id and label escapes the analysis', () => {
  const map = {
    principle_hierarchy: [
      {
        id: 'a', label: 'a', depends_on: [],
        bridge_value: 'THE HAND-OVER PREMISE', answer: '42', rubric: 'secret',
      },
    ],
  };
  const json = JSON.stringify(apex.analyzeMap(map));
  assert.strictEqual(json.includes('THE HAND-OVER PREMISE'), false);
  assert.strictEqual(json.includes('bridge_value'), false);
  assert.strictEqual(json.includes('rubric'), false);
  assert.strictEqual(json.includes('42'), false);
});
