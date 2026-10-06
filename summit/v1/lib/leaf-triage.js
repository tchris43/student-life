// =====================================================================
// Leaf triage — the standing keep/reject pass over minted leaves (#285).
// =====================================================================
// IN ONE LINE: the Decomposer keeps over-minting on purpose, and a judge sorts
// every candidate leaf keep/reject afterwards, so only leaves worth drilling
// reach the Fluency word bank.
//
// SCOTT'S REFRAME (2026-08-18): stop asking the Decomposer to gate itself at mint
// time. It is AI — it WILL over-mint, and that is fine. Let it mint the surplus,
// then a dedicated step applies the already-written Qualification and Necessity
// criteria to each candidate. A fail-safe that runs EVERY carve, not a threshold
// that sometimes fires.
//
// THE PIPELINE
//   decompose (mint liberally) -> persist candidates -> TRIAGE (keep/reject +
//   reason) -> approval -> only kept leaves populate fluency_nodes. Rejects
//   persist and stay auditable; un-rejecting is flipping a status, not re-carving.
//
// ==== FAIL-OPEN, AND THAT IS THE LOAD-BEARING DECISION ====
// An untriaged leaf ('candidate') counts as KEEP. If the judge errors, times out,
// returns junk, or its prompt is missing entirely, the carve keeps every leaf it
// minted — the learner gets today's behavior, with surplus.
//
// The alternative (default-reject) fails SILENTLY and EXPENSIVELY: one bad triage
// run would empty a learner's word bank with no error anywhere, and nothing
// downstream can tell "the judge rejected these" from "the judge never ran". A
// surplus leaf costs a learner one drill they did not need. A missing leaf costs
// them material they will never be shown again. Those are not symmetric, so the
// failure direction is not a toss-up.
//
// ==== WHAT THIS FILE DOES NOT DO ====
// It does not author the criteria. `prompts/agent_leaf_triage.md` is SCOTT'S — it
// lifts the Qualification gate, the Necessity gate, and the chose-vs-fixed /
// extraneous test out of the leaf-gate contract into a standalone judge. Until
// that file exists this module no-ops (see FAIL-OPEN above), which is exactly why
// the backend can ship before the prompt does.
// =====================================================================
'use strict';

const { isFlagOn } = require('./feature-flags.js');  // one flag reader: 1/true/yes/on all mean on

const fs = require('fs');
const path = require('path');

const PROMPT_PATH = path.join(__dirname, '..', 'prompts', 'agent_leaf_triage.md');

const TOOL_NAME = 'triage_leaves';

// Scott's reason vocabulary, verbatim from #285. A reason outside this set is
// recorded as-is rather than rejected: the verdict is what gates the bank, and a
// judge inventing a new reason is a prompt observation for Scott, not a failed run.
const REASONS = [
  'extraneous-example-figure',
  'computed-result',
  'fails-qualification',
  'not-necessary',
  'derivable',
];

const TRIAGE_TOOL = {
  name: TOOL_NAME,
  description: 'Return one keep/reject verdict for EVERY candidate leaf in this unit. '
    + 'Judge each leaf against the Qualification and Necessity gates. Do not add, '
    + 'rename, or omit leaves — every leaf_key you were given must appear exactly once.',
  input_schema: {
    type: 'object',
    properties: {
      verdicts: {
        type: 'array',
        description: 'One entry per candidate leaf, in any order.',
        items: {
          type: 'object',
          properties: {
            leaf_key: { type: 'string', description: 'The leaf_key exactly as given.' },
            verdict: { type: 'string', enum: ['keep', 'reject'] },
            reason: {
              type: 'string',
              enum: REASONS,
              // Scott's prompt: "on a reject, `reason` is one of the five above; on a
              // keep, no reason is required." The earlier wording here asked for a
              // reason on keeps too, which the enum cannot express — every value in it
              // names a FAILURE. A model trying to satisfy both would have had to
              // attach a rejection reason to a leaf it kept.
              description: 'Why it was REJECTED. Omit on a keep — every value here names a gate the leaf failed.',
            },
          },
          required: ['leaf_key', 'verdict'],
        },
      },
    },
    required: ['verdicts'],
  },
};

// Flag + mode. Read PER CALL so Render can flip them without a code change.
function isEnabled() {
  return isFlagOn('LEAF_TRIAGE_ENABLED');
}

// Scott's open decision, with his stated lean as the default.
//   'auto' — rejects are excluded from the word bank (his lean: "a step to just go through")
//   'flag' — verdicts are RECORDED but not applied; the bank fills as today, and the
//            reject list is there for him to review at approval
// He explicitly offered "start flag, move to auto once the criteria prove out", so
// both exist and the switch is one env var, not a rebuild.
function triageMode() {
  // Same forgiveness as the on/off flags: case and whitespace must not decide
  // whether Scott's rejects are applied.
  const raw = (process.env.LEAF_TRIAGE_MODE || '').trim().toLowerCase();
  return raw === 'flag' ? 'flag' : 'auto';
}

