// Unit tests for lib/master-gameplan-schema.js — the master_gameplan contract
// validator (Scott's master_builder_technical_scope §3, locked 2026-07-03).
//
// Covers both layers: Ajv structural shape + the dependency-completeness
// invariant (referential integrity + session ordering).
//
// Run: node --test tests/unit/master-gameplan-schema.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateMasterShape,
  checkDependencyCompleteness,
  validateMaster,
  validateMasterProposal,
  validateMasterProposalNoDecomp,
  validateDecompositionIntegrity,
  validateMasterForPromotion,
} = require('../../lib/master-gameplan-schema.js');

// A well-formed, dependency-complete master: p2 depends on p1 (same session 1),
// p4 depends on p3 (p3 in session 1, p4 in session 2 — earlier session).
function goodMaster() {
  return {
    scope: 'Intro microeconomics — supply, demand, elasticity',
    standard_of_mastery: {
      target: 'conceptual',
      mastery_unit: 'mechanisms',
      done_looks_like: 'can derive the elasticity→revenue link unaided',
      depth: 'through price elasticity of demand',
    },
    decomposition: [
      { unit_id: 'p1', label: 'Supply', depends_on: [] },
      { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] },
      { unit_id: 'p3', label: 'Equilibrium', depends_on: ['p1', 'p2'] },
      { unit_id: 'p4', label: 'Elasticity', depends_on: ['p3'] },
    ],
    curriculum: [
      { session_index: 1, units: ['p1', 'p2', 'p3'], focus: 'the market', rationale: 'foundation' },
      { session_index: 2, units: ['p4'], focus: 'elasticity', rationale: 'depends on p3' },
    ],
    decomposed_source_material: 'Supply slopes up; demand slopes down; equilibrium at intersection; elasticity = %ΔQ/%ΔP.',
    completion: { model: 'fixed-arc', criteria: 'done when session_index > curriculum.length' },
  };
}

// ---- Shape (Ajv) layer -------------------------------------------------

// Counter-example: fails if the schema stopped requiring the load-bearing
// fields, letting a shapeless master through to the invariant check.
test('validateMasterShape: a well-formed master passes', () => {
  assert.equal(validateMasterShape(goodMaster()).valid, true);
});

// Counter-example: fails if decomposed_source_material became optional — the
// exact regression agent2.md:165 warns about (A3 with no material to teach).
test('validateMasterShape: empty decomposed_source_material is rejected', () => {
  const m = goodMaster();
  m.decomposed_source_material = '';
  assert.equal(validateMasterShape(m).valid, false);
});

// todo #158 build order: the schema stays `required` until the decompose turn +
// approve/PUT swap to validateMasterForPromotion land ATOMICALLY (relaxing it alone
// lets the Architect omit the prose while approve still promotes on validateMaster).
// So for the foundation batch, missing prose is STILL rejected at shape. The promotion
// gate below is the parallel enforcement that the atomic batch will lean on.
test('validateMasterShape: missing decomposed_source_material is rejected', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  assert.equal(validateMasterShape(m).valid, false);
});

// Counter-example: fails if `curriculum` minItems dropped, allowing a
// zero-session arc (nothing for the Phase-0 gate to count).
test('validateMasterShape: empty curriculum array is rejected', () => {
  const m = goodMaster();
  m.curriculum = [];
  assert.equal(validateMasterShape(m).valid, false);
});

test('validateMasterShape: a decomposition item missing depends_on is rejected', () => {
  const m = goodMaster();
  delete m.decomposition[0].depends_on;
  assert.equal(validateMasterShape(m).valid, false);
});

// ---- Dependency-completeness invariant --------------------------------

