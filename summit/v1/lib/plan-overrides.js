// =====================================================================
// plan-overrides.js — the learner's edits to a proposed plan (#315). PURE.
// =====================================================================
// IN ONE LINE: takes a compiled draft gameplan plus "the learner cut these cards
// and these movements, and pulled this one back" and returns a NEW gameplan with
// those choices applied — so the plan the learner approved is the plan that runs.
//
// WHERE IT SITS: between the plan render and approve. The screen shows the
// post-override plan; approve promotes the post-override gameplan. Nothing here
// touches projects.master_decomposition — Scott's hard constraint on #315:
//   "all edits are PER-SESSION OVERRIDES. Do NOT write back into
//    projects.master_decomposition (shared across every session of the project —
//    one learner's cut must not change the plan for everyone)."
// The containment is structural, not a promise: this module is handed a gameplan
// and returns a gameplan. It has no DB access with which to violate the rule.
//
// ==== WHY THE OVERRIDES RIDE THE EXISTING FIELDS ====
// A suppressed card becomes a dropped_leaf_keys entry; a cut movement becomes
// status:'not_covered' plus removal from the curriculum. Both fields already have
// their consumers wired: the fluency word bank reads dropped_leaf_keys straight
// through at approve (server.js → db.writeCanonicalFluencyNodes) and the
// dependency validator already honours status. A separate overrides blob would
// mean teaching that same consumer set a second vocabulary for the same idea.
// `source: 'learner'` is what keeps Scott's QA read intact — he needs to tell his
// Architect's curation apart from the learner's after the fact.
//
// ==== THE DEPENDENCY GUARD LIVES HERE, NOT IN THE VALIDATOR ====
// AUDIT: marking a unit untaught makes it BOTH orphan-exempt and
// dependency-SATISFYING (master-gameplan-schema.js:118-131, :347). That is correct
// for the elected-skip case it was built for — the learner already owns the unit —
// but it means a plan whose u4 depends on a CUT u3 validates perfectly clean. So
// the validator cannot be the thing that catches Scott's "must be
// dependency-guarded". cascadeFor() is that thing, and the UI must call it BEFORE
// applying a movement cut. If a future caller applies a cut without it, nothing
// downstream will complain — which is precisely why this note is here.
// =====================================================================
'use strict';

// The mastery marks, from the schema module so this file cannot drift from the
// validator's idea of what they are.
const { MASTERY_MARKS } = require('./master-gameplan-schema.js');

const EMPTY_OVERRIDES = Object.freeze({
  suppressedLeafKeys: Object.freeze([]),
  cutUnitIds: Object.freeze([]),
  restoredLeafKeys: Object.freeze([]),
});

function asArray(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : [];
}

function unitsOf(gameplan) {
  const d = gameplan && gameplan.decomposition;
  return Array.isArray(d) ? d.filter((u) => u && typeof u.unit_id === 'string') : [];
}

// -----------------------------------------------------------------------------
// dependentsOf — the units that name `unitId` in their depends_on. DIRECT only.
// -----------------------------------------------------------------------------
function dependentsOf(unitId, decomposition) {
  const units = Array.isArray(decomposition) ? decomposition : [];
  return units
    .filter((u) => u && Array.isArray(u.depends_on) && u.depends_on.includes(unitId))
    .map((u) => u.unit_id)
    .filter((id) => typeof id === 'string');
}

// -----------------------------------------------------------------------------
// cascadeFor — everything that must go if `unitId` goes, INCLUDING itself.
//
// Transitive on purpose: Scott's example graph has u5 depending on u4 and u4 on u3,
// so a one-level walk would cut u3 and u4 and leave u5 depending on a unit nobody
// teaches. The `seen` set is also the cycle guard — a hand-edited or legacy gameplan
// can carry a cycle the schema would reject, and an unguarded walk would hang the
// request rather than render a plan.
// -----------------------------------------------------------------------------
function cascadeFor(unitId, decomposition) {
  const seen = new Set([unitId]);
  const queue = [unitId];
  while (queue.length) {
    const current = queue.shift();
    for (const dependent of dependentsOf(current, decomposition)) {
      if (!seen.has(dependent)) {
        seen.add(dependent);
        queue.push(dependent);
      }
    }
  }
  return [...seen];
}