let _promptMissingLogged = false;
function loadTriagePrompt(logger = console) {
  try {
    return fs.readFileSync(PROMPT_PATH, 'utf8');
  } catch (e) {
    // Logged ONCE per process: this fires on every carve until Scott's prompt
    // lands, and a per-carve error would train everyone to ignore the channel.
    if (!_promptMissingLogged) {
      _promptMissingLogged = true;
      logger.warn(
        '[leaf-triage] prompts/agent_leaf_triage.md is missing — triage is a no-op '
        + 'and every minted leaf stays a candidate (fail-open). Scott authors this prompt (#285).',
      );
    }
    return null;
  }
}

// The judge's input for ONE unit: the principle, the derivation path, and the
// unit's full candidate leaf set. Deliberately does NOT include the other units —
// Necessity is judged against THIS principle, and handing over the whole carve
// would let the judge reject a leaf because some other unit already covers it,
// which is a different (and unauthored) criterion.
function renderUnitForTriage(unit) {
  const branch = unit.canonical_branch || {};
  const leaves = Array.isArray(unit.leaves) ? unit.leaves : [];
  const lines = leaves.map((l) => {
    const cls = l.class ? ` | class: ${l.class}` : '';   // Scott's Decomposer add; absent today
    const kind = l.kind ? ` | kind: ${l.kind}` : '';
    return `- leaf_key: ${l.leaf_key}${cls}${kind}\n  cue (label): ${l.label ?? '(none)'}\n  answer: ${l.canonical_text ?? '(none)'}`;
  });
  const derivation = Array.isArray(unit.derivation_path)
    ? unit.derivation_path.map((s, i) => `  ${i + 1}. ${typeof s === 'string' ? s : JSON.stringify(s)}`).join('\n')
    : '  (none authored)';
  return `# UNIT ${unit.unit_id}\n`
    + `principle: ${branch.label ?? unit.label ?? '(unlabeled)'}\n`
    + `canonical: ${branch.canonical_text ?? '(none)'}\n`
    + `\n## derivation path\n${derivation}\n`
    + `\n## candidate leaves (${leaves.length})\n${lines.join('\n')}\n`;
}

// Pull the tool input out of a callModelWithTool response.
function extractVerdicts(message) {
  const block = (message && Array.isArray(message.content) ? message.content : [])
    .find((b) => b && b.type === 'tool_use' && b.name === TOOL_NAME);
  if (!block || !block.input || !Array.isArray(block.input.verdicts)) return null;
  return block.input.verdicts;
}

// Apply one unit's verdicts onto its leaves. PURE.
//
// Two guards that matter, both silent-and-expensive if missed:
//   - a verdict for a leaf_key that was not in the unit is DROPPED. The judge
//     hallucinating a key must never mint or reject something that does not exist.
//   - a leaf with no verdict stays 'candidate' — which is KEEP. A judge that
//     returns 8 verdicts for 10 leaves loses nothing.
function applyVerdicts(unit, verdicts, at) {
  const leaves = Array.isArray(unit.leaves) ? unit.leaves : [];
  const valid = new Set(leaves.map((l) => l && l.leaf_key).filter(Boolean));
  const byKey = new Map();
  let unknownKeys = 0;
  for (const v of verdicts || []) {
    if (!v || typeof v.leaf_key !== 'string') continue;
    if (!valid.has(v.leaf_key)) { unknownKeys += 1; continue; }
    if (v.verdict !== 'keep' && v.verdict !== 'reject') continue;
    byKey.set(v.leaf_key, v);
  }
  let kept = 0;
  let rejected = 0;
  const nextLeaves = leaves.map((leaf) => {
    const v = byKey.get(leaf && leaf.leaf_key);
    if (!v) return leaf;                       // untriaged -> stays 'candidate' -> keep
    if (v.verdict === 'keep') kept += 1; else rejected += 1;
    return {
      ...leaf,
      // Rides inside the existing master_decomposition JSON — leaf objects are
      // additionalProperties:true in schemas/master_gameplan.json, so no migration
      // and no schema change. (Scott asked this be confirmed; it is.)
      triage: { status: v.verdict, reason: v.reason || null, at },
    };
  });
  return {
    unit: { ...unit, leaves: nextLeaves },
    kept,
    rejected,
    untriaged: leaves.length - kept - rejected,
    unknownKeys,
  };
}