test('checkDependencyCompleteness: the good master is fully valid, no warnings', () => {
  const r = checkDependencyCompleteness(goodMaster());
  assert.equal(r.valid, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

// Same-session dependency must be allowed (p2 depends on p1, both taught in
// session 1). Counter-example: fails if the check required deps in a strictly
// earlier session — that would reject every multi-unit session.
test('same-session dependency is allowed', () => {
  const m = goodMaster();
  // p1 and p2 already share session 1; assert that specific pairing is fine.
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, true);
});

// The core ordering bug: a unit taught before its dependency (dep in a LATER
// session). Counter-example: fails if ordering weren't enforced — the wander.
test('dependency sequenced AFTER its dependent → error', () => {
  const m = goodMaster();
  // Move p4 (depends on p3) to session 1, and p3 to session 2 → p4 before p3.
  m.curriculum = [
    { session_index: 1, units: ['p1', 'p2', 'p4'] },
    { session_index: 2, units: ['p3'] },
  ];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'dependency_sequenced_after' && e.unit_id === 'p4'));
});

// Referential integrity: curriculum names a unit with no decomposition entry.
test('curriculum unit not in decomposition → error', () => {
  const m = goodMaster();
  m.curriculum[1].units = ['p4', 'p99'];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'curriculum_unit_not_in_decomposition' && e.unit_id === 'p99'));
});

// depends_on references a non-existent unit.
test('unknown depends_on reference → error', () => {
  const m = goodMaster();
  m.decomposition[3].depends_on = ['p3', 'ghost'];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'unknown_dependency' && e.missing === 'ghost'));
});

// Duplicate unit_id in decomposition.
test('duplicate unit_id → error', () => {
  const m = goodMaster();
  m.decomposition.push({ unit_id: 'p1', label: 'Supply (dupe)', depends_on: [] });
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'duplicate_unit_id' && e.unit_id === 'p1'));
});

// Orphan unit: in decomposition but never taught → HARD error (Taylor
// 2026-07-03, Scott's dependency-complete rule).
// Counter-example: fails if orphans were downgraded to warnings (would let a
// "complete" project leave a decomposed principle untaught).
test('orphan decomposition unit → error, invalid', () => {
  const m = goodMaster();
  m.decomposition.push({ unit_id: 'p5', label: 'Never taught', depends_on: [] });
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'orphan_unit' && e.unit_id === 'p5'));
});

// Curriculum sort is defensive — out-of-order session_index still validates
// against the real teaching order, not array order.
test('out-of-order session_index array still validated by real order', () => {
  const m = goodMaster();
  m.curriculum = [
    { session_index: 2, units: ['p4'] },
    { session_index: 1, units: ['p1', 'p2', 'p3'] },
  ];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, true, 'p4 depends on p3; real order (1 then 2) satisfies it despite array order');
});

// ---- Elected skip (2026-07-24, elected_skip_ruling_2026-07-24.md) ------
// A learner may elect to skip a unit the diagnostic proved they already own.
// Such a unit carries status 'verified'/'skipped', is taught in NO session, and
// its foundation is treated as already-built: exempt from the orphan check, and
// counting as satisfied for any dependent. Scott's ruling; the mark lives on the
// decomposition unit (Taylor 2026-07-25).

// A skipped unit taught in zero sessions is NOT an orphan.
// CE: fails if the orphan check didn't exempt skip-marked units (reverts to the
// pre-ruling "every unit must be taught" and rejects the learner's election).
test('elected skip: a skipped unit taught nowhere is NOT an orphan', () => {
  const m = goodMaster();
  // p4 depends on p3; mark p3 skipped and drop it from the curriculum entirely.
  m.decomposition[2].status = 'skipped'; // p3
  m.curriculum = [
    { session_index: 1, units: ['p1', 'p2'] },
    { session_index: 2, units: ['p4'] }, // p4 depends on skipped p3
  ];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, true, 'skipped p3 need not be taught, and satisfies p4');
  assert.deepEqual(r.errors, []);
});

// A dependent of a skipped unit reads the dependency as satisfied even though
// the skipped unit is sequenced in no session.
// CE: fails if skip-marked units weren't seeded into `cumulative` before the walk
// → p4 would raise dependency_sequenced_after for the never-taught p3.
test('elected skip: a skipped dependency counts as satisfied for dependents', () => {
  const m = goodMaster();
  m.decomposition[2].status = 'skipped'; // p3
  m.curriculum = [
    { session_index: 1, units: ['p1', 'p2'] },
    { session_index: 2, units: ['p4'] },
  ];
  const r = checkDependencyCompleteness(m);
  assert.ok(
    !r.errors.some((e) => e.code === 'dependency_sequenced_after'),
    'skipped p3 satisfies p4 without being taught'
  );
});

