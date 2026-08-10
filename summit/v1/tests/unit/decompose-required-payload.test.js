// Unit tests for the REQUIRED decompose_source payload contract (shared-todo #258,
// Taylor ruled "required, not additive" 2026-08-10).
//
// #258 makes the Master-Decomposer the single owner of the decomposition, and the
// payload it emits is now a HARD contract: every conceptual node carries its
// canonical_branch and its leaves, and every leaf carries a leaf_key and a label. A
// Decomposer that emits the old shape fails LOUDLY at the decompose turn instead of
// storing a thin carve that only surfaces as a broken word bank sessions later.
//
// REQUIRED MEANS "REQUIRED IN SCOTT'S CONTRACT" (amended 2026-08-10, after his prompts
// published). Two fields are validated-when-present but NOT required, because his
// published Decomposer does not emit them that way: `links` (emitted as prose inside
// decomposed_source_material) and per-leaf `kind` ("unmarked defaults to conceptual").
// Requiring either rejects a carve his own contract calls correct — which takes project
// creation down. Read his emission spec before adding anything to a required list.
//
// DELIBERATELY scoped to the Decomposer's own payload (validateDecomposePayload), NOT
// to the shared master_gameplan base schema: the base schema still validates legacy
// masters at approve-time promotion, and tightening it there would 409 every project
// decomposed before the cutover. The strictness belongs where Scott's contract is.
//
// Run: node --test tests/unit/decompose-required-payload.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateDecomposePayload,
  checkDependencyCompleteness,
  validateMaster,
} = require('../../lib/master-gameplan-schema.js');

// A payload in the #258 shape: two conceptual nodes, each with a canonical_branch and
// kind-marked leaves, plus one build-layer link between them.
function goodPayload() {
  return {
    decomposition: [
      {
        unit_id: 'p1',
        label: 'Reversal of reputation',
        depends_on: [],
        canonical_branch: {
          label: 'Reversal of reputation',
          canonical_text: 'the boast becomes the indictment',
          reasoning: 'the speaker names his own strength and it is turned against him',
          material_type: 'narrative',
        },
        leaves: [
          { leaf_key: 'p1.boast', label: 'the boast', kind: 'conceptual' },
          { leaf_key: 'p1.nisroch', label: 'Nisroch', kind: 'recall' },
        ],
      },
      {
        unit_id: 'p2',
        label: 'Deliverance',
        depends_on: ['p1'],
        canonical_branch: {
          label: 'Deliverance',
          canonical_text: 'rescue arrives from outside the besieged',
        },
        leaves: [{ leaf_key: 'p2.angel', label: 'the angel', kind: 'conceptual' }],
      },
    ],
    links: [
      { from_unit_id: 'p1', to_unit_id: 'p2', statement: 'the boast is what the deliverance answers' },
    ],
  };
}