// -----------------------------------------------------------------------------
// applyOverrides(gameplan, overrides) → a NEW gameplan
//
// overrides: { suppressedLeafKeys, cutUnitIds, restoredLeafKeys } — all optional.
// Unknown keys are DISCARDED rather than erroring: after the Architect re-proposes,
// an override can name a leaf_key that no longer exists, and a throw there would
// dead-end the screen on a plan the learner can still see.
// -----------------------------------------------------------------------------
function applyOverrides(gameplan, overrides) {
  // Deep clone up front. The caller merged the STORED master_decomposition into this
  // object to render it; mutating in place would edit the shared read and could carry
  // a learner's cut into something that writes it back.
  const plan = JSON.parse(JSON.stringify(gameplan && typeof gameplan === 'object' ? gameplan : {}));
  const o = overrides && typeof overrides === 'object' ? overrides : EMPTY_OVERRIDES;

  const restored = new Set(asArray(o.restoredLeafKeys));
  // RESTORE BEATS SUPPRESS. Only reachable if the two lists disagree, and the safe
  // direction is keeping the card: a card that should have gone gets drilled, rather
  // than one the learner explicitly asked back for silently vanishing.
  const suppressed = asArray(o.suppressedLeafKeys).filter((k) => !restored.has(k));
  const cutRequested = new Set(asArray(o.cutUnitIds));

  const units = unitsOf(plan);
  const unitIds = new Set(units.map((u) => u.unit_id));
  const cut = new Set([...cutRequested].filter((id) => unitIds.has(id)));

  // Which unit owns which leaf — needed to stamp unit_id on a learner drop, and to
  // discard a suppression naming a leaf that no longer exists.
  const unitByLeafKey = new Map();
  for (const u of units) {
    for (const leaf of (Array.isArray(u.leaves) ? u.leaves : [])) {
      if (leaf && typeof leaf.leaf_key === 'string') unitByLeafKey.set(leaf.leaf_key, u.unit_id);
    }
  }

  // RESTORING A CARD UN-CUTS ITS MOVEMENT. Without this the card comes back into a
  // movement nothing teaches: it is neither dropped nor scheduled, so it renders
  // nowhere and is never drilled — the learner asks for a card back and silently
  // does not get it. Runs BEFORE the cut set is used for anything.
  for (const leafKey of restored) {
    const owner = unitByLeafKey.get(leafKey);
    if (owner) cut.delete(owner);
  }

  // ---- cards -----------------------------------------------------------------
  const existing = Array.isArray(plan.dropped_leaf_keys) ? plan.dropped_leaf_keys : [];
  const kept = existing.filter((d) => d && typeof d.leaf_key === 'string' && !restored.has(d.leaf_key));
  const alreadyDropped = new Set(kept.map((d) => d.leaf_key));
  for (const leafKey of suppressed) {
    if (alreadyDropped.has(leafKey)) continue;
    if (!unitByLeafKey.has(leafKey)) continue;   // stale key from a re-propose — discard
    kept.push({
      leaf_key: leafKey,
      unit_id: unitByLeafKey.get(leafKey),
      reason: 'you removed this card from the plan',
      source: 'learner',
    });
    alreadyDropped.add(leafKey);
  }
  if (!cut.size) {
    plan.dropped_leaf_keys = kept;
    return plan;
  }

  // A CUT MOVEMENT'S CARDS MUST BE DROPPED TOO, not just left on an unscheduled unit.
  // AUDIT: db.writeCanonicalFluencyNodes walks EVERY unit in the decomposition and
  // filters only on dropped_leaf_keys — it never looks at `status`. So without this,
  // cutting a movement removes it from the teaching plan while its whole card set
  // still lands in the fluency deck: the learner drills exactly what they removed,
  // and cut CARDS behave one way while cut MOVEMENTS behave another.
  for (const u of units) {
    if (!cut.has(u.unit_id)) continue;
    for (const leaf of (Array.isArray(u.leaves) ? u.leaves : [])) {
      if (!leaf || typeof leaf.leaf_key !== 'string') continue;
      if (alreadyDropped.has(leaf.leaf_key)) continue;
      kept.push({
        leaf_key: leaf.leaf_key,
        unit_id: u.unit_id,
        reason: 'you removed this movement from the plan',
        source: 'learner',
      });
      alreadyDropped.add(leaf.leaf_key);
    }
  }
  plan.dropped_leaf_keys = kept;

  // ---- movements --------------------------------------------------------------
  // The mark, not deletion. The unit stays in the decomposition so its cards remain
  // findable by the restore box and so the record of what was carved is intact; what
  // changes is that nothing teaches it and the validator stops requiring that.
  //
  // 'not_covered', NOT 'skipped' (Taylor 2026-08-24). Both exempt the unit from
  // coverage, but 'skipped' asserts the diagnostic PROVED the learner owns the material,
  // and a learner saying "don't teach me this" proves nothing of the kind. Writing the
  // mastery mark here would let any later consumer read a preference as an assessment —
  // and skip teaching something the learner never learned, silently.
  for (const u of plan.decomposition) {
    // Only marks a unit that does not ALREADY carry a mastery mark. If the diagnostic
    // verified this unit and the learner then also cut it, the verification is real
    // evidence about the learner and overwriting it would destroy that record to say
    // something weaker. Either mark exempts it from coverage, so the cut still lands.
    if (u && cut.has(u.unit_id) && !MASTERY_MARKS.has(u.status)) u.status = 'not_covered';
  }

  const curriculum = Array.isArray(plan.curriculum) ? plan.curriculum : [];
  plan.curriculum = curriculum
    .map((s) => ({ ...s, units: (Array.isArray(s.units) ? s.units : []).filter((id) => !cut.has(id)) }))
    // A session emptied by the cuts is DROPPED, not kept as an empty rung — an empty
    // session would still be scheduled and would teach nothing.
    .filter((s) => s.units.length > 0);

  return plan;
}

module.exports = { dependentsOf, cascadeFor, applyOverrides, EMPTY_OVERRIDES };
