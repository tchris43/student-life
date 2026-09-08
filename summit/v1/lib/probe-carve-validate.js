// =====================================================================
// probe-carve-validate.js — is this probe carve publishable? (#344 item 2)
// =====================================================================
// IN ONE LINE: the probe rides the Master Decomposer's contract but is not a
// project, so it needs its own gate — stricter in some places, silent in others.
//
// ==== WHY NOT REUSE THE PROJECT VALIDATOR ====
// A probe has no `curriculum`, no `spine`, no `mastery_archetype`, no
// `standard_of_mastery`, and deliberately no `tension` — a probe opens on a problem,
// not a bet. The project validator requires four of those, so pointing it at a probe
// carve rejects every correct one. Pointing nothing at it lets a broken one reach a
// professor, and a broken carve is silent until a class is looking at it.
//
// ==== WHAT IT COSTS TO GET WRONG, CONCRETELY ====
//   * a node with no `seed`      → a principle the Gap-Finder cannot ask about (#311)
//   * a missing `scoring_n`      → k/n reads NaN in the Scorer
//   * `step_key` == a `unit_id`  → two different things answering to one name
//   * an `input` step carrying a `canonical` → an answer sitting in the slot the
//     firewall does not strip, because inputs are not supposed to have one
//
// ==== SCOTT'S #300 SPLIT, AND IT IS THE SUBTLE ONE ====
// A MISSING `scoring_n` is a hard reject: k/n genuinely goes NaN. A MISMATCH between
// `scoring_n` and the derivable count is a WARNING and nothing more — the count
// drifts run to run, and Scott ruled that blocking a real carve on drift was the
// wrong trade. Anyone "tightening" the mismatch back into a rejection is reversing a
// ruling, not fixing a bug; the test says so.
//
// Returns { valid, errors, warnings } and NEVER throws — it runs over model output.
'use strict';