// 'verified' behaves identically to 'skipped' (both = foundation built elsewhere).
// CE: fails if only the literal 'skipped' were exempted and 'verified' still orphaned.
test('elected skip: verified mark is orphan-exempt like skipped', () => {
  const m = goodMaster();
  m.decomposition[2].status = 'verified'; // p3
  m.curriculum = [
    { session_index: 1, units: ['p1', 'p2'] },
    { session_index: 2, units: ['p4'] },
  ];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, true);
});

// NEGATIVE control: an UNmarked unit taught nowhere is STILL an orphan — the skip
// exemption must not fire on absence of a status.
// CE: fails if the exemption over-triggered (treated missing status as skip),
// which would silently let the Architect drop any unit by omission (skip-by-neglect,
// which the ruling still absolutely bans).
test('elected skip: an UNmarked unit taught nowhere is still an orphan', () => {
  const m = goodMaster();
  m.decomposition.push({ unit_id: 'p5', label: 'Never taught, unmarked', depends_on: [] });
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'orphan_unit' && e.unit_id === 'p5'));
});

// Schema layer: a decomposition unit may carry status 'verified'/'skipped'.
// CE: fails if the schema rejected the additive optional field.
test('elected skip: status verified/skipped passes the shape layer', () => {
  const m = goodMaster();
  m.decomposition[2].status = 'skipped';
  assert.equal(validateMasterShape(m).valid, true);
});

// Schema layer: an out-of-set status value is rejected by the enum.
// CE: fails if status were left unconstrained (any string), letting a typo'd or
// invented mark ride into production as if it were a valid election.
test('elected skip: an out-of-set status value is rejected at shape', () => {
  const m = goodMaster();
  m.decomposition[2].status = 'maybe';
  assert.equal(validateMasterShape(m).valid, false);
});

// ---- Leaf-key integrity (Fluency word bank, 2026-07-17) ----------------

// A master carrying canonical_branch + leaves must still validate — the fields
// are additive/optional, so a normal good master with them passes both layers.
// CE: fails if the schema rejected the new fields, or the leaf checks flagged a
// well-formed leaf set.
test('leaves: a master with canonical_branch + unique leaves is valid', () => {
  const m = goodMaster();
  m.decomposition[0].canonical_branch = { label: 'Supply', canonical_text: 'quantity offered rises with price', reasoning: 'sellers gain' };
  m.decomposition[0].leaves = [
    { leaf_key: 'p1.l1', label: 'ceteris paribus', canonical_text: 'all else equal' },
    { leaf_key: 'p1.l2', label: 'quantity supplied', canonical_text: 'amount offered at a price' },
  ];
  const r = validateMaster(m);
  assert.equal(r.valid, true, `expected valid, got ${JSON.stringify(r.errors)}`);
});

// A duplicate leaf_key would collide on the (scope_id, node_key) UNIQUE when the
// word bank is written → silent corruption. CE: remove the duplicate_leaf_key
// check → two leaves with the same key pass and clobber each other at write.
test('leaves: duplicate leaf_key → duplicate_leaf_key error', () => {
  const m = goodMaster();
  m.decomposition[0].leaves = [{ leaf_key: 'x', label: 'a' }];
  m.decomposition[1].leaves = [{ leaf_key: 'x', label: 'b' }];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'duplicate_leaf_key' && e.leaf_key === 'x'));
});

// A leaf_key equal to a unit_id shares the node_key namespace → same collision.
// CE: remove the collision check → the leaf and the branch fight over one row.
test('leaves: leaf_key colliding with a unit_id → leaf_key_collides_with_unit error', () => {
  const m = goodMaster();
  m.decomposition[0].leaves = [{ leaf_key: 'p2', label: 'collides with unit p2' }];
  const r = checkDependencyCompleteness(m);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'leaf_key_collides_with_unit' && e.leaf_key === 'p2'));
});

// ---- leaf INPUT mark (#195 item 6, 2026-07-28) -------------------------

