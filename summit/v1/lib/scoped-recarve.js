// =====================================================================
// Scoped re-carve — the Architect flags a gap, the Decomposer fills it (#288 item 4).
// =====================================================================
// IN ONE LINE: when the learner names something the carve never held, the
// Architect flags it, the Decomposer generates JUST that node from the source, and
// it is grafted into the persisted decomposition — bounded, and never fabricated.
//
// WHY IT IS THE DECOMPOSER AND NOT THE ARCHITECT: Scott's frame, unchanged since
// #276 — the Decomposer generates, the Architect curates. The Architect never
// authors. A flag is a REQUEST for material, not the material.
//
// THIS EXTENDS BANKED-REACH (#276 item 6). That channel already exists for A3 to
// reach mid-session; this makes the same flag -> Decomposer -> graft path fire at
// DESIGN time, from the Architect. Same channel, new caller.
//
// ==== TWO GUARANTEES, BOTH LOAD-BEARING ====
//
// 1. NEVER FABRICATED. If the flagged material is not in the source, the
//    Decomposer returns OUT OF SCOPE and nothing is grafted. A learner asking for
//    something the source does not teach must get "that is not in this material",
//    not a plausible invention. This is the one failure mode that would be
//    invisible to everyone and fatal to the product's claim.
//
// 2. BOUNDED. Attempts are capped, same posture as the #273 decompose retry cap.
//    An unmet flag is RETURNED as unmet and surfaced — never retried forever, and
//    never silently dropped, which would leave the learner's correction ignored
//    with no trace.
//
// ==== WHAT THIS FILE DOES NOT DO ====
// It does not loop, and it does not persist. Re-invoking the Architect to
// re-compile and re-display after a graft is #288 item 3 (the display + confirm
// loop), which is not built. This module is the ENGINE that loop will call: pass
// it `attempts`, read `attempts` back, keep the durable count wherever the loop
// keeps its state. Building a column for it now would guess at item 3's shape.
//
// The scoped-recall PROMPT is Scott's (a Decomposer addendum, gated on his desktop
// per #288). Absent it, this returns no_prompt and grafts nothing.
// =====================================================================
'use strict';

const fs = require('fs');
const path = require('path');

const { isFlagOn } = require('./feature-flags.js');
const MASTER_GAMEPLAN_SCHEMA = require('../schemas/master_gameplan.json');

const BASE_PROMPT_PATH = path.join(__dirname, '..', 'prompts', 'agent_master_decomposer.md');
const ADDENDUM_PATH = path.join(__dirname, '..', 'prompts', 'agent_master_decomposer_scoped_recall.md');

const TOOL_NAME = 'scoped_recarve';

// Total scoped-recall attempts for ONE flag before it is returned unmet. Small on
// purpose: unlike a whole-source carve, a scoped recall that fails twice is
// telling you the material is not there, and a third call is unlikely to disagree.
// [SCOTT-tunable]
const MAX_ATTEMPTS = 3;