function validateProbeCarve(carve) {
  const errors = [];
  const warnings = [];
  const fail = (m) => errors.push(m);

  if (!carve || typeof carve !== 'object' || Array.isArray(carve)) {
    return { valid: false, errors: ['probe carve: not an object'], warnings };
  }
  const nodes = Array.isArray(carve.decomposition) ? carve.decomposition : null;
  if (!nodes || nodes.length === 0) {
    return { valid: false, errors: ['probe carve: decomposition must be a non-empty array'], warnings };
  }
  if (typeof carve.depth_target !== 'string' || !carve.depth_target.trim()) {
    fail('probe carve: depth_target is required at the top level');
  }

  // ONE namespace. Scott states the disjointness three separate times in the prompt,
  // which is usually the sign that it has been violated before: unit_ids, leaf_keys
  // and step_keys all end up as identifiers in the same scoring path, and a
  // collision makes two different things answer to one name.
  const unitIds = new Set();
  const leafKeys = new Set();
  const stepKeys = new Set();
  const claim = (kind, key, where) => {
    if (typeof key !== 'string' || !key.trim()) { fail(`probe carve: ${where} has no ${kind}`); return false; }
    if (unitIds.has(key) || leafKeys.has(key) || stepKeys.has(key)) {
      fail(`probe carve: ${kind} "${key}" collides with another key (${where}) — all keys share one namespace`);
      return false;
    }
    return true;
  };

  for (const node of nodes) {
    if (!node || typeof node !== 'object') { fail('probe carve: a node is not an object'); continue; }
    if (claim('unit_id', node.unit_id, 'a node')) unitIds.add(node.unit_id);
  }

  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    const id = node.unit_id || '(unnamed)';

    if (typeof node.label !== 'string' || !node.label.trim()) fail(`probe carve: ${id} has no label`);
    if (!Array.isArray(node.depends_on)) fail(`probe carve: ${id} has no depends_on array`);
    else for (const d of node.depends_on) {
      if (!unitIds.has(d)) fail(`probe carve: ${id} depends on "${d}", which is not a node in this carve`);
    }

    if ('tension' in node) {
      fail(`probe carve: ${id} carries tension — a probe opens on a problem, not a bet`);
    }

    if (typeof node.open_question !== 'string' || !node.open_question.trim()) {
      fail(`probe carve: ${id} has no open_question`);
    }

    for (const leaf of Array.isArray(node.leaves) ? node.leaves : []) {
      if (!leaf || typeof leaf !== 'object') continue;
      if (claim('leaf_key', leaf.leaf_key, `a leaf of ${id}`)) leafKeys.add(leaf.leaf_key);
    }

    // ---- the derivation path ----
    const path = Array.isArray(node.scoring_path) ? node.scoring_path : null;
    if (!path || path.length === 0) { fail(`probe carve: ${id} has no scoring_path`); }
    let derivable = 0;
    for (const step of path || []) {
      if (!step || typeof step !== 'object') { fail(`probe carve: ${id} has a malformed scoring_path step`); continue; }
      if (claim('step_key', step.step_key, `a step of ${id}`)) stepKeys.add(step.step_key);
      if (typeof step.prompt !== 'string' || !step.prompt.trim()) fail(`probe carve: ${id}/${step.step_key} has no prompt`);

      if (step.kind === 'derivable') {
        derivable += 1;
        for (const f of ['element', 'canonical']) {
          if (typeof step[f] !== 'string' || !step[f].trim()) fail(`probe carve: ${id}/${step.step_key} is derivable but has no ${f}`);
        }
        if (!Array.isArray(step.builds_on)) fail(`probe carve: ${id}/${step.step_key} is derivable but has no builds_on`);
      } else if (step.kind === 'input') {
        if (typeof step.leaf_ref !== 'string' || !step.leaf_ref.trim()) {
          fail(`probe carve: ${id}/${step.step_key} is an input step with no leaf_ref`);
        }
        // An input step's answer lives on its LEAF. A canonical here is an answer in
        // a slot nothing expects one in — which is exactly the kind of place a
        // firewall written against the expected slots walks straight past.
        if ('canonical' in step) fail(`probe carve: ${id}/${step.step_key} is an input step and must not carry a canonical`);
      } else {
        fail(`probe carve: ${id}/${step.step_key} has kind "${step.kind}" — must be derivable or input`);
      }
    }

    // scoring_n: absence is fatal (NaN downstream), drift is not (#300).
    if (!Number.isInteger(node.scoring_n)) {
      fail(`probe carve: ${id} has no integer scoring_n — k/n would read NaN`);
    } else if (node.scoring_n !== derivable) {
      warnings.push(`probe carve: ${id} declares scoring_n ${node.scoring_n} but has ${derivable} derivable steps (recorded, not rejected — #300)`);
    }

    // ---- the seed ----
    const seed = node.seed;
    if (!seed || typeof seed !== 'object') {
      fail(`probe carve: ${id} has no seed — the probe would have no way to open it`);
    } else {
      for (const f of ['problem', 'answer', 'rubric']) {
        if (typeof seed[f] !== 'string' || !seed[f].trim()) fail(`probe carve: ${id}'s seed has no ${f}`);
      }
      // extensions may be EMPTY — a node whose problem does not evolve is fine — but
      // an extension that exists must be whole. A half-formed one reaches the Scorer
      // as a gradeable item with no key.
      if (seed.extensions !== undefined && !Array.isArray(seed.extensions)) {
        fail(`probe carve: ${id}'s seed.extensions is not an array`);
      }
      for (const [i, ext] of (Array.isArray(seed.extensions) ? seed.extensions : []).entries()) {
        if (!ext || typeof ext !== 'object') { fail(`probe carve: ${id}'s extension ${i} is malformed`); continue; }
        for (const f of ['condition', 'answer', 'rubric']) {
          if (typeof ext[f] !== 'string' || !ext[f].trim()) fail(`probe carve: ${id}'s extension ${i} has no ${f}`);
        }
      }
    }
  }

  // leaf_ref resolution runs LAST, once every leaf_key in the carve is known — a
  // step may legitimately reference a leaf on a node declared after it.
  for (const node of nodes) {
    for (const step of Array.isArray(node && node.scoring_path) ? node.scoring_path : []) {
      if (step && step.kind === 'input' && typeof step.leaf_ref === 'string' && !leafKeys.has(step.leaf_ref)) {
        fail(`probe carve: ${node.unit_id}/${step.step_key} references leaf "${step.leaf_ref}", which no node declares`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

module.exports = { validateProbeCarve };
