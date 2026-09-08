// =====================================================================
// propose-scan.js — the Probe-Architect's tool, and the validators that decide
// whether a professor's probe is publishable (#344 item 5, Scott 2026-09-01).
// =====================================================================
// IN ONE LINE: the Architect proposes a scan; this says whether the scan is real.
//
// ==== WHAT A SCAN IS ====
// The professor never sees this JSON. He sees a rendered plan — "your probe touches
// X, Y, Z in that order (~15 min); out of budget: W; skipped: V (not yet taught —
// your call)" — and confirms or corrects it. Confirming publishes. This object is
// what the display is built from, what gets persisted on the material, and what
// `<scan_order>` hands the Gap-Finder afterwards.
//
// ==== WHY VALIDATE HARD HERE ====
// Every failure this catches is silent and lands in front of a class:
//   * a scan naming a unit the carve does not hold → a probe that opens on nothing;
//   * a scanned node with no seed → a principle the Gap-Finder cannot ask about,
//     which is the still-open half of #311;
//   * a node in neither the scan nor a drop list → a principle that vanished from a
//     professor's coverage with nobody deciding to drop it.
// None of these throw at publish. They surface as a bad probe, later, to students.
//
// ==== THE RULE THAT LOOKS LIKE A BUG AND IS NOT ====
// A scan is ordered TOPS FIRST, by leverage — the exact reverse of a project arc's
// build order. Scott states it outright: do NOT run the project arc validators
// (topological order, orphan-taught) on a scan. Wiring those in here would reject
// every correct scan, and it would look principled while doing it.
//
// ==== NEVER THROWS ====
// This runs on every Architect pass, over model output, inside a live design session
// with a professor waiting. A throw is a dead session; an invalid verdict is a
// re-prompt. So every path returns { valid, errors }.
'use strict';

const PROBE_MODES = ['gapfinder', 'pretest', 'prober'];
const COVERAGE_TIERS = ['top_structure', 'load_bearing', 'every_principle'];
// Fields that belong to a project ARC and never to a scan. Their presence means the
// Architect ran in the wrong mode, and accepting them publishes a curriculum as a
// probe.
const ARC_ONLY_FIELDS = ['spine', 'mastery_archetype', 'episode', 'session_length_target_minutes'];
// "3, or all of them when the carve has fewer" — a two-principle lecture is a real
// material, not a malformed plan.
const MIN_SCAN = 3;

const PROPOSE_SCAN_TOOL = {
  name: 'propose_scan',
  description:
    'Propose the scan plan for this probe: which principles it touches, in what '
    + 'order, inside the budget the professor chose. Displayed to the professor for '
    + 'confirmation; confirming publishes the probe.',
  input_schema: {
    type: 'object',
    // additionalProperties stays TRUE to match decompose_source's posture: a field
    // Scott adds to the prompt should ride free rather than hard-fail a live design
    // session. The arc-only fields are rejected by the VALIDATOR instead, which can
    // say which field was wrong rather than failing the whole tool call opaquely.
    additionalProperties: true,
    required: ['scope', 'probe_mode', 'budget', 'scan', 'completion'],
    properties: {
      scope: { type: 'string' },
      probe_mode: { type: 'string', enum: PROBE_MODES },
      depth_target: { type: 'string', description: 'Echoed from the carve.' },
      assessment_mirror: {
        type: 'object',
        description: 'pretest ONLY — the format/register/length the seeds mirror.',
        properties: { format: { type: 'string' }, register: { type: 'string' }, length: { type: 'string' } },
      },
      mandate_unit_ids: {
        type: 'array', items: { type: 'string' },
        description: 'prober ONLY — the units the professor mandates. Must be inside the scan.',
      },
      budget: {
        type: 'object',
        required: ['coverage', 'minutes_estimate', 'principles_in_scan'],
        properties: {
          coverage: { type: 'string', enum: COVERAGE_TIERS },
          minutes_estimate: { type: 'number' },
          principles_in_scan: { type: 'integer' },
        },
      },
      scan: {
        type: 'array',
        description: 'The principles the probe touches, TOPS FIRST by leverage.',
        items: {
          type: 'object',
          required: ['unit_id', 'order', 'leverage'],
          properties: {
            unit_id: { type: 'string' },
            order: { type: 'integer' },
            leverage: { type: 'number' },
            rationale: { type: 'string' },
          },
        },
      },
      recall_checks: { type: 'array', items: { type: 'string' } },
      out_of_budget_units: {
        type: 'array',
        items: { type: 'object', required: ['unit_id'], properties: { unit_id: { type: 'string' }, reason: { type: 'string' } } },
      },
      dropped_units: {
        type: 'array',
        items: { type: 'object', required: ['unit_id'], properties: { unit_id: { type: 'string' }, reason: { type: 'string' } } },
      },
      dropped_leaf_keys: {
        type: 'array',
        items: { type: 'object', properties: { leaf_key: { type: 'string' }, unit_id: { type: 'string' }, reason: { type: 'string' } } },
      },
      completion: {
        type: 'object',
        properties: { model: { type: 'string' }, criteria: { type: 'string' } },
      },
    },
  },
};

const idsOf = (list) => (Array.isArray(list) ? list : [])
  .map((e) => (e && typeof e.unit_id === 'string' ? e.unit_id : null))
  .filter(Boolean);

