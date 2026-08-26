// Master Builder — master_gameplan validation.
//
// The master_gameplan is "the contract everything depends on" (Scott's
// master_builder_technical_scope §3): the Master-Architect emits it, the
// persistence tool-call writes it, the per-session Agent 2 reads it, and the
// Phase-0 past-last-rung gate reads its curriculum length. This module makes
// that contract executable so a bad master is caught at WRITE time — before any
// learner hits a mis-sequenced curriculum.
//
// Two layers, same double-validate rationale as lib/three-agent.js:
//   1. validateMasterShape — Ajv structural check against schemas/master_gameplan.json.
//   2. checkDependencyCompleteness — the §3 invariant Ajv can't express:
//      referential integrity + dependency ordering across the session arc.
// validateMaster runs both and merges the result.
//
// Consumers (later Phase-1 slices): the Architect synthesis loop (retry on
// invalid, mirroring synthesizeAndStore) and the promote-draft-to-master step.
// Pure + dependency-free so it unit-tests without db or the HTTP handler.

'use strict';

const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');
const { isFlagOn } = require('./feature-flags');

// =====================================================================
// Ajv setup — compile the master_gameplan schema once at module load.
// =====================================================================
// AUDIT: Loaded synchronously at require-time (mirrors three-agent.js). A
// missing/malformed schema file throws on require → app fails to boot, which is
// the right fail-loud-at-startup behavior for a load-bearing contract.
const _ajv = new Ajv({ allErrors: true, strict: false });
const _schemaPath = path.join(__dirname, '..', 'schemas', 'master_gameplan.json');
const _masterSchema = JSON.parse(fs.readFileSync(_schemaPath, 'utf8'));
const _validateMasterShapeFn = _ajv.compile(_masterSchema);

// Proposal-time shape (todo #158, DECOMPOSE_SPLIT_ENABLED): the SAME schema minus the
// decomposed_source_material requirement. With the decompose split, the Architect emits
// the teaching prose in its OWN decompose turn, so the propose_curriculum draft
// legitimately arrives WITHOUT prose. This relaxed shape validates ONLY that flag-on
// proposal draft. The full validateMaster (prose REQUIRED) is unchanged and still guards
// the flag-off path (prose emitted inline) AND the approve reassembly. The base schema
// FILE is untouched — this clone drops the one key at load-time, so flag-off behavior is
// byte-identical.
const _proposalSchema = JSON.parse(JSON.stringify(_masterSchema));
_proposalSchema.required = (_proposalSchema.required || [])
  .filter((k) => k !== 'decomposed_source_material');
const _validateProposalShapeFn = _ajv.compile(_proposalSchema);

// Proposal-time shape under OPTION A (#195 item 5): the propose_curriculum draft carries
// NEITHER the prose (decompose turn) NOR the decomposition (now the Decomposer's — emitted
// in the decompose turn, stored, reassembled at approve). So drop BOTH from required and
// remove `decomposition` from the emittable properties, so the Architect cannot re-author
// it (prevents a second owner + keeps the propose payload small). Dependency-completeness
// is NOT checked here (there is no decomposition to check against curriculum yet) — it runs
// at approve on the merged whole (validateMasterForPromotion → validateMaster). Flag-off is
// untouched (the base schema FILE is never mutated; this is a load-time clone).
const _proposalNoDecompSchema = JSON.parse(JSON.stringify(_masterSchema));
_proposalNoDecompSchema.required = (_proposalNoDecompSchema.required || [])
  .filter((k) => k !== 'decomposed_source_material' && k !== 'decomposition');
if (_proposalNoDecompSchema.properties) delete _proposalNoDecompSchema.properties.decomposition;
const _validateProposalNoDecompShapeFn = _ajv.compile(_proposalNoDecompSchema);

// =====================================================================
// validateMasterShape(candidate) → { valid, errors? }
// =====================================================================
// Ajv structural validation only. Returns Ajv's error array on failure.
function validateMasterShape(candidate) {
  const valid = _validateMasterShapeFn(candidate);
  if (valid) return { valid: true };
  return { valid: false, errors: _validateMasterShapeFn.errors };
}

