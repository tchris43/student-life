// Unit tests for deriveGapfinderTargetAreas — the Gap-Finder scan-size default.
//
// WHY THIS EXISTS. The "How many areas should it scan?" stepper used to default to
// a hardcoded 5 for every material, however big or small. Scott ruled 2026-07-31
// (shared-todo #210) that the count should be DERIVED from what the Decomposer
// already emits rather than guessed, and Taylor picked the derivation on real data
// (feedback_registry.md § Probe Mode, 2026-07-31, "Rule A"):
//
//   scan count = the LONGEST DEPENDENCY CHAIN in principle_hierarchy, clamped 3..8
//
// Rationale for the chain rather than a raw concept count: the chain is the spine
// of the material, and it can't be inflated by a professor pasting in a long
// recall-heavy slide deck. Measured against Taylor's real probes it lands 4-6 on
// nearly everything and 8 on the two outliers.
//
// Run: node --test tests/unit/probe-v2-scan-size.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { deriveGapfinderTargetAreas, GAPFINDER_SCAN_MIN, GAPFINDER_SCAN_MAX } = require('../../lib/probe-v2.js');

// Build a payload from a compact {id: [deps]} map.
function hier(spec) {
  return {
    principle_hierarchy: Object.entries(spec).map(([id, deps]) => ({
      id, label: id, depends_on: deps, kind: 'conceptual',
    })),
  };
}

// ── The rule itself ───────────────────────────────────────────────────

// Counter-example: passes only if the derivation walks the dependency EDGES.
// Code that returned principle_hierarchy.length would give 5, and code that
// returned the max depends_on ARRAY size (a tempting one-liner that never
// recurses) would give 1 — both wrong. The real chain is P1→P2→P3→P4→P5.
test('returns the longest dependency chain, not the node count', () => {
  const payload = hier({ P1: [], P2: ['P1'], P3: ['P2'], P4: ['P3'], P5: ['P4'] });
  assert.equal(deriveGapfinderTargetAreas(payload), 5);
});

// Counter-example: passes only if BRANCHES are compared. Summing the branches
// would give 6; taking the first branch found would give 3.
test('takes the longest branch when the graph forks', () => {
  //  short branch: P1 → P2          (chain 2)
  //  long branch:  P1 → P3 → P4 → P5 (chain 4)
  const payload = hier({ P1: [], P2: ['P1'], P3: ['P1'], P4: ['P3'], P5: ['P4'] });
  assert.equal(deriveGapfinderTargetAreas(payload), 4);
});

// A node whose depends_on names something not in the hierarchy is treated as a
// root rather than crashing or silently dropping the node. The Decomposer is an
// LLM; a dangling id is a live possibility, and losing the node would shorten the
// chain and under-scan the material.
test('an unknown prerequisite id is treated as a root, not a crash', () => {
  const payload = hier({ P1: ['GHOST'], P2: ['P1'], P3: ['P2'], P4: ['P3'] });
  assert.equal(deriveGapfinderTargetAreas(payload), 4);
});

// ── Clamp boundaries (cap-1 / cap / cap+1 on both ends) ───────────────

test('clamps up to the floor when the material is shallow', () => {
  assert.equal(deriveGapfinderTargetAreas(hier({ P1: [] })), GAPFINDER_SCAN_MIN);                    // chain 1
  assert.equal(deriveGapfinderTargetAreas(hier({ P1: [], P2: ['P1'] })), GAPFINDER_SCAN_MIN);        // chain 2
});

test('does not clamp a chain that sits exactly on the floor', () => {
  const payload = hier({ P1: [], P2: ['P1'], P3: ['P2'] });                                          // chain 3
  assert.equal(deriveGapfinderTargetAreas(payload), 3);
  assert.equal(deriveGapfinderTargetAreas(payload), GAPFINDER_SCAN_MIN);
});

test('passes a mid-range chain through untouched', () => {
  const payload = hier({ P1: [], P2: ['P1'], P3: ['P2'], P4: ['P3'], P5: ['P4'], P6: ['P5'] });      // chain 6
  assert.equal(deriveGapfinderTargetAreas(payload), 6);
});

test('does not clamp a chain that sits exactly on the ceiling', () => {
  const spec = { P1: [] };
  for (let i = 2; i <= 8; i += 1) spec[`P${i}`] = [`P${i - 1}`];                                     // chain 8
  assert.equal(deriveGapfinderTargetAreas(hier(spec)), GAPFINDER_SCAN_MAX);
});

// Counter-example: an unclamped implementation returns 12 here. Taylor's two
// real outliers ("try" and "AI Sprints") have chains of 11 and 10 — a scan that
// long stops being a quick scope.
test('clamps down to the ceiling on a very deep material', () => {
  const spec = { P1: [] };
  for (let i = 2; i <= 12; i += 1) spec[`P${i}`] = [`P${i - 1}`];                                    // chain 12
  assert.equal(deriveGapfinderTargetAreas(hier(spec)), GAPFINDER_SCAN_MAX);
});

// ── First-use / malformed input ──────────────────────────────────────
// null (not a clamped number) is the "no opinion" signal — the caller must be able
// to tell "derive says 3" from "derive can't say", because on null it leaves
// probe_config alone rather than writing a floor value it invented.

test('returns null when there is nothing to derive from', () => {
  assert.equal(deriveGapfinderTargetAreas(null), null);
  assert.equal(deriveGapfinderTargetAreas(undefined), null);
  assert.equal(deriveGapfinderTargetAreas({}), null);
  assert.equal(deriveGapfinderTargetAreas({ principle_hierarchy: [] }), null);
  assert.equal(deriveGapfinderTargetAreas({ principle_hierarchy: 'nope' }), null);
});

// ── Cycle safety ─────────────────────────────────────────────────────
// Nothing forbids the Decomposer from emitting A→B→A. A naive recursive walk
// would blow the stack (a 500 on a probe that already cost ~100s of decompose).
// Counter-example: an implementation with no visited-set never returns here.
test('a dependency cycle terminates instead of hanging', () => {
  const payload = hier({ P1: ['P3'], P2: ['P1'], P3: ['P2'] });
  const out = deriveGapfinderTargetAreas(payload);
  assert.ok(out >= GAPFINDER_SCAN_MIN && out <= GAPFINDER_SCAN_MAX, `expected a clamped number, got ${out}`);
});

// A cycle hanging off an otherwise-normal graph must not lose the acyclic part.
test('a cycle beside a real chain still measures the real chain', () => {
  const payload = hier({
    P1: [], P2: ['P1'], P3: ['P2'], P4: ['P3'], P5: ['P4'],   // chain 5
    X1: ['X2'], X2: ['X1'],                                   // cycle
  });
  assert.equal(deriveGapfinderTargetAreas(payload), 5);
});