// =====================================================================
// GRAFT_UNIT_SCHEMA — DERIVED from master_gameplan.json, never hand-rolled.
// =====================================================================
// This block used to be a hand-typed copy of the decomposition-unit shape whose
// own description said "same shape as a decomposition unit" — and it wasn't. It
// silently fell behind the master schema, and the intent-check pass on #320
// caught the cost: `open_question` had been added to every other path that mints
// a node, and a graft could never carry one. Grafts are minted for exactly the
// material the original carve MISSED, which is where Agent 3 improvising an
// opening question is least affordable.
//
// Deriving means the next field added to a unit arrives here for free. The two
// local departures below are deliberate and each says why; everything else
// follows the master.
const GRAFT_UNIT_SCHEMA = (() => {
  const unit = JSON.parse(JSON.stringify(
    MASTER_GAMEPLAN_SCHEMA.properties.decomposition.items,
  ));
  unit.description = 'The single new unit. Same shape as a decomposition unit — '
    + 'this schema is derived from that one, so it cannot drift out of step.';

  // Local: the collision rule a graft has and a fresh carve does not. It is being
  // inserted into a decomposition that already exists.
  unit.properties.unit_id = {
    ...unit.properties.unit_id,
    description: 'Must not collide with any existing unit_id or leaf_key.',
  };
  unit.properties.depends_on = {
    ...unit.properties.depends_on,
    description: 'unit_ids that already exist in the decomposition. Do not invent dependencies.',
  };
  // Local: not on the master unit (which is additionalProperties:true, so this has
  // always been legal — just undeclared). Declared here because the scoped-recall
  // addendum asks for it by name.
  unit.properties.teaching_text = { type: 'string' };

  unit.required = ['unit_id', 'label', 'depends_on'];
  if (unit.properties.canonical_branch) {
    unit.properties.canonical_branch.required = ['label', 'canonical_text'];
  }
  // Local: STRICTER than the master, and kept that way. A graft is generated to
  // fill a known gap, so a leaf arriving with no canonical_text is a leaf nothing
  // can ever be graded against — worth rejecting here even though the master
  // tolerates it for legacy carves.
  if (unit.properties.leaves && unit.properties.leaves.items) {
    unit.properties.leaves.items.required = ['leaf_key', 'label', 'canonical_text'];
  }
  // #320, and the whole reason this block was rewritten: a graft mints a node, so
  // it is held to the same open-question rule as any other mint — behind the same
  // flag, flipping on the same day Scott's Decomposer publishes. Accepted always
  // (it rides in from the master's properties), required only with the flag on.
  // #332 — and `tension` with it, on the same flag. A graft is minted for exactly
  // the material the original carve MISSED, which is where an improvised opening bet
  // is least affordable. The field itself rides in free (this schema derives from the
  // master); only the requirement needs stating.
  if (isFlagOn('OPEN_QUESTION_REQUIRED')) unit.required.push('open_question', 'tension');
  return unit;
})();

const RECARVE_TOOL = {
  name: TOOL_NAME,
  description: 'Generate ONE node for the named gap, from the source material, and nothing else. '
    + 'If the source does not teach it, return status="out_of_scope" and no unit — never invent '
    + 'a node to satisfy the request.',
  input_schema: {
    type: 'object',
    properties: {
      status: {
        type: 'string',
        enum: ['ok', 'out_of_scope'],
        description: 'ok = the source teaches this and the unit below carves it. '
          + 'out_of_scope = the source does not teach it; omit `unit`.',
      },
      out_of_scope_note: {
        type: 'string',
        description: 'On out_of_scope: one plain sentence the learner can be shown about why '
          + 'this is not in the material. Never a guess at what the answer would be.',
      },
      unit: GRAFT_UNIT_SCHEMA,
      links: {
        type: 'array',
        description: 'Build-layer links from the new unit to existing ones (#258 shape).',
        items: {
          type: 'object',
          properties: {
            from_unit_id: { type: 'string' },
            to_unit_id: { type: 'string' },
            statement: { type: 'string' },
          },
          required: ['from_unit_id', 'to_unit_id', 'statement'],
        },
      },
    },
    required: ['status'],
  },
};

function isEnabled() {
  return isFlagOn('SCOPED_RECARVE_ENABLED');
}

let _promptMissingLogged = false;
function loadRecallPrompt(logger = console) {
  try {
    // The addendum RIDES the live Decomposer prompt rather than replacing it: the
    // carving standards, the leaf gates and the cue discipline all still apply to a
    // scoped recall. A standalone prompt would be a second place for those rules to
    // drift out of step.
    const base = fs.readFileSync(BASE_PROMPT_PATH, 'utf8');
    const addendum = fs.readFileSync(ADDENDUM_PATH, 'utf8');
    return `${base}\n\n${addendum}`;
  } catch (e) {
    if (!_promptMissingLogged) {
      _promptMissingLogged = true;
      logger.warn(
        '[scoped-recarve] prompts/agent_master_decomposer_scoped_recall.md is missing — '
        + 'scoped recall is a no-op and every flag returns unmet. Scott authors this addendum (#288).',
      );
    }
    return null;
  }
}