// =====================================================================
// checkDependencyCompleteness(master) → { valid, errors, warnings }
// =====================================================================
// The §3 invariant, beyond what Ajv can express. Assumes `master` already
// passed validateMasterShape (decomposition + curriculum are well-formed arrays
// of the right item shape) — but stays defensive so it never throws on partial
// input (returns structured errors instead).
//
// ERRORS (hard — a master with any of these must not be persisted):
//   - duplicate_unit_id: two decomposition units share a unit_id.
//   - unknown_dependency: a unit's depends_on references a unit_id that isn't
//     in decomposition.
//   - curriculum_unit_not_in_decomposition: a session teaches a unit_id with no
//     decomposition entry (A2 would have no material for it).
//   - dependency_sequenced_after: a unit is taught before a unit it depends on
//     (the dep lands in a LATER session). This is the exact class of bug that
//     produces the "teach elasticity before supply/demand" wander.
//   - orphan_unit: a decomposition unit that NO session ever teaches. A "done"
//     project would leave this principle untaught. HARD error (Taylor
//     2026-07-03): enforces Scott's "dependency-COMPLETE — every unit has a
//     role, no orphaned connective material" rule. The Architect must either
//     schedule every decomposed unit in the curriculum or drop it from
//     decomposition.
//
// WARNINGS: scoring_n_mismatch (#298 ask 4) — a declared count that disagrees with
// the derivable steps. Recorded, never blocking. (`warnings` is still returned — so
// callers have a uniform shape and soft checks can be added later.)
//
// DECISION (Taylor 2026-07-03): a unit's dependency may be satisfied by an
// EARLIER session OR the SAME session (a session legitimately builds several
// dependent units in one sitting — Scott's §3 example has session 1 = [p1,p2,p3]
// where p2 depends on p1). Only a dep landing in a strictly LATER session is an
// error. Intra-session ordering of the `units` array is NOT enforced here.
// Every status that means "this unit is taught in no session, and that is correct".
// EXPORTED because three files have to agree on it, and the last time they had to they
// drifted: legalUnitsForRepair carried its own copy of the list with a comment warning
// that it would (curriculum-designer.js). Widen it HERE, once.
//
// Read this set for COVERAGE questions only. It answers "must this be taught?" — it does
// NOT answer "does the learner know this?", because 'not_covered' means the opposite.
const UNTAUGHT_MARKS = new Set(['verified', 'skipped', 'not_covered']);

// Of those, the marks that assert the learner ALREADY OWNS the material. 'not_covered'
// is deliberately absent: the learner declining a movement is not evidence about them.
const MASTERY_MARKS = new Set(['verified', 'skipped']);