// -----------------------------------------------------------------------------
// triageDecomposition — the standing step. Runs per unit, over its candidates.
//
// Returns { units, ran, stats }. `units` is ALWAYS a usable decomposition: on any
// failure it is the input, unchanged. The caller stores it either way, so triage
// can never be the reason a carve fails to persist.
// -----------------------------------------------------------------------------
async function triageDecomposition(deps, { projectId, userId = null, units, logger = console }) {
  const stats = {
    units: 0, kept: 0, rejected: 0, untriaged: 0, failedUnits: 0, unknownKeys: 0, flagged: [],
  };
  if (!isEnabled()) return { units, ran: false, reason: 'disabled', stats };
  if (!Array.isArray(units) || !units.length) return { units, ran: false, reason: 'no_units', stats };
  if (typeof deps.callModelWithTool !== 'function') {
    logger.error('[leaf-triage] no callModelWithTool dep — skipping (fail-open)');
    return { units, ran: false, reason: 'no_model_dep', stats };
  }

  const basePrompt = loadTriagePrompt(logger);
  if (!basePrompt) return { units, ran: false, reason: 'no_prompt', stats };

  const at = new Date().toISOString();
  const out = [];
  for (const unit of units) {
    const leaves = Array.isArray(unit && unit.leaves) ? unit.leaves : [];
    if (!leaves.length) { out.push(unit); continue; }
    stats.units += 1;

    let message;
    try {
      // eslint-disable-next-line no-await-in-loop
      message = await deps.callModelWithTool(
        basePrompt,
        [{ role: 'user', content: renderUnitForTriage(unit) }],
        TRIAGE_TOOL,
        {
          tool_choice: { type: 'tool', name: TOOL_NAME },
          // Ruling #122: the learner's school's AI. Routing only — the usage row stays
          // ownerless, as before, so triage does not newly count toward the spend cap.
          userId,
          meterWithoutOwner: true,
        },
      );
    } catch (e) {
      // FAIL-OPEN, per unit: this unit's leaves all stay candidates (kept).
      stats.failedUnits += 1;
      logger.error(`[leaf-triage] unit=${unit.unit_id} project=${projectId} call failed: ${e.message}`);
      out.push(unit);
      continue;
    }

    const verdicts = extractVerdicts(message);
    if (!verdicts) {
      stats.failedUnits += 1;
      logger.error(`[leaf-triage] unit=${unit.unit_id} project=${projectId} returned no usable verdicts`);
      out.push(unit);
      continue;
    }

    const applied = applyVerdicts(unit, verdicts, at);
    stats.kept += applied.kept;
    stats.rejected += applied.rejected;
    stats.untriaged += applied.untriaged;
    stats.unknownKeys += applied.unknownKeys;

    // Item 4 — the count QA signal. Because triage ALWAYS runs, "still too many
    // leaves after triage" becomes meaningful in a way a mint-time threshold never
    // was. This only FLAGS for Scott at approval; it never drops anything.
    const total = applied.kept + applied.rejected + applied.untriaged;
    if (applied.kept > KEEP_COUNT_FLAG || (total >= 4 && applied.rejected / total > REJECT_RATIO_FLAG)) {
      stats.flagged.push({
        unit_id: unit.unit_id, kept: applied.kept, rejected: applied.rejected, total,
      });
    }
    out.push(applied.unit);
  }

  logger.log(
    `[leaf-triage] project=${projectId} mode=${triageMode()} units=${stats.units} `
    + `kept=${stats.kept} rejected=${stats.rejected} untriaged=${stats.untriaged} `
    + `failedUnits=${stats.failedUnits} flagged=${stats.flagged.length}`,
  );
  return { units: out, ran: true, stats };
}

// [SCOTT-tunable] QA thresholds for the approval-time flag. Deliberately loose —
// this is a "look at this one" signal, not a gate, and a noisy flag gets ignored.
const KEEP_COUNT_FLAG = 12;
const REJECT_RATIO_FLAG = 0.6;

// -----------------------------------------------------------------------------
// isLeafKept — THE single read used by the Fluency population filter.
//
// Everything routes through here so there is exactly one definition of "kept" in
// the codebase. Read it as: only an explicit reject, in auto mode, is excluded.
// -----------------------------------------------------------------------------
function isLeafKept(leaf, mode = triageMode()) {
  if (mode === 'flag') return true;              // verdicts recorded, not applied
  const status = leaf && leaf.triage && leaf.triage.status;
  return status !== 'reject';                    // candidate / keep / absent / junk -> kept
}

module.exports = {
  triageDecomposition,
  applyVerdicts,
  renderUnitForTriage,
  extractVerdicts,
  isLeafKept,
  isEnabled,
  triageMode,
  loadTriagePrompt,
  TRIAGE_TOOL,
  TOOL_NAME,
  REASONS,
  KEEP_COUNT_FLAG,
  REJECT_RATIO_FLAG,
};