// The INPUT mark: a leaf the Decomposer flags as a non-derivable prerequisite
// (hand it freely, never make the learner mine it). Additive boolean, optional.
// CE: fails if `input` weren't registered on the leaf schema — then a true master
// carrying it would be rejected (leaf items are additionalProperties:true, so it
// would actually PASS as an unknown; this test pins that a boolean value is legal
// under the DECLARED property, i.e. the type is enforced).
test('leaf INPUT: a leaf with input:true is valid', () => {
  const m = goodMaster();
  m.decomposition[0].leaves = [
    { leaf_key: 'p1.l1', label: 'ceteris paribus', input: true },
    { leaf_key: 'p1.l2', label: 'quantity supplied' },
  ];
  const r = validateMaster(m);
  assert.equal(r.valid, true, `expected valid, got ${JSON.stringify(r.errors)}`);
});

// Absent input = derived-as-usual (today's behavior). CE: fails if `input` were
// ever added to the leaf `required` set.
test('leaf INPUT: a leaf WITHOUT input is valid (optional, absent = derive)', () => {
  const m = goodMaster();
  m.decomposition[0].leaves = [{ leaf_key: 'p1.l1', label: 'ceteris paribus' }];
  assert.equal(validateMaster(m).valid, true);
});

// Type guard — input is a boolean, not a string/enum. CE: fails if the
// `type: boolean` constraint were dropped (e.g. left as a free additional prop).
test('leaf INPUT: input as a non-boolean → invalid', () => {
  const m = goodMaster();
  m.decomposition[0].leaves = [{ leaf_key: 'p1.l1', label: 'ceteris paribus', input: 'yes' }];
  assert.equal(validateMaster(m).valid, false);
});

// ---- canonical_branch material_type (shared-todo #144, 2026-07-17) -----

// material_type is enum-validated when present. Both legal values pass.
// CE: fails if the enum were dropped/mistyped and a valid value stopped passing.
test('material_type: principle and narrative both validate', () => {
  for (const mt of ['principle', 'narrative']) {
    const m = goodMaster();
    m.decomposition[0].canonical_branch = { label: 'Supply', canonical_text: 'x', material_type: mt };
    assert.equal(validateMasterShape(m).valid, true, `${mt} should pass`);
  }
});

// A value outside the enum is rejected at shape time. CE: fails if material_type
// were left as a free-form string — 'story' (or any typo) would slip through and
// the drill's cue-direction switch would get an unknown value.
test('material_type: a value outside the enum is rejected', () => {
  const m = goodMaster();
  m.decomposition[0].canonical_branch = { label: 'Supply', canonical_text: 'x', material_type: 'story' };
  assert.equal(validateMasterShape(m).valid, false);
});

// material_type is NOT required — a canonical_branch without it still validates
// (Taylor 2026-07-17: additive/optional, drill defaults null→principle at read).
// CE: fails if material_type were added to canonical_branch.required.
test('material_type: absent is allowed (not required)', () => {
  const m = goodMaster();
  m.decomposition[0].canonical_branch = { label: 'Supply', canonical_text: 'x' };
  assert.equal(validateMasterShape(m).valid, true);
});

// ---- Combined gate ----------------------------------------------------

test('validateMaster: good master → valid, stage ok', () => {
  const r = validateMaster(goodMaster());
  assert.equal(r.valid, true);
  assert.equal(r.stage, 'ok');
});

// Shape failure short-circuits before the invariant check. (Uses `scope`, which
// is still required — decomposed_source_material became optional at proposal, #158.)
test('validateMaster: shape failure short-circuits with stage=shape', () => {
  const m = goodMaster();
  delete m.scope;
  const r = validateMaster(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'shape');
});

// ---- Promotion gate (todo #158) ---------------------------------------
// validateMasterForPromotion runs at approve, AFTER the stored decompose prose is
// reassembled into the master. It requires the prose non-empty (A3 breaks without it).

test('validateMasterForPromotion: reassembled master WITH prose passes', () => {
  assert.equal(validateMasterForPromotion(goodMaster()).valid, true);
});

// F2: decompose never completed → prose missing at approve → 409 promotion, NOT a
// promoted-but-broken master. Counter-example: fails if the promotion check stopped
// requiring the prose (a proposal would promote with no teaching text).
test('validateMasterForPromotion: master MISSING prose → invalid, stage=promotion (F2)', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  const r = validateMasterForPromotion(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'promotion');
  assert.equal(r.errors[0].code, 'missing_decomposed_source');
});