// -----------------------------------------------------------------------------
// graftUnit — fold ONE new unit into the persisted decomposition. PURE.
//
// Returns { ok, decomposition, links, reason }. On ANY validation failure it
// returns ok:false with the ORIGINAL decomposition untouched — a malformed graft
// must never half-apply, because the result is persisted and a decomposition with
// a dangling dependency breaks the Architect's compile for every later session.
//
// The three things checked are exactly Scott's constraints: "keys stay
// unique/disjoint; deps point at existing nodes".
// -----------------------------------------------------------------------------
function graftUnit(decomposition, links, unit, newLinks = []) {
  const units = Array.isArray(decomposition) ? decomposition : [];
  const existingLinks = Array.isArray(links) ? links : [];

  if (!unit || typeof unit.unit_id !== 'string' || !unit.unit_id) {
    return { ok: false, reason: 'no_unit_id', decomposition: units, links: existingLinks };
  }

  // Every identifier already in play. unit_ids and leaf_keys share ONE namespace —
  // a collision between them is already rejected at master-write time
  // (master-gameplan-schema), so allowing one here would produce a decomposition
  // that can never be promoted.
  const taken = new Set();
  for (const u of units) {
    if (u && typeof u.unit_id === 'string') taken.add(u.unit_id);
    for (const l of (Array.isArray(u && u.leaves) ? u.leaves : [])) {
      if (l && typeof l.leaf_key === 'string') taken.add(l.leaf_key);
    }
  }

  if (taken.has(unit.unit_id)) {
    return { ok: false, reason: 'unit_id_collision', decomposition: units, links: existingLinks };
  }
  const newLeaves = Array.isArray(unit.leaves) ? unit.leaves : [];
  const seenLeaf = new Set();
  for (const l of newLeaves) {
    const k = l && l.leaf_key;
    if (typeof k !== 'string' || !k) {
      return { ok: false, reason: 'leaf_missing_key', decomposition: units, links: existingLinks };
    }
    // Collides with the wider gameplan, OR with another leaf in this same unit.
    if (taken.has(k) || seenLeaf.has(k)) {
      return { ok: false, reason: 'leaf_key_collision', decomposition: units, links: existingLinks };
    }
    seenLeaf.add(k);
  }

  // Dependencies must resolve. A dangling depends_on is the expensive one: it
  // passes here, persists, and then breaks sequencing later with no obvious cause.
  const unitIds = new Set(units.map((u) => u && u.unit_id).filter(Boolean));
  for (const dep of (Array.isArray(unit.depends_on) ? unit.depends_on : [])) {
    if (!unitIds.has(dep)) {
      return { ok: false, reason: 'dangling_dependency', decomposition: units, links: existingLinks };
    }
  }

  // Link endpoints must resolve too, against the decomposition INCLUDING the new
  // unit (a link from the new node to an existing one is the normal case).
  // The new unit counts as a valid endpoint: a link FROM the new node TO an
  // existing one is the normal case. (Set.add returns the set; unitIds is local.)
  const withNew = unitIds.add(unit.unit_id);
  const graftedLinks = [];
  for (const link of (Array.isArray(newLinks) ? newLinks : [])) {
    if (!link || !withNew.has(link.from_unit_id) || !withNew.has(link.to_unit_id)) {
      return { ok: false, reason: 'link_endpoint_unknown', decomposition: units, links: existingLinks };
    }
    if (link.from_unit_id === link.to_unit_id) {
      return { ok: false, reason: 'link_self_reference', decomposition: units, links: existingLinks };
    }
    graftedLinks.push(link);
  }

  return {
    ok: true,
    reason: null,
    // APPENDED, not spliced in at a position. Teaching ORDER is the Architect's job
    // (it re-compiles after a graft); array position here carries no meaning and
    // guessing at one would be the Decomposer curating, which it never does.
    decomposition: [...units, unit],
    links: [...existingLinks, ...graftedLinks],
  };
}

function renderFlagRequest(flag, decomposition) {
  const existing = (Array.isArray(decomposition) ? decomposition : [])
    .map((u) => `- ${u.unit_id}: ${u.label || '(unlabeled)'}`)
    .join('\n');
  const missing = typeof flag === 'string' ? flag : (flag && flag.missing) || '';
  const why = (flag && flag.why) ? `\nWhy the learner asked for it: ${flag.why}\n` : '';
  return '# SCOPED RECALL\n'
    + 'Generate ONE node for the gap named below, from the source material, and nothing else.\n'
    + 'If the source does not teach it, return status="out_of_scope". Do not invent a node.\n'
    + `\n## the gap\n${missing}\n${why}`
    + '\n## nodes that already exist (do not duplicate; depends_on must name one of these)\n'
    + `${existing || '(none)'}\n`;
}