function checkDependencyCompleteness(master) {
  const errors = [];
  const warnings = [];
  const decomposition = Array.isArray(master && master.decomposition) ? master.decomposition : [];
  const curriculum = Array.isArray(master && master.curriculum) ? master.curriculum : [];

  // Build the unit set + depends map from decomposition.
  // UNTAUGHT-ON-PURPOSE. Three marks, TWO different reasons, one shared effect here.
  //
  // 'verified'/'skipped' — ELECTED SKIP (2026-07-24, elected_skip_ruling_2026-07-24.md):
  // the diagnostic proved the learner already owns this, so its foundation is built
  // ELSEWHERE (in the learner).
  // 'not_covered' — the learner cut this movement on the plan screen (#315). NOT a
  // claim about what they know: an instruction not to teach it. Anything that reads
  // status as evidence of mastery must exclude this value — see UNTAUGHT_MARKS below.
  //
  // All three behave identically HERE: such a unit (a) may be taught in no session
  // (orphan-exempt) and (b) counts as already-satisfied for its dependents. The mark
  // lives on the decomposition unit (Taylor 2026-07-25). The exemption fires ONLY on an
  // explicit mark — a unit with no status is a normal to-be-taught unit and stays
  // orphan-checked (skip-by-neglect banned).
  const unitIds = new Set();
  const dependsMap = new Map();
  const skippedUnits = new Set();
  for (const u of decomposition) {
    if (!u || typeof u.unit_id !== 'string') continue;
    if (unitIds.has(u.unit_id)) {
      errors.push({ code: 'duplicate_unit_id', unit_id: u.unit_id });
    }
    unitIds.add(u.unit_id);
    dependsMap.set(u.unit_id, Array.isArray(u.depends_on) ? u.depends_on : []);
    if (UNTAUGHT_MARKS.has(u.status)) skippedUnits.add(u.unit_id);
  }

  // depends_on must reference existing units.
  for (const [unitId, deps] of dependsMap.entries()) {
    for (const dep of deps) {
      if (!unitIds.has(dep)) {
        errors.push({ code: 'unknown_dependency', unit_id: unitId, missing: dep });
      }
    }
  }

  // Leaf-key integrity (Fluency word bank, 2026-07-17). Each leaf becomes a
  // fluency_nodes row keyed (scope_id, leaf_key) — the SAME node_key namespace as
  // unit_ids. A duplicate leaf_key, or a leaf_key colliding with a unit_id, would
  // collide on the (scope_id, node_key) UNIQUE when writeCanonicalFluencyNodes
  // runs → a silent word-bank corruption. Caught here at write time. `leaves` is
  // optional, so this only fires when the Architect emits them.
  const seenLeafKeys = new Set();
  for (const u of decomposition) {
    if (!u || !Array.isArray(u.leaves)) continue;
    for (const leaf of u.leaves) {
      if (!leaf || typeof leaf.leaf_key !== 'string') continue;
      if (unitIds.has(leaf.leaf_key)) {
        errors.push({ code: 'leaf_key_collides_with_unit', leaf_key: leaf.leaf_key });
      }
      if (seenLeafKeys.has(leaf.leaf_key)) {
        errors.push({ code: 'duplicate_leaf_key', leaf_key: leaf.leaf_key });
      }
      seenLeafKeys.add(leaf.leaf_key);
    }
  }

  // ELEMENT SUBSTRATE integrity (#276 item 1, Scott 2026-08-14; Taylor ruled
  // 2026-08-17 "follow Scott's spec, reject on mismatch"). Runs AFTER the leaf walk
  // above because it checks step_keys against the leaf namespace that walk built.
  //
  // ADDITIVE: every check below fires only on a node that HAS a scoring_path. A node
  // without one is the currently-published Decomposer's normal output and stays valid —
  // which is why this can deploy ahead of Scott's v13c publish.
  //
  // AUDIT: `scoring_n` is compared against the DERIVABLE count only. If Scott ever
  // rules that inputs enter k/n (his §4 open question on inter-node links is the
  // adjacent one), this comparison is the single line that changes — but every learner
  // score computed under the old rule keeps the old denominator, so a change here is
  // not retroactive and old sessions will not line up with new ones.
  for (const u of decomposition) {
    if (!u) continue;
    // PER-PRINCIPLE uniqueness (Taylor ruled 2026-08-17), NOT document-wide. Scott's
    // spec says step_key is "unique + stable" without naming a scope, and the two
    // readings fail in opposite directions: document-wide rejects the WHOLE carve if
    // his Decomposer names steps simply (s1, s2 inside each node) — a carve his own
    // contract calls correct, dead-ending the learner in the #272 shape. Per-principle
    // cannot do that. The cost if he meant document-wide is a genuine duplicate slipping
    // through to A4; tightening is this one line, and it is reversible.
    // NOTE the deliberate asymmetry: the two collisions Scott DID state explicitly —
    // against unit_id and leaf_key — stay document-wide, because those two share one
    // (scope_id, node_key) namespace in fluency_nodes and a clash there corrupts a table.
    const seenStepKeys = new Set();
    const hasPath = Array.isArray(u.scoring_path);
    // EITHER half of the substrate triggers the check, not just the path. The mirror
    // of the missing-scoring_n case is just as silent and worse: scoring_n = 5 with no
    // scoring_path gives A4 a denominator of 5 over an empty element set, so k/n is
    // 0/5 for every learner forever and nothing anywhere is malformed enough to notice.
    // A node with NEITHER field is the currently-published Decomposer's normal output
    // and skips untouched — that is the additive posture, and it is the only skip.
    if (!hasPath && u.scoring_n === undefined) continue;
    let derivableCount = 0;
    for (const step of hasPath ? u.scoring_path : []) {
      if (!step || typeof step !== 'object') continue;
      if (step.kind === 'derivable') {
        derivableCount += 1;
        // The correctness gate. Expressed here rather than in the tool schema on
        // purpose: "required when kind is derivable" is if/then in JSON Schema, and
        // Anthropic rejects composition keywords in a tool input_schema — a rejected
        // schema fails the decompose turn outright, which is a far worse failure than
        // the one it would be guarding.
        if (typeof step.canonical !== 'string' || step.canonical.trim().length === 0) {
          errors.push({
            code: 'derivable_step_missing_canonical',
            unit_id: u.unit_id,
            step_key: step.step_key,
          });
        }
      }
      if (typeof step.step_key !== 'string') continue;
      if (unitIds.has(step.step_key)) {
        errors.push({ code: 'step_key_collides_with_unit', step_key: step.step_key });
      }
      if (seenLeafKeys.has(step.step_key)) {
        errors.push({ code: 'step_key_collides_with_leaf', step_key: step.step_key });
      }
      if (seenStepKeys.has(step.step_key)) {
        errors.push({ code: 'duplicate_step_key', step_key: step.step_key });
      }
      seenStepKeys.add(step.step_key);
    }
    // SPLIT into two different verdicts (Scott's ruling on #298 ask 4, 2026-08-20).
    // They were one check, and conflating them broke his earlier ruling.
    //
    // MISSING scoring_n beside a present path is a hard ERROR, and deliberately: a
    // half-authored substrate is worse than none, because A4 reads n as undefined and
    // the k/n signal the whole loop runs on becomes NaN silently, with no bad value
    // anywhere for anyone to notice.
    //
    // A MISMATCH — declared, but not equal to the derivable count — is a WARNING.
    // Scott, 2026-08-18 and again on #298: "the count drifts run-to-run, so do not
    // reject on mismatch." Rejecting it means a real carve whose count wobbles cannot
    // be promoted at all, which is the situation the ruling exists to prevent. The
    // drift is also the measurement that decides whether this can ever be tightened,
    // so it has to be RECORDED rather than either blocked or silently corrected.
    //
    // Revisit to a hard reject once the granularity test (two Opus decomps of the same
    // chapter) shows scoring_n is stable node-by-node.
    // THREE cases, and only the third is the drift Scott ruled on.
    //
    // The path test is PRESENCE (`hasPath`, the shape test above), not non-emptiness.
    // An empty `scoring_path: []` beside `scoring_n: 0` is perfectly consistent — a
    // node with no derivable steps — and an earlier non-empty test here wrongly
    // rejected it. Emptiness is the COUNT's business, not presence's.
    if (hasPath && typeof u.scoring_n !== 'number') {
      errors.push({
        code: 'scoring_n_missing',
        unit_id: u.unit_id,
        derivable: derivableCount,
      });
    } else if (typeof u.scoring_n === 'number' && !hasPath) {
      // A denominator with no elements under it. NOT drift — structurally impossible,
      // and the worse of the two halves: every learner reads k/n = 0/n forever, and
      // nothing else in the payload is malformed enough for another gate to notice.
      // Scott's ruling was about a count disagreeing with a REAL path; it does not
      // reach this case, so this stays a hard reject.
      errors.push({
        code: 'scoring_n_without_path',
        unit_id: u.unit_id,
        declared: u.scoring_n,
      });
    } else if (typeof u.scoring_n === 'number' && u.scoring_n !== derivableCount) {
      warnings.push({
        code: 'scoring_n_mismatch',
        unit_id: u.unit_id,
        declared: u.scoring_n,
        derivable: derivableCount,
      });
    }
  }

  // Build-layer LINKS (#258). A link connects two conceptual NODES and says how.
  // Three ways it can be wrong, all checked against the same unit/leaf namespaces
  // built above: an endpoint that names no unit (a dangling edge nothing can
  // render), an endpoint that names a LEAF (Scott's rule — a link is never a leaf
  // and is never drilled), and a node linked to itself (a degenerate edge that
  // carries no connection). `links` is optional here: a legacy master carved before
  // the cutover has none, and absence is not an error at this layer — the REQUIRED
  // check lives in validateDecomposePayload, on the Decomposer's own payload.
  const links = Array.isArray(master && master.links) ? master.links : [];
  for (const link of links) {
    if (!link) continue;
    for (const [side, id] of [['from', link.from_unit_id], ['to', link.to_unit_id]]) {
      if (typeof id !== 'string') continue; // shape layer owns missing/!string
      if (seenLeafKeys.has(id)) {
        errors.push({ code: 'link_endpoint_is_leaf', side, leaf_key: id });
      } else if (!unitIds.has(id)) {
        errors.push({ code: 'link_endpoint_unknown', side, unit_id: id });
      }
    }
    if (
      typeof link.from_unit_id === 'string'
      && link.from_unit_id === link.to_unit_id
    ) {
      errors.push({ code: 'link_self_reference', unit_id: link.from_unit_id });
    }
  }

  // Walk the curriculum in session_index order, accumulating what's been taught.
  // Sort defensively — never trust the array to be pre-ordered.
  const taughtAnywhere = new Set();
  const sorted = [...curriculum].sort(
    (a, b) => (a && a.session_index) - (b && b.session_index)
  );
  // Seed the satisfied-set with elected-skip units: a skipped/verified unit is
  // never sequenced in a session, but its dependents must read it as satisfied.
  const cumulative = new Set(skippedUnits); // + units taught in earlier sessions
  for (const session of sorted) {
    const units = Array.isArray(session && session.units) ? session.units : [];
    const sameSession = new Set(units);
    for (const unitId of units) {
      taughtAnywhere.add(unitId);
      // Referential integrity: the taught unit must exist in decomposition.
      if (!unitIds.has(unitId)) {
        errors.push({
          code: 'curriculum_unit_not_in_decomposition',
          unit_id: unitId,
          session_index: session && session.session_index,
        });
        continue; // no depends info to check for an unknown unit
      }
      // Ordering: each dependency must be satisfied by an earlier session or
      // this same session.
      for (const dep of dependsMap.get(unitId) || []) {
        if (!cumulative.has(dep) && !sameSession.has(dep)) {
          errors.push({
            code: 'dependency_sequenced_after',
            unit_id: unitId,
            missing_dependency: dep,
            session_index: session && session.session_index,
          });
        }
      }
    }
    // Only after processing the whole session do its units count as "earlier".
    for (const unitId of units) cumulative.add(unitId);
  }

  // Orphans: decomposition units never taught by any session. HARD error
  // (Taylor 2026-07-03) — a "complete" project must not leave a decomposed
  // principle untaught (Scott's dependency-complete rule).
  for (const unitId of unitIds) {
    if (!taughtAnywhere.has(unitId) && !skippedUnits.has(unitId)) {
      errors.push({ code: 'orphan_unit', unit_id: unitId });
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

// =====================================================================
// validateMaster(candidate) → { valid, errors, warnings }
// =====================================================================
// The full gate: structural shape THEN the dependency invariant. Short-circuits
// on shape failure (the invariant check assumes well-formed arrays). Always
// returns `warnings` (possibly empty) so callers have a uniform shape.
function validateMaster(candidate) {
  const shape = validateMasterShape(candidate);
  if (!shape.valid) {
    return { valid: false, stage: 'shape', errors: shape.errors, warnings: [] };
  }
  const dep = checkDependencyCompleteness(candidate);
  return {
    valid: dep.valid,
    stage: dep.valid ? 'ok' : 'dependency',
    errors: dep.errors,
    warnings: dep.warnings,
  };
}

// =====================================================================
// validateMasterForPromotion(candidate) → { valid, stage, errors, warnings }
// =====================================================================
// Approve-time gate (todo #158). After the decompose-out-of-propose split, the
// interactive proposal (propose_curriculum) NO LONGER carries
// decomposed_source_material — it's stored separately and reassembled into the
// master at approve. So `decomposed_source_material` is now OPTIONAL in the schema
// (validateMaster accepts a proposal without it). This stricter check runs ONLY at
// promotion, AFTER reassembly, and additionally requires the prose to be present +
// non-empty — because A3 breaks (asks the learner to paste material mid-session) if
// the promoted master has an empty decomposed_source_material.
//
// F2 (spec): a merged master missing the prose (decompose never completed) fails
// here with stage 'promotion' → the approve endpoint 409s rather than promoting a
// broken master. Runs the full validateMaster first (shape + dependency), so a base
// failure short-circuits with its own stage.
// ORDERING (deliberate): the prose check runs BEFORE validateMaster, not after.
// Two reasons, both about reachability:
//   1. Approve reassembles `{...draft, decomposed_source_material: prose}` where a
//      missing prose is `null`. Ajv types the property `string`, so a null would be
//      rejected as stage:'shape' and the caller would never see 'promotion' — the
//      exact signal the client keys "still finalizing" off would be unreachable on
//      the only path that produces it.
//   2. It makes this gate independent of whether the base schema currently lists
//      decomposed_source_material in `required` (it does today; the decompose split
//      relaxes it). The promotion contract holds either way.
// =====================================================================
// validateMasterProposal(candidate) → { valid, stage, errors, warnings }
// =====================================================================
// Flag-on propose-turn gate (todo #158, DECOMPOSE_SPLIT_ENABLED). Identical to
// validateMaster EXCEPT it does not require decomposed_source_material — the prose
// is written in the decompose turn and reassembled at approve, so the interactive
// proposal draft legitimately has none. Dependency-completeness is still enforced.
// NOT a promotion gate: a proposal validated here still passes validateMasterForPromotion
// at approve (after reassembly), which re-requires the prose.
function validateMasterProposal(candidate) {
  const valid = _validateProposalShapeFn(candidate);
  if (!valid) {
    return { valid: false, stage: 'shape', errors: _validateProposalShapeFn.errors, warnings: [] };
  }
  const dep = checkDependencyCompleteness(candidate);
  return {
    valid: dep.valid,
    stage: dep.valid ? 'ok' : 'dependency',
    errors: dep.errors,
    warnings: dep.warnings,
  };
}

// validateMasterProposalNoDecomp(candidate) → { valid, stage, errors, warnings }
// =====================================================================
// Flag-on propose-turn gate under OPTION A (#195 item 5). SHAPE-ONLY: the draft carries
// neither prose nor decomposition, so dependency-completeness (which cross-checks
// curriculum against decomposition) CANNOT run here — it runs at approve on the reassembled
// whole (validateMasterForPromotion). A proposal validated here still passes the full
// promotion gate after the stored decomposition + prose are merged in.
function validateMasterProposalNoDecomp(candidate) {
  const valid = _validateProposalNoDecompShapeFn(candidate);
  if (!valid) {
    return { valid: false, stage: 'shape', errors: _validateProposalNoDecompShapeFn.errors, warnings: [] };
  }
  return { valid: true, stage: 'ok', errors: [], warnings: [] };
}

// validateDecompositionIntegrity(decomposition) → { valid, errors }
// =====================================================================
// #195 item 9 — the decompose-turn gate. Validates ONLY the decomposition-INTERNAL
// invariants (the ones checkable WITHOUT a curriculum): duplicate unit_id, a depends_on
// referencing a non-existent unit, and the fluency leaf-key integrity checks (a leaf_key
// duplicated, or colliding with a unit_id → a (scope_id, node_key) UNIQUE collision when
// writeCanonicalFluencyNodes runs). NOT the curriculum-dependent checks (orphan_unit,
// dependency_sequenced_after, curriculum_unit_not_in_decomposition) — those are the
// Architect's SEQUENCING responsibility, checked at approve on the merged whole, and a
// re-decompose can't fix them. Implemented as a thin filter over checkDependencyCompleteness
// with an empty curriculum (so it can never drift from the source-of-truth checks); the
// empty curriculum makes every unit orphan_unit, which is filtered out along with the other
// curriculum-dependent codes.
const _DECOMP_INTERNAL_CODES = new Set([
  'duplicate_unit_id',
  'unknown_dependency',
  'leaf_key_collides_with_unit',
  'duplicate_leaf_key',
  // #258 link invariants — decomposition-INTERNAL by the same test as the rest of
  // this set: every one is checkable from the decomposition alone, with no
  // curriculum, and a re-decompose is the fix.
  'link_endpoint_unknown',
  'link_endpoint_is_leaf',
  'link_self_reference',
  // #276 element-substrate invariants — decomposition-INTERNAL by the same test as
  // every code above: each is checkable from the decomposition alone with no
  // curriculum, and a re-decompose is the fix.
  'scoring_n_missing',
  'scoring_n_without_path',
  'derivable_step_missing_canonical',
  'step_key_collides_with_unit',
  'step_key_collides_with_leaf',
  'duplicate_step_key',
]);
// SHAPE check for the decomposition array, compiled from the SAME decomposition sub-schema
// the master uses (single source of truth). The forced decompose tool_choice does NOT
// server-validate its output (non-strict tool), so a SHAPE-invalid decomposition (a unit
// missing label, depends_on not an array, a bad status enum, a leaf missing leaf_key) can
// reach here. checkDependencyCompleteness `continue`s over malformed items (it assumes
// well-formed arrays), so WITHOUT this the shape-invalid decomposition would pass integrity,
// STORE, then fail validateMasterShape at approve (409) — and because it's stored the gate
// re-PROPOSES forever, never re-decomposes. minItems is deliberately NOT enforced here
// (emptiness is guarded upstream by the decompOk check in the decompose branch), so [] is
// shape-valid and the presence check owns "non-empty".
const _decompositionItemsSchema = {
  type: 'array',
  items: JSON.parse(JSON.stringify(_masterSchema.properties.decomposition.items)),
};
const _validateDecompositionShapeFn = _ajv.compile(_decompositionItemsSchema);
function validateDecompositionIntegrity(decomposition) {
  const arr = Array.isArray(decomposition) ? decomposition : [];
  // Shape FIRST (semantic checks below assume well-formed items).
  if (!_validateDecompositionShapeFn(arr)) {
    return {
      valid: false,
      errors: (_validateDecompositionShapeFn.errors || []).map((e) => ({ code: 'decomposition_shape', detail: e })),
    };
  }
  // Then the decomposition-INTERNAL semantic invariants (curriculum-dependent codes filtered).
  const r = checkDependencyCompleteness({ decomposition: arr, curriculum: [] });
  const errors = (r.errors || []).filter((e) => e && _DECOMP_INTERNAL_CODES.has(e.code));
  // Warnings ride OUT (#298 ask 4). scoring_n drift is recorded, never blocking — and
  // the drift is the measurement that decides whether the rule can ever be tightened,
  // so computing it here and discarding it would defeat the ruling either way.
  return { valid: errors.length === 0, errors, warnings: r.warnings || [] };
}

// =====================================================================
// validateDecomposePayload(payload) → { valid, errors, warnings }
// =====================================================================
// shared-todo #258, Taylor ruled REQUIRED (not additive) 2026-08-10.
//
// The Master-Decomposer's OWN output contract, and the strictest gate in this
// module. #258 moves ownership of the whole structure upstream to the Decomposer:
// it carves the nodes, mints the canonical layer, marks every leaf's kind, and
// authors the build-layer links — so its payload must be complete at the moment it
// is stored. A thin carve that stores successfully does not fail here; it fails
// silently, sessions later, as a word bank with nothing in it.
//
// REQUIRED, beyond what the base schema asks:
//   - every node carries canonical_branch (with label + canonical_text) and leaves;
//   - every leaf carries leaf_key, label, AND kind (conceptual | recall — the
//     retired `reasoned` is absent from the enum, so a stale Decomposer fails loudly
//     rather than being aliased into working);
//   - `links` is validated WHEN PRESENT but is NOT required — see below.
//
// WHY `links` IS NOT REQUIRED (Taylor ruled 2026-08-10, after Scott published).
// The required list was written before Scott's Decomposer prompt landed, on the
// assumption that the build-layer links would be emitted as structured data. His
// published contract does the opposite: the links go in PROSE, inside
// decomposed_source_material, and the structured call carries only the nodes
// (agent_master_decomposer.md:143-144). Requiring the array would hard-fail every
// carve against his real prompt — a schema demanding a field his instructions never
// mention. The array, the column and the invariants all stay (they cost nothing and
// are ready if he wants structured links); only the requirement is dropped. Whether
// prose-only is the intent is the live question on shared-todo #264 — as written,
// nothing can validate or render a link that exists only inside a prose blob.
//
// DELIBERATELY NOT applied to the base master_gameplan schema: that schema also
// validates legacy masters at approve-time promotion, and tightening it there would
// 409 every project carved before the cutover. Strictness sits where Scott's
// contract sits — on the Decomposer's payload.
//
// AUDIT: this is a HARD CUTOVER. Until Scott publishes the Decomposer prompt that
//        emits this shape (shared-todo #260), every decompose turn fails here with
//        `decomposition_invalid`. That is the intended behavior — but it means this
//        code must not deploy ahead of his publish.
const _strictDecompositionItemsSchema = (() => {
  const item = JSON.parse(JSON.stringify(_masterSchema.properties.decomposition.items));
  item.required = ['unit_id', 'label', 'depends_on', 'canonical_branch', 'leaves'];
  if (item.properties && item.properties.canonical_branch) {
    item.properties.canonical_branch.required = ['label', 'canonical_text'];
  }
  if (item.properties && item.properties.leaves && item.properties.leaves.items) {
    // `kind` is NOT required, for the same reason `links` is not (Taylor's 2026-08-10
    // ruling, applied consistently): Scott's published Decomposer states "unmarked
    // defaults to conceptual" (agent_master_decomposer.md:127), so an omitted kind is
    // legal in HIS contract and requiring it here would reject carves he considers
    // correct. The ENUM stays strict — a WRONG value (the retired `reasoned`) still
    // fails loudly, which is the failure that actually costs something. An omitted one
    // degrades to 'conceptual' at read time: generate-it, never handing a target away.
    item.properties.leaves.items.required = ['leaf_key', 'label'];
  }
  return item;
})();
function _payloadSchema(items) {
  return {
    type: 'object',
    additionalProperties: true, // the turn also carries decomposed_source_material
    required: ['decomposition'],   // NOT 'links' — see the note above (Scott emits links as prose)
    properties: {
      decomposition: { type: 'array', minItems: 1, items },
      links: JSON.parse(JSON.stringify(_masterSchema.properties.links)),
    },
  };
}
const _decomposePayloadSchema = _payloadSchema(_strictDecompositionItemsSchema);
const _validateDecomposePayloadFn = _ajv.compile(_decomposePayloadSchema);

// =====================================================================
// The #320 open-question requirement — SAME schema, one extra required key,
// behind OPEN_QUESTION_REQUIRED (default OFF).
// =====================================================================
// WHY IT IS REQUIRED HERE AND NOWHERE ELSE (Taylor ruled 2026-08-25). Scott's
// sentence — "a master missing open_question on any unit is rejected" — is
// absolute, and read at approve-time promotion it would 409 every project in
// production, because every master alive today was carved before the field
// existed. On the DECOMPOSE payload instead, a new or re-carved master must carry
// it on every unit or the carve fails, while existing masters keep running Agent
// 3's current behavior until re-carved. Same placement as canonical_branch/leaves.
//
// WHY IT IS ALSO BEHIND A FLAG. Requiring it the moment this deploys would fail
// EVERY carve until Scott publishes the Decomposer prompt that emits it — his
// prompt cannot emit a field it has never been told about. Scott's own deploy
// gate says it the other way round: "current prompts stay live until the
// decompose_source tool schema ACCEPTS both fields." Accepting is not requiring.
// So: the field is declared and accepted unconditionally (that ships now), and
// the requirement flips on with OPEN_QUESTION_REQUIRED=1 the day his Decomposer
// publishes. Turning the flag on before that takes decompose down for everyone.
//
// WHOLE-CARVE, not per-unit: one unit missing it fails the payload. Scott's
// wording, and the safe direction — a partially-minted master means A3 improvises
// on exactly the units nobody minted, silently.
//
// The non-blank check rides on the base schema's `pattern: \S`, so an empty or
// whitespace-only question fails here too. A blank entry is not an entry.
//
// #332 (Scott 2026-08-26) — `tension` rides on the SAME flag, not its own. Scott's
// 2026-08-26 Decomposer emits open_question AND tension in one publish, so one
// flip covers both; a second flag would only be a second chance to half-flip, and
// either half flipped early fails every carve for every user. Taylor ruled this
// 2026-08-26. If Scott ever publishes the two fields on different days, this is
// the line that has to split first.
const _strictItemsRequiringOpenQuestion = (() => {
  const item = JSON.parse(JSON.stringify(_strictDecompositionItemsSchema));
  item.required = [...item.required, 'open_question', 'tension'];
  return item;
})();
const _validateDecomposePayloadOQFn = _ajv.compile(_payloadSchema(_strictItemsRequiringOpenQuestion));

function validateDecomposePayload(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  // Read at CALL time, not at require time, so flipping the flag does not depend
  // on which module loaded first — and so a test can exercise both sides.
  const fn = isFlagOn('OPEN_QUESTION_REQUIRED')
    ? _validateDecomposePayloadOQFn
    : _validateDecomposePayloadFn;
  if (!fn(p)) {
    return {
      valid: false,
      errors: (fn.errors || []).map((e) => ({ code: 'decompose_payload_shape', detail: e })),
    };
  }
  // Semantic invariants, from the SAME walk the master uses (empty curriculum →
  // the curriculum-dependent codes are filtered out, exactly as in
  // validateDecompositionIntegrity).
  const r = checkDependencyCompleteness({
    decomposition: p.decomposition,
    links: p.links,
    curriculum: [],
  });
  const errors = (r.errors || []).filter((e) => e && _DECOMP_INTERNAL_CODES.has(e.code));
  // Warnings ride OUT (#298 ask 4). scoring_n drift is recorded, never blocking — and
  // the drift is the measurement that decides whether the rule can ever be tightened,
  // so computing it here and then discarding it would defeat the ruling either way.
  return { valid: errors.length === 0, errors, warnings: r.warnings || [] };
}

function validateMasterForPromotion(candidate) {
  const prose = candidate && candidate.decomposed_source_material;
  if (typeof prose !== 'string' || prose.trim().length === 0) {
    return {
      valid: false,
      stage: 'promotion',
      errors: [{ code: 'missing_decomposed_source' }],
      warnings: [],
    };
  }
  return validateMaster(candidate);
}

module.exports = {
  UNTAUGHT_MARKS,
  MASTERY_MARKS,
  validateMasterShape,
  checkDependencyCompleteness,
  validateMaster,
  validateMasterProposal,
  validateMasterProposalNoDecomp,
  validateDecompositionIntegrity,
  validateDecomposePayload,
  validateMasterForPromotion,
};