test('validateMasterForPromotion: whitespace-only prose → invalid, stage=promotion', () => {
  const m = goodMaster();
  m.decomposed_source_material = '   ';
  const r = validateMasterForPromotion(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'promotion');
});

// F2 (the shape approve actually produces): approve reassembles
// `{...draft, decomposed_source_material: prose}` where a missing prose is `null`.
// The prose check runs BEFORE validateMaster precisely so `null` returns
// stage:'promotion' (the "still finalizing" signal) instead of Ajv rejecting it as
// stage:'shape' (a null on a `type:string` prop) and hiding the real reason.
// Counter-example: fails if the prose check is moved back after validateMaster.
test('validateMasterForPromotion: null prose (approve merge with no stored prose) → stage=promotion, not shape', () => {
  const m = goodMaster();
  m.decomposed_source_material = null;
  const r = validateMasterForPromotion(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'promotion');
  assert.equal(r.errors[0].code, 'missing_decomposed_source');
});

// A dependency failure surfaces with stage=dependency: the prose check passes (this
// master HAS prose), then validateMaster runs and catches the mis-sequence — the
// promotion gate doesn't mask a broken arc behind the prose check.
test('validateMasterForPromotion: dependency-broken master (with prose) → stage=dependency', () => {
  const m = goodMaster();
  m.curriculum = [
    { session_index: 1, units: ['p4'] },
    { session_index: 2, units: ['p1', 'p2', 'p3'] },
  ];
  const r = validateMasterForPromotion(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'dependency');
});

// ---- Proposal gate (todo #158, DECOMPOSE_SPLIT_ENABLED) ---------------
// validateMasterProposal validates a flag-on propose_curriculum draft, which
// legitimately has NO decomposed_source_material (it comes from the decompose turn).
// Same as validateMaster minus that one requirement; dependency-completeness still runs.

test('validateMasterProposal: draft WITHOUT prose → valid (prose not required at proposal)', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  const r = validateMasterProposal(m);
  assert.equal(r.valid, true);
  assert.equal(r.stage, 'ok');
});

test('validateMasterProposal: draft WITH prose → still valid', () => {
  assert.equal(validateMasterProposal(goodMaster()).valid, true);
});

// The one requirement is relaxed, NOT the dependency invariant — a mis-sequenced
// proposal is still rejected. Counter-example: fails if validateMasterProposal skipped
// checkDependencyCompleteness.
test('validateMasterProposal: mis-sequenced draft (no prose) → stage=dependency', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  m.curriculum = [
    { session_index: 1, units: ['p4'] },
    { session_index: 2, units: ['p1', 'p2', 'p3'] },
  ];
  const r = validateMasterProposal(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'dependency');
});

// A still-required field (curriculum) missing → shape failure, even at proposal.
test('validateMasterProposal: missing curriculum → stage=shape', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  delete m.curriculum;
  const r = validateMasterProposal(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'shape');
});

// -------------------------------------------------------------------
// validateMasterProposalNoDecomp — OPTION A (#195 item 5) propose gate.
// The flag-on propose draft carries NEITHER prose NOR decomposition (the Decomposer
// owns the decomposition). SHAPE-ONLY: dependency-completeness CANNOT run (no
// decomposition to check curriculum against) — it moves to approve on the merged whole.
// -------------------------------------------------------------------

test('validateMasterProposalNoDecomp: draft without prose AND without decomposition → valid', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  delete m.decomposition;
  const r = validateMasterProposalNoDecomp(m);
  assert.equal(r.valid, true);
  assert.equal(r.stage, 'ok');
});

// THE KEY DIFFERENCE from validateMasterProposal: with no decomposition present, a
// mis-sequenced curriculum is NOT caught here — that check moved to approve. This test
// documents that deliberate move (the counter-example is that it would be 'dependency'
// under the old validator, which needs decomposition).
test('validateMasterProposalNoDecomp: mis-sequenced curriculum but NO decomposition → still valid (dep-check deferred to approve)', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  delete m.decomposition;
  m.curriculum = [
    { session_index: 1, units: ['p4'] },
    { session_index: 2, units: ['p1', 'p2', 'p3'] },
  ];
  const r = validateMasterProposalNoDecomp(m);
  assert.equal(r.valid, true, 'no decomposition to sequence against → dependency-completeness runs at approve, not here');
});