// -----------------------------------------------------------------------------
// requestScopedRecarve — one flag, up to MAX_ATTEMPTS tries, then unmet.
//
// Returns { met, status, decomposition, links, attempts, reason, note }.
//   met:false + status:'out_of_scope' — the source does not teach it. TERMINAL:
//     not retried, because a second ask cannot make the material appear. The note
//     is what the learner should be shown.
//   met:false + status:'unmet' — attempts ran out, or the graft never validated.
//     SURFACE THIS. A silently dropped flag is a learner correction that vanished.
// -----------------------------------------------------------------------------
async function requestScopedRecarve(deps, {
  projectId, userId = null, flag, decomposition, links = [], attempts = 0, logger = console,
}) {
  const unchanged = { decomposition, links, attempts };
  if (!isEnabled()) return { met: false, status: 'disabled', reason: 'disabled', ...unchanged };
  if (typeof deps.callModelWithTool !== 'function') {
    logger.error('[scoped-recarve] no callModelWithTool dep');
    return { met: false, status: 'unmet', reason: 'no_model_dep', ...unchanged };
  }
  const missing = typeof flag === 'string' ? flag : (flag && flag.missing);
  if (!missing) return { met: false, status: 'unmet', reason: 'empty_flag', ...unchanged };

  // deps.loadRecallPrompt: test seam only (Scott's addendum may not be on disk).
  const prompt = (typeof deps.loadRecallPrompt === 'function' ? deps.loadRecallPrompt : loadRecallPrompt)(logger);
  if (!prompt) return { met: false, status: 'unmet', reason: 'no_prompt', ...unchanged };

  let used = attempts;
  let lastReason = null;

  while (used < MAX_ATTEMPTS) {
    used += 1;
    let message;
    try {
      // eslint-disable-next-line no-await-in-loop
      message = await deps.callModelWithTool(
        prompt,
        [{ role: 'user', content: renderFlagRequest(flag, decomposition) }],
        RECARVE_TOOL,
        {
          tool_choice: { type: 'tool', name: TOOL_NAME },
          // Ruling #122: the learner's school's AI. Routing only — ownerless usage row,
          // as before, so the re-carve does not newly count toward the spend cap.
          userId,
          meterWithoutOwner: true,
        },
      );
    } catch (e) {
      lastReason = 'call_failed';
      logger.error(`[scoped-recarve] project=${projectId} attempt=${used} call failed: ${e.message}`);
      continue;
    }

    const block = (message && Array.isArray(message.content) ? message.content : [])
      .find((b) => b && b.type === 'tool_use' && b.name === TOOL_NAME);
    if (!block || !block.input) { lastReason = 'no_tool_use'; continue; }
    const out = block.input;

    if (out.status === 'out_of_scope') {
      // TERMINAL, and deliberately not a retry. Guarantee 1: the honest answer is
      // "that is not in this material", and re-asking until the model relents is
      // exactly how a fabricated node would get in.
      logger.log(`[scoped-recarve] project=${projectId} OUT OF SCOPE: ${missing}`);
      return {
        met: false,
        status: 'out_of_scope',
        reason: null,
        note: out.out_of_scope_note || null,
        decomposition,
        links,
        attempts: used,
      };
    }

    const grafted = graftUnit(decomposition, links, out.unit, out.links);
    if (!grafted.ok) {
      // A bad graft IS retryable — it is usually a colliding key or a made-up
      // dependency, and the next attempt sees the same existing-node list again.
      lastReason = grafted.reason;
      logger.warn(`[scoped-recarve] project=${projectId} attempt=${used} graft rejected: ${grafted.reason}`);
      continue;
    }

    logger.log(
      `[scoped-recarve] project=${projectId} grafted unit=${out.unit.unit_id} `
      + `leaves=${(out.unit.leaves || []).length} attempts=${used}`,
    );
    return {
      met: true,
      status: 'ok',
      reason: null,
      decomposition: grafted.decomposition,
      links: grafted.links,
      attempts: used,
      unitId: out.unit.unit_id,
    };
  }

  // Guarantee 2: bounded, and the flag comes back UNMET rather than disappearing.
  logger.error(
    `[scoped-recarve] project=${projectId} UNMET after ${used} attempts `
    + `reason=${lastReason} flag="${missing}"`,
  );
  return { met: false, status: 'unmet', reason: lastReason || 'exhausted', decomposition, links, attempts: used };
}

module.exports = {
  requestScopedRecarve,
  graftUnit,
  renderFlagRequest,
  loadRecallPrompt,
  isEnabled,
  RECARVE_TOOL,
  TOOL_NAME,
  MAX_ATTEMPTS,
};
