// =====================================================================
// probe-legacy-view.js — the bridge across the probe carve contract change
// (#344 item 3, Scott 2026-09-01).
// =====================================================================
// IN ONE LINE: store the new carve, hand the live probe agents the old shape they
// still read, and strip three kinds of answer on the way to the one that talks to a
// student.
//
// ==== WHAT MOVED ====
// Scott's Probe Decomposer emits on the MASTER Decomposer's contract — the
// `decompose_source` tool, nodes carrying `unit_id` / `leaves` / `scoring_path` /
// `open_question` — plus two additive fields: a per-node `seed` and a top-level
// `depth_target`. The Gap-Finder, Pre-Test, Prober and Scorer all read the OLD flat
// shape (`principle_hierarchy` + `seeds`), and their prompts are Scott's to edit
// later, on his own schedule.
//
// So the payload changes and the reader does not. Item 2 without item 3 breaks every
// probe in the fall pilot on the day it ships — which is exactly why Scott gated the
// two together.
//
// ==== ONE CARVE PER COURSE ITEM ====
// A probe and a project over the same source now share nodes and keys. That is the
// point of moving onto the shared contract, and it is why the derivation is a VIEW
// and not a migration: nothing is rewritten, the new payload stays canonical, and
// the old shape is computed on demand.
//
// ==== THE FIREWALL GOT WIDER, NOT JUST MOVED ====
// The existing seal (sealProberPayload) strips seed and extension answers. The node
// shape adds two more things that must never reach an agent that speaks to a
// student:
//   * `scoring_path[].canonical` — the model answer for each derivation step. An
//     agent holding the full list holds the answer key in pieces.
//   * `leaves[].canonical_text` — the model answer for a recall item, handed to the
//     agent whose job is to check whether the learner can produce it.
// "The refusal is the product" — an agent that cannot be tempted is the mechanism,
// and absence is what enforces it. Note the DEFAULT below is the unsealed view: the
// seal is applied by the one call site that already owns it, not silently here.
'use strict';

// isNewCarveShape — which contract is this payload on? PURE.
// Keys on `decomposition` rather than on the ABSENCE of `seeds`, because the new
// payload also produces seeds and an absence test would flip as soon as a carve
// happened to emit none. Every material carved before the cutover keeps working off
// the same column, so both shapes have to be readable side by side, indefinitely.
function isNewCarveShape(payload) {
  return !!(payload && typeof payload === 'object' && Array.isArray(payload.decomposition));
}

// Strip a scoring_path down to what an answer-blind agent may hold: the shape of the
// derivation, never its content. `prompt` survives (it is the question), `canonical`
// does not (it is the answer).
function sealScoringPath(path) {
  if (!Array.isArray(path)) return path;
  return path.map((step) => {
    if (!step || typeof step !== 'object') return step;
    const { canonical: _dropped, ...rest } = step;
    return rest;
  });
}

function sealSeed(seed) {
  if (!seed || typeof seed !== 'object') return seed;
  const { answer: _a, ...rest } = seed;
  return {
    ...rest,
    extensions: (Array.isArray(seed.extensions) ? seed.extensions : []).map((e) => {
      if (!e || typeof e !== 'object') return e;
      const { answer: _ea, ...erest } = e;
      return erest;
    }),
  };
}

// deriveLegacyProbeView — the new carve → the shape the live agents read. PURE;
// never mutates the stored payload.
//
//   opts.scan      — the professor's CONFIRMED scan (propose_scan.scan). When
//                    present it decides which seeds are handed over AND in what
//                    order. Absent → carve order, every seed.
//   opts.forProber — apply the firewall. DEFAULT FALSE, deliberately: the
//                    learner-facing seal has exactly one owner (sealProberPayload)
//                    and a second one defaulting to sealed would split the
//                    responsibility and make it unclear which had actually fired.
function deriveLegacyProbeView(payload, opts = {}) {
  const empty = { principle_hierarchy: [], seeds: [], depth_target: null };
  if (!isNewCarveShape(payload)) return empty;
  const forProber = !!opts.forProber;

  const principle_hierarchy = [];
  const byUnit = new Map();

  for (const node of payload.decomposition) {
    if (!node || typeof node !== 'object' || typeof node.unit_id !== 'string') continue;
    byUnit.set(node.unit_id, node);
    principle_hierarchy.push({
      id: node.unit_id,
      label: typeof node.label === 'string' ? node.label : node.unit_id,
      // Every NODE is conceptual. The recall items live one level down, in the
      // leaves — which is why the flat list below is two different things wearing
      // one schema, exactly as the old carve's was.
      kind: 'conceptual',
      depends_on: Array.isArray(node.depends_on) ? node.depends_on.slice() : [],
      ...(node.open_question ? { open_question: node.open_question } : {}),
      ...(node.scoring_path
        ? { scoring_path: forProber ? sealScoringPath(node.scoring_path) : node.scoring_path }
        : {}),
      ...(Number.isInteger(node.scoring_n) ? { scoring_n: node.scoring_n } : {}),
    });

    for (const leaf of Array.isArray(node.leaves) ? node.leaves : []) {
      if (!leaf || typeof leaf.leaf_key !== 'string') continue;
      principle_hierarchy.push({
        id: leaf.leaf_key,
        label: typeof leaf.label === 'string' ? leaf.label : leaf.leaf_key,
        kind: 'recall',
        // A leaf hangs off its node. Expressing that as a dependency edge is what
        // keeps the recall check reachable from the concept it belongs to, in a
        // flat list that has no other way to say so.
        depends_on: [node.unit_id],
        // canonical_text is the ANSWER to the recall item. It crosses to the
        // Scorer and never to the agent running the check.
        ...(forProber || typeof leaf.canonical_text !== 'string'
          ? {}
          : { canonical_text: leaf.canonical_text }),
      });
    }
  }

  // Seed ORDER is the professor's decision when he made one. Handing the Prober
  // carve order after he confirmed a tops-first scan would quietly discard the one
  // thing the design session asked him for.
  const scan = Array.isArray(opts.scan) ? opts.scan : null;
  const ordered = scan
    // A scan entry naming a unit that is not in the carve is skipped rather than
    // fatal: a stale confirmed plan on a re-carved payload is a real state, and a
    // probe that half-works beats a probe that throws.
    ? scan.slice().sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((e) => byUnit.get(e && e.unit_id)).filter(Boolean)
    : Array.from(byUnit.values());

  const seeds = ordered
    .map((n) => n.seed)
    .filter((s) => s && typeof s === 'object')
    .map((s) => (forProber ? sealSeed(s) : s));

  return {
    principle_hierarchy,
    seeds,
    depth_target: typeof payload.depth_target === 'string' ? payload.depth_target : null,
  };
}