test('a full #258 payload validates', () => {
  const r = validateDecomposePayload(goodPayload());
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// REQUIRED node fields — the hard cutover
// ---------------------------------------------------------------------------
// CE: fails if canonical_branch is dropped back out of the strict `required` list
// (which is exactly the pre-#258 shape the Architect used to emit).
test('a node without canonical_branch is rejected', () => {
  const p = goodPayload();
  delete p.decomposition[0].canonical_branch;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
});

// CE: fails if `leaves` becomes optional again — a node with no leaves mints no
// word bank, so the drill silently has nothing to target.
test('a node without leaves is rejected', () => {
  const p = goodPayload();
  delete p.decomposition[1].leaves;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
});

// An EMPTY leaves array is legal — the key must be authored, but a node the
// Decomposer judges to have no drillable sub-items is its call, not a schema error.
test('a node with an empty leaves array is accepted', () => {
  const p = goodPayload();
  p.decomposition[1].leaves = [];
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// Leaf kind — #249/#251 vocabulary; offered, not required
// ---------------------------------------------------------------------------
// `kind` is offered but NOT required, matching Scott's published prompt: "unmarked
// defaults to conceptual" (agent_master_decomposer.md:127). An omitted kind degrades to
// generate-it, which never hands a learning target away.
// CE: fails if 'kind' is put back in the strict required list — that would reject carves
// Scott's own contract calls correct.
test('a leaf without kind is ACCEPTED (Scott: unmarked defaults to conceptual)', () => {
  const p = goodPayload();
  delete p.decomposition[0].leaves[1].kind;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if the retired `reasoned` vocabulary is ever re-aliased into the enum.
test('a leaf with the retired kind "reasoned" is rejected', () => {
  const p = goodPayload();
  p.decomposition[0].leaves[0].kind = 'reasoned';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
});

// ---------------------------------------------------------------------------
// links — the one genuinely new field (#258); offered, not required
// ---------------------------------------------------------------------------
// `links` is NOT required (Taylor ruled 2026-08-10, after Scott published). His
// Decomposer emits the build-layer links as PROSE inside decomposed_source_material;
// the structured call carries only the nodes. Requiring the array here would hard-fail
// every carve against his real prompt.
// CE: fails if 'links' is ever put back in the strict required list — which is exactly
// the break that took project creation down before it was caught. Open question on
// whether structured links are wanted at all: shared-todo #264.
test('a payload with no links key is ACCEPTED (Scott emits links as prose)', () => {
  const p = goodPayload();
  delete p.links;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// Not-required is not the same as not-checked: a links array that IS present still has
// to point at real units. CE: fails if dropping the requirement also dropped the walk.
test('links are still validated when present', () => {
  const p = goodPayload();
  p.links[0].to_unit_id = 'p99';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'link_endpoint_unknown'));
});

// An EMPTY links array is legal: an authored "no links here" must stay distinguishable
// from a Decomposer that does not emit the array at all.
test('an empty links array is accepted', () => {
  const p = goodPayload();
  p.links = [];
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if link endpoints stop being checked against the unit set — a link to a
// unit that does not exist is a dangling build-layer edge nothing downstream can render.
test('a link to a non-existent unit is rejected', () => {
  const p = goodPayload();
  p.links[0].to_unit_id = 'p99';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'link_endpoint_unknown'));
});

// CE: fails if the leaf/unit namespace check is dropped. Scott's rule: a link connects
// conceptual NODES; it is never a leaf and is never drilled.
test('a link whose endpoint is a leaf_key is rejected', () => {
  const p = goodPayload();
  p.links[0].to_unit_id = 'p2.angel';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'link_endpoint_is_leaf'));
});

// CE: fails if self-links are allowed through — a node linked to itself carries no
// build-layer connection and would render as a degenerate edge.
test('a link from a unit to itself is rejected', () => {
  const p = goodPayload();
  p.links[0].to_unit_id = 'p1';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'link_self_reference'));
});

// CE: fails if the link shape stops requiring a statement — an edge with no prose
// says two nodes are connected without saying how, which teaches nothing.
test('a link without a statement is rejected', () => {
  const p = goodPayload();
  delete p.links[0].statement;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
});

// ---------------------------------------------------------------------------
// The pre-existing decomposition-internal invariants still fire through this gate
// ---------------------------------------------------------------------------
test('duplicate leaf_key and unit collision still rejected', () => {
  const p = goodPayload();
  p.decomposition[1].leaves[0].leaf_key = 'p1.boast'; // duplicate across nodes
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'duplicate_leaf_key'));
});

test('a leaf_key colliding with a unit_id is still rejected', () => {
  const p = goodPayload();
  p.decomposition[0].leaves[0].leaf_key = 'p2';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'link_endpoint_is_leaf' || e.code === 'leaf_key_collides_with_unit'));
});

// ---------------------------------------------------------------------------
// Base master schema stays PERMISSIVE (legacy masters must still promote)
// ---------------------------------------------------------------------------
// CE: fails if the #258 strictness is applied to schemas/master_gameplan.json itself,
// which would 409 every project decomposed before the cutover at approve time.
test('a legacy master with bare decomposition units still validates', () => {
  const legacy = {
    scope: 'Legacy project',
    standard_of_mastery: { target: 'conceptual' },
    decomposition: [
      { unit_id: 'u1', label: 'One', depends_on: [] },
      { unit_id: 'u2', label: 'Two', depends_on: ['u1'] },
    ],
    curriculum: [{ session_index: 1, units: ['u1', 'u2'], focus: 'f', rationale: 'r' }],
    decomposed_source_material: 'teaching prose',
  };
  const r = validateMaster(legacy);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if `links` is not carried on the promoted master — the Architect passes
// the Decomposer's link layer through unchanged, so the base schema must accept it.
test('the base master schema accepts a links array', () => {
  const withLinks = {
    scope: 'Linked project',
    standard_of_mastery: { target: 'conceptual' },
    decomposition: [
      { unit_id: 'u1', label: 'One', depends_on: [] },
      { unit_id: 'u2', label: 'Two', depends_on: ['u1'] },
    ],
    links: [{ from_unit_id: 'u1', to_unit_id: 'u2', statement: 'one grounds two' }],
    curriculum: [{ session_index: 1, units: ['u1', 'u2'], focus: 'f', rationale: 'r' }],
    decomposed_source_material: 'teaching prose',
  };
  const r = validateMaster(withLinks);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if link checking is wired ONLY into the decompose gate and not into the
// shared invariant walk — approve reassembles links onto the master, so a bad link
// must not become promotable just by taking the approve path.
test('checkDependencyCompleteness flags a dangling link on a merged master', () => {
  const merged = {
    decomposition: [{ unit_id: 'u1', label: 'One', depends_on: [] }],
    links: [{ from_unit_id: 'u1', to_unit_id: 'nope', statement: 's' }],
    curriculum: [{ session_index: 1, units: ['u1'], focus: 'f', rationale: 'r' }],
  };
  const r = checkDependencyCompleteness(merged);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'link_endpoint_unknown'));
});