function validateProposeScan(plan, carve) {
  const errors = [];
  const fail = (m) => { errors.push(m); };

  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    return { valid: false, errors: ['propose_scan: not an object'] };
  }

  // The carve is the ground truth every reference is checked against. Without it
  // nothing below can be decided, and passing would be worse than failing.
  const nodes = carve && Array.isArray(carve.decomposition) ? carve.decomposition : null;
  if (!nodes) return { valid: false, errors: ['propose_scan: no carve to validate against'] };
  const byUnit = new Map();
  for (const n of nodes) if (n && typeof n.unit_id === 'string') byUnit.set(n.unit_id, n);

  for (const f of ARC_ONLY_FIELDS) {
    if (plan[f] !== undefined) fail(`propose_scan: ${f} belongs to a project arc, not a scan`);
  }

  if (!PROBE_MODES.includes(plan.probe_mode)) {
    fail(`propose_scan: probe_mode must be one of ${PROBE_MODES.join(' | ')}`);
  }

  const scan = Array.isArray(plan.scan) ? plan.scan : null;
  if (!scan) {
    fail('propose_scan: scan must be an array');
    return { valid: false, errors };
  }

  // Size floor. Comparing against the CARVE's node count, not a constant, is what
  // lets a genuinely small material through while still catching a scan that
  // silently shrank to one principle on a 26-node carve.
  const floor = Math.min(MIN_SCAN, byUnit.size);
  if (scan.length < floor) fail(`propose_scan: scan must hold at least ${floor} principles (has ${scan.length})`);

  // Every scanned unit must exist AND be fully formed. A node OUT of the scan is
  // never posed, so it is deliberately not held to this — requiring a seed on a node
  // nobody will see would reject correct plans.
  for (const e of scan) {
    const id = e && e.unit_id;
    const node = byUnit.get(id);
    if (!node) { fail(`propose_scan: scan references ${id}, which the carve does not hold`); continue; }
    if (!node.seed || typeof node.seed !== 'object') {
      fail(`propose_scan: ${id} is in the scan but has no seed — the Gap-Finder could not ask about it`);
    }
    if (typeof node.open_question !== 'string' || !node.open_question.trim()) {
      fail(`propose_scan: ${id} is in the scan but has no open_question`);
    }
    if (!Number.isInteger(node.scoring_n)) {
      fail(`propose_scan: ${id} is in the scan but has no scoring_n — k/n would read NaN`);
    }
    if (!Array.isArray(node.scoring_path) || node.scoring_path.length === 0) {
      fail(`propose_scan: ${id} is in the scan but has no scoring_path`);
    }
  }

  // Tops first. Equal leverage is fine — only an INCREASE is a violation.
  for (let i = 1; i < scan.length; i += 1) {
    const prev = scan[i - 1] && scan[i - 1].leverage;
    const cur = scan[i] && scan[i].leverage;
    if (typeof prev === 'number' && typeof cur === 'number' && cur > prev) {
      fail('propose_scan: scan must be ordered by leverage, descending (tops first)');
      break;
    }
  }

  const orders = scan.map((e) => (e && e.order));
  for (let i = 0; i < orders.length; i += 1) {
    if (orders[i] !== i + 1) { fail('propose_scan: order must run contiguously from 1'); break; }
  }

  const budget = plan.budget && typeof plan.budget === 'object' ? plan.budget : null;
  if (!budget) fail('propose_scan: budget is required');
  else {
    if (!COVERAGE_TIERS.includes(budget.coverage)) {
      fail(`propose_scan: budget.coverage must be one of ${COVERAGE_TIERS.join(' | ')}`);
    }
    // The professor was SHOWN principles_in_scan and confirmed it; the probe RUNS off
    // scan. If they disagree, he confirmed a different probe than the one that ships.
    if (budget.principles_in_scan !== scan.length) {
      fail(`propose_scan: principles_in_scan (${budget.principles_in_scan}) must equal scan.length (${scan.length})`);
    }
  }

  // THE PARTITION. Every node in the carve is accounted for exactly once — kept,
  // out of budget, or dropped. A node in none of them is a principle that left the
  // professor's coverage with nobody deciding it should.
  const counts = new Map();
  for (const id of [...idsOf(scan), ...idsOf(plan.out_of_budget_units), ...idsOf(plan.dropped_units)]) {
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  for (const id of byUnit.keys()) {
    const n = counts.get(id) || 0;
    if (n === 0) fail(`propose_scan: ${id} appears in neither the scan, out-of-budget, nor dropped`);
    else if (n > 1) fail(`propose_scan: ${id} appears ${n} times across scan/out-of-budget/dropped`);
  }

  // Mode-conditional fields, both directions. "iff", not "if".
  const isPretest = plan.probe_mode === 'pretest';
  const hasMirror = !!(plan.assessment_mirror && typeof plan.assessment_mirror === 'object');
  if (isPretest && !hasMirror) fail('propose_scan: pretest requires assessment_mirror');
  if (!isPretest && hasMirror) fail('propose_scan: assessment_mirror is for pretest only');

  const isProber = plan.probe_mode === 'prober';
  const mandate = Array.isArray(plan.mandate_unit_ids) ? plan.mandate_unit_ids : [];
  if (isProber && mandate.length === 0) fail('propose_scan: prober requires a non-empty mandate_unit_ids');
  if (!isProber && mandate.length > 0) fail('propose_scan: mandate_unit_ids is for prober only');
  if (isProber) {
    const inScan = new Set(idsOf(scan));
    for (const id of mandate) {
      if (!inScan.has(id)) fail(`propose_scan: mandated ${id} is not in the scan, so it can never be posed`);
    }
  }

  return { valid: errors.length === 0, errors };
}

module.exports = { validateProposeScan, PROPOSE_SCAN_TOOL, PROBE_MODES, COVERAGE_TIERS, MIN_SCAN };