// payloadForProber — what the live Prober (Gap-Finder / Pre-Test / base) is handed.
//
// WHY (CS111 pilot 2026-09-30, verify test probe-invents-its-own-questions): the chat
// path passed the STORED payload straight to sealProberPayload, which reads only the
// old `principle_hierarchy` + `seeds`. On every new-shape carve the model therefore
// saw `{"seeds":[], depth_target}` and nothing else, and invented its own questions.
// This is the call site #344 item 3 always needed.
//
// forProber: true — scoring_path canonicals and leaf canonical_texts never cross;
// sealProberPayload still strips seed/extension answers after this. The professor's
// confirmed scan (probe_config.scan_plan.scan) orders the seeds when there is one.
// An old-shape payload is returned AS-IS (same object), so nothing carved before the
// cutover changes.
function payloadForProber(payload, probeConfig) {
  if (!isNewCarveShape(payload)) return payload;
  const plan = probeConfig && probeConfig.scan_plan;
  const scan = plan && Array.isArray(plan.scan) && plan.scan.length ? plan.scan : undefined;
  const view = deriveLegacyProbeView(payload, { forProber: true, scan });
  if (probeConfig && probeConfig.pedagogy === 'codereview') return neutralForCodeReview(view, payload, probeConfig);
  return view;
}

// The coding-review questioner is handed topic ids and questions only. A node's label and
// scoring-step prompts/elements state the answers ("a dict from jersey number to name",
// "the shared dict"), and the questioner repeated them to a student who had not said them
// (staging walk 2026-12-01, risk L52). Absence is the fix, same as the seed answers.
// `protected_terms` rides along for the turn's own check and never reaches the model: the seal
// (sealProberPayload) copies only the fields it names.
function neutralForCodeReview(view, payload, probeConfig) {
  const answerTerms = require('./coding-review/answer-terms.js');
  return {
    ...view,
    principle_hierarchy: view.principle_hierarchy.map((p) => {
      const { scoring_path: _dropped, ...rest } = p;
      return { ...rest, label: String(p.id).replace(/_/g, ' ') };
    }),
    ...(typeof probeConfig.spec === 'string' && probeConfig.spec.trim() ? { problem_statement: probeConfig.spec } : {}),
    protected_terms: answerTerms.protectedTerms(payload, probeConfig.spec),
  };
}

// principleLabelsFor — { principle_id: label } for the professor report, either shape.
//
// WHY (same day): db.getProbeReportsForMaterial read `principle_hierarchy` only, so on
// new-shape carves every student's scores were dropped as "unknown principle" and
// the professor saw a named student with 0 of 0 topics. The Scorer keys its scores
// by NODE (unit_id), so a new carve's labels are its nodes — not the recall leaves
// deriveLegacyProbeView flattens in beside them, which would turn "6 of 6" into
// "6 of 43".
function principleLabelsFor(payload) {
  const labels = {};
  if (isNewCarveShape(payload)) {
    for (const node of payload.decomposition) {
      if (node && typeof node.unit_id === 'string') {
        labels[node.unit_id] = typeof node.label === 'string' ? node.label : node.unit_id;
      }
    }
    return labels;
  }
  const hierarchy = (payload && Array.isArray(payload.principle_hierarchy)) ? payload.principle_hierarchy : [];
  for (const p of hierarchy) if (p && p.id) labels[p.id] = p.label;
  return labels;
}

module.exports = { deriveLegacyProbeView, isNewCarveShape, payloadForProber, principleLabelsFor };
