// =====================================================================
// The learner-facing plan display (#288 item 3). PURE — no DB, no model call.
// =====================================================================
// IN ONE LINE: turns a compiled gameplan into "here's your plan: covering X, Y;
// skipping Z (you showed you know it)" — so the learner confirms or corrects
// something readable, never raw JSON.
//
// WHERE IT SITS: between COMPILE and COMMIT. The Architect finishes a proposal,
// this renders it, the learner CONFIRMS (the existing approve endpoint) or
// CORRECTS (an ordinary turn in the existing design chat, which re-invokes the
// Architect). Loop until confirm.
//
// ==== THE ARCHITECT AUTHORS NO PROSE HERE ====
// Scott's constraint, and it is the reason this is a deterministic renderer rather
// than a summarizing model call. The Architect's job is to sequence, size and
// curate; asking it to also narrate its plan would (a) spend a model call to
// restate structured data it already emitted, (b) let the narration drift from the
// plan it describes, which is the worst possible failure here — the learner would
// confirm a plan that differs from the one that gets committed. Every line below
// is derived from the gameplan itself, so the display cannot disagree with it.
//
// ==== WHY THE DROPS ARE SHOWN AT ALL ====
// A curated-away node is the one thing the learner is most likely to want back, and
// they cannot ask for something they were never told was removed. Showing drops
// with their reason is what makes the confirm meaningful rather than a rubber stamp.
// A drop with no reason renders as a drop with no reason — deliberately visible, so
// an unreviewable drop looks wrong instead of looking tidy.
//
// TONE is Scott's, from #288, and Taylor approved using it verbatim (2026-08-20):
//   "here's your plan: covering X, Y; skipping Z (you showed you know it)"
// =====================================================================
'use strict';

const planOverrides = require('./plan-overrides.js');

// A unit's display name. label is what the Architect and Decomposer both author for
// human consumption; unit_id is a key and is the last resort, never the first.
function unitLabel(unit) {
  if (!unit) return null;
  const label = typeof unit.label === 'string' ? unit.label.trim() : '';
  if (label) return label;
  const branch = unit.canonical_branch || {};
  const branchLabel = typeof branch.label === 'string' ? branch.label.trim() : '';
  if (branchLabel) return branchLabel;
  return typeof unit.unit_id === 'string' ? unit.unit_id : null;
}