// A still-required field (curriculum) missing → shape failure.
test('validateMasterProposalNoDecomp: missing curriculum → stage=shape', () => {
  const m = goodMaster();
  delete m.decomposed_source_material;
  delete m.decomposition;
  delete m.curriculum;
  const r = validateMasterProposalNoDecomp(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'shape');
});

// -------------------------------------------------------------------
// validateDecompositionIntegrity — #195 item 9 decompose-turn gate.
// Decomposition-INTERNAL invariants ONLY (checkable without a curriculum). Curriculum-
// dependent errors (orphan, sequenced-after, unit-not-in-decomposition) must NOT fire here.
// -------------------------------------------------------------------

test('validateDecompositionIntegrity: a clean decomposition (no curriculum) → valid', () => {
  const r = validateDecompositionIntegrity(goodMaster().decomposition);
  assert.equal(r.valid, true);
  assert.deepEqual(r.errors, []);
});

// THE KEY SCOPE TEST: every unit is an orphan with no curriculum, but that is a
// curriculum-dependent error and must be FILTERED OUT — else the Decomposer could never
// produce a storable decomposition.
test('validateDecompositionIntegrity: does NOT flag orphans / curriculum-sequencing (no curriculum present)', () => {
  const r = validateDecompositionIntegrity(goodMaster().decomposition);
  assert.equal(r.valid, true, 'orphan_unit + sequencing checks are the Architect\'s job at approve, not the decompose gate');
});

test('validateDecompositionIntegrity: duplicate unit_id → invalid', () => {
  const d = goodMaster().decomposition;
  d.push({ unit_id: 'p1', label: 'dupe', depends_on: [] });
  const r = validateDecompositionIntegrity(d);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'duplicate_unit_id'));
});

test('validateDecompositionIntegrity: depends_on references a non-existent unit → invalid', () => {
  const d = goodMaster().decomposition;
  d[1].depends_on = ['ghost'];
  const r = validateDecompositionIntegrity(d);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'unknown_dependency' && e.missing === 'ghost'));
});

test('validateDecompositionIntegrity: leaf_key colliding with a unit_id → invalid', () => {
  const d = goodMaster().decomposition;
  d[0].leaves = [{ leaf_key: 'p2', label: 'collides with unit p2' }];
  const r = validateDecompositionIntegrity(d);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'leaf_key_collides_with_unit'));
});

test('validateDecompositionIntegrity: empty / non-array → valid (nothing internal to break; presence is guarded upstream)', () => {
  assert.equal(validateDecompositionIntegrity([]).valid, true);
  assert.equal(validateDecompositionIntegrity(null).valid, true);
});

// SHAPE gap (intent-check 2026-07-28): the forced decompose tool does NOT server-validate
// its output, so a SHAPE-invalid decomposition can arrive. It must be REJECTED here, not
// silently stored (checkDependencyCompleteness alone skips malformed items → would pass).
test('validateDecompositionIntegrity: item missing required label → invalid (shape)', () => {
  const r = validateDecompositionIntegrity([{ unit_id: 'p1', depends_on: [] }]); // no label
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'decomposition_shape'));
});

test('validateDecompositionIntegrity: depends_on not an array → invalid (shape)', () => {
  const r = validateDecompositionIntegrity([{ unit_id: 'p1', label: 'A', depends_on: 'p0' }]);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'decomposition_shape'));
});

// Well-shaped but dependency-broken → stage=dependency.
test('validateMaster: shaped-but-mis-sequenced → stage=dependency', () => {
  const m = goodMaster();
  m.curriculum = [
    { session_index: 1, units: ['p4'] },
    { session_index: 2, units: ['p1', 'p2', 'p3'] },
  ];
  const r = validateMaster(m);
  assert.equal(r.valid, false);
  assert.equal(r.stage, 'dependency');
});