// Join a list the way a person writes one. Kept here rather than inline because the
// display is assembled in several places and "a, b and c" vs "a, b, c" is the kind
// of inconsistency that makes generated text read as generated.
function humanList(items) {
  const list = items.filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

// -----------------------------------------------------------------------------
// renderPlan — the whole learner-facing view of a gameplan.
//
// Returns:
//   {
//     headline,            one sentence: what this plan covers
//     covering: [{ unit_id, label, session_index }]
//     skipping: [{ unit_id, label, reason }]
//     skippedCards: [{ leaf_key, label, reason }]
//     sessions: [{ session_index, units: [label] }]
//     unmetFlags: [{ missing, note }]
//     sessionCount, coveringCount, skippingCount
//   }
//
// STRUCTURED, not a prose blob. The frontend decides layout; a server that emitted
// finished HTML or markdown would put copy changes behind a deploy.
// -----------------------------------------------------------------------------
function renderPlan(gameplan) {
  const plan = gameplan && typeof gameplan === 'object' ? gameplan : {};
  const decomposition = Array.isArray(plan.decomposition) ? plan.decomposition : [];
  const curriculum = Array.isArray(plan.curriculum) ? plan.curriculum : [];

  const byId = new Map();
  for (const u of decomposition) {
    if (u && typeof u.unit_id === 'string') byId.set(u.unit_id, u);
  }

  // COVERING is read from `curriculum`, not from `decomposition`. The curriculum IS
  // the committed teaching plan; a unit carved but not scheduled is not being
  // covered, whether or not anyone remembered to list it under dropped_units.
  const covering = [];
  const sessions = [];
  for (const entry of curriculum) {
    if (!entry) continue;
    const unitIds = Array.isArray(entry.units) ? entry.units : [];
    const labels = [];
    for (const id of unitIds) {
      const label = unitLabel(byId.get(id)) || id;
      labels.push(label);
      covering.push({ unit_id: id, label, session_index: entry.session_index });
    }
    sessions.push({ session_index: entry.session_index, units: labels });
  }

  // SKIPPING. `reason` is required by the schema on a real drop, but a gameplan can
  // reach here hand-edited or from an older build, so an absent reason renders as
  // null and the frontend shows the drop without one — visible, not hidden.
  const dropped = Array.isArray(plan.dropped_units) ? plan.dropped_units : [];
  const skipping = dropped
    .filter((d) => d && typeof d.unit_id === 'string')
    .map((d) => ({
      unit_id: d.unit_id,
      label: unitLabel(byId.get(d.unit_id)) || d.unit_id,
      reason: typeof d.reason === 'string' && d.reason.trim() ? d.reason.trim() : null,
    }));

  // Individual dropped CARDS, surfaced separately from dropped units. A learner who
  // is fine skipping a whole topic may still want one specific fact kept, and
  // burying cards inside the unit list makes that uncorrectable.
  const leafLabelById = new Map();
  for (const u of decomposition) {
    for (const l of (Array.isArray(u && u.leaves) ? u.leaves : [])) {
      if (l && typeof l.leaf_key === 'string') leafLabelById.set(l.leaf_key, l.label || l.leaf_key);
    }
  }
  const droppedLeaves = Array.isArray(plan.dropped_leaf_keys) ? plan.dropped_leaf_keys : [];
  const skippedCards = droppedLeaves
    .filter((d) => d && typeof d.leaf_key === 'string')
    .map((d) => ({
      leaf_key: d.leaf_key,
      label: leafLabelById.get(d.leaf_key) || d.leaf_key,
      reason: typeof d.reason === 'string' && d.reason.trim() ? d.reason.trim() : null,
    }));

  // UNMET FLAGS (#288 item 4). A gap the learner asked for that the source does not
  // teach, or that the scoped re-carve could not fill. It MUST appear here: the one
  // thing worse than not having it is the learner's correction vanishing silently,
  // leaving them to assume it was handled.
  const flags = Array.isArray(plan.recarve_flags) ? plan.recarve_flags : [];
  const unmetFlags = flags
    .filter((f) => f && typeof f.missing === 'string' && f.missing.trim())
    .map((f) => ({ missing: f.missing.trim(), note: (typeof f.note === 'string' && f.note) || null }));

  // MOVEMENTS (#315). The same plan as `covering`, but shaped the way Scott asked for
  // it: each movement under its human title, with its KEPT cards as cue → kernel.
  //
  // Built from `curriculum` for the same reason `covering` is — the curriculum is the
  // teaching plan, and a unit carved but never scheduled is not part of it. A movement
  // whose unit is missing from the decomposition is OMITTED rather than rendered under
  // its unit_id: with decompose-split on, the Architect cannot emit `decomposition`
  // (master-gameplan-schema.js:60), so an unmerged draft would otherwise render as the
  // wall of raw ids Scott reported. Empty lets the screen fail soft; ids do not.
  const droppedLeafKeySet = new Set(
    (Array.isArray(plan.dropped_leaf_keys) ? plan.dropped_leaf_keys : [])
      .filter((d) => d && typeof d.leaf_key === 'string')
      .map((d) => d.leaf_key),
  );
  const movements = [];
  const seenUnits = new Set();
  for (const entry of curriculum) {
    for (const id of (Array.isArray(entry && entry.units) ? entry.units : [])) {
      const unit = byId.get(id);
      if (!unit || seenUnits.has(id)) continue;   // no label to show → not shown
      seenUnits.add(id);
      movements.push({
        unit_id: id,
        label: unitLabel(unit) || id,
        session_index: entry.session_index,
        // The cut guard's input, and it MUST be transitive. The server cascades
        // transitively (plan-overrides.cascadeFor), so a direct-only list here would
        // name u4 in the confirm dialog and then silently take u5 as well — the learner
        // would agree to lose one movement and lose two. Labels travel with the ids
        // because the dialog must never print a raw unit_id at the learner.
        dependents: planOverrides
          .cascadeFor(id, decomposition)
          .filter((depId) => depId !== id)
          .map((depId) => ({ unit_id: depId, label: unitLabel(byId.get(depId)) || depId })),
        cards: (Array.isArray(unit.leaves) ? unit.leaves : [])
          .filter((l) => l && typeof l.leaf_key === 'string' && !droppedLeafKeySet.has(l.leaf_key))
          .map((l) => ({
            leaf_key: l.leaf_key,
            cue: l.label || l.leaf_key,
            kernel: typeof l.canonical_text === 'string' ? l.canonical_text : null,
          })),
      });
    }
  }

  // RESTORABLE (#315) — the dropped cards, with enough on each to be searched by text
  // and put back under the right movement. Scott scoped the restore box as "search +
  // un-drop, no generation", so the whole candidate set ships with the plan and the
  // search never costs a model call.
  const restorable = [];
  for (const u of decomposition) {
    for (const l of (Array.isArray(u && u.leaves) ? u.leaves : [])) {
      if (!l || typeof l.leaf_key !== 'string' || !droppedLeafKeySet.has(l.leaf_key)) continue;
      restorable.push({
        leaf_key: l.leaf_key,
        cue: l.label || l.leaf_key,
        kernel: typeof l.canonical_text === 'string' ? l.canonical_text : null,
        unit_id: u.unit_id,
        unit_label: unitLabel(u) || u.unit_id,
      });
    }
  }

  return {
    headline: buildHeadline(covering, skipping),
    covering,
    skipping,
    movements,
    restorable,
    // STILL EMITTED. #315 drops the skipped-cards SECTION from the learner's screen,
    // not the data — Scott reads it for QA. The frontend stops rendering it; the
    // render keeps producing it.
    skippedCards,
    sessions,
    unmetFlags,
    sessionCount: sessions.length,
    coveringCount: covering.length,
    skippingCount: skipping.length,
  };
}

// Scott's sentence. Two clauses, and the second only exists when something was
// actually dropped — "skipping nothing" is noise, and worse, it invites the learner
// to go looking for a curation decision that was never made.
const MAX_NAMED = 4;   // beyond this the sentence stops being readable and counts do the work

function buildHeadline(covering, skipping) {
  if (!covering.length && !skipping.length) {
    return 'This plan is still being put together.';
  }
  if (!covering.length) {
    // Everything was curated away. Rare, and it must NOT read as a normal plan —
    // the learner needs to see that there is nothing scheduled and push back.
    return 'Nothing is scheduled yet — everything here looks like material you already command.';
  }

  const names = covering.map((c) => c.label);
  const unique = [...new Set(names)];
  const coveringText = unique.length > MAX_NAMED
    ? `${humanList(unique.slice(0, MAX_NAMED))}, and ${unique.length - MAX_NAMED} more`
    : humanList(unique);

  let sentence = `Here's your plan: covering ${coveringText}`;

  if (skipping.length) {
    const skipNames = [...new Set(skipping.map((s) => s.label))];
    const skipText = skipNames.length > MAX_NAMED
      ? `${humanList(skipNames.slice(0, MAX_NAMED))}, and ${skipNames.length - MAX_NAMED} more`
      : humanList(skipNames);
    sentence += `; skipping ${skipText} (you showed you know it)`;
  }

  return `${sentence}.`;
}

module.exports = { renderPlan, unitLabel, humanList, buildHeadline, MAX_NAMED };
