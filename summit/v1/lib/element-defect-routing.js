// =====================================================================
// Element-defect routing — a mis-cut element set gets fixed upstream (#276 item 6).
// PURE — no DB, no I/O, no model call.
// =====================================================================
// IN ONE LINE: when Agent 3 notices mid-session that a principle's element set is
// carved wrong, that observation is turned into a re-carve request for the
// Decomposer, so the set is corrected NEXT session rather than papered over.
//
// THE SHAPE OF THE CHANNEL (#277 item 6):
//   A3 surfaces the defect live -> it rides to Agent 2 with the close ->
//   Agent 2 routes it UPWARD to the Decomposer's re-carve path.
//
// WHY IT GOES UP INSTEAD OF BEING FIXED WHERE IT IS FOUND. Re-carving a
// scoring_path is the Decomposer's job, and only the Decomposer's — the substrate
// invariant is that A3 and A4 count against one fixed set, authored once, re-grained
// by no one (spec R7). A3 patching its own denominator mid-session would mean the
// learner's k/n changed meaning halfway through, and A4 would score the back half of
// a session against a different set than the front half. So the defect is REPORTED,
// never repaired in place — "surfaced live, never repaired mid-session" is Scott's
// wording and it is a correctness rule, not a preference.
//
// WHAT THIS FILE DOES NOT DO. It does not call the Decomposer. It converts a close's
// defect observations into validated re-carve requests; lib/scoped-recarve.js is what
// actually asks for material, and it already caps attempts and refuses to fabricate.
// Keeping the two apart means the design-time path (#288 item 4, the learner naming a
// gap at the confirm loop) and this session-time path hand the same module the same
// shape, rather than growing two dialects of "please re-carve this".
// =====================================================================
'use strict';

// Scott's defect vocabulary from #276/#277: a boundary mis-cut, an element missing,
// an element falsely split. Anything else is recorded as 'unspecified' rather than
// dropped — a defect nobody has a word for yet is still a defect, and losing it
// would make the vocabulary look complete when it is not.
const DEFECT_KINDS = ['boundary_miscut', 'element_missing', 'element_falsely_split'];

// A close can only carry so much signal before it stops being a signal. A session
// reporting a dozen defects is describing a bad carve, not a dozen problems, and
// re-carving twelve nodes off one session's evidence is how a good set gets churned.
// [SCOTT-tunable]
const MAX_DEFECTS_PER_CLOSE = 3;

function normalizeKind(kind) {
  if (typeof kind !== 'string') return 'unspecified';
  const k = kind.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return DEFECT_KINDS.includes(k) ? k : 'unspecified';
}

// -----------------------------------------------------------------------------
// routeElementDefects — close payload in, re-carve requests out. PURE.
//
//   defects       : what A3 reported, as it arrives on the close.
//   decomposition : the persisted units, used ONLY to validate that a defect names
//                   a unit that actually exists.
//
// Returns { requests, rejected, truncated }.
//   requests : [{ unitId, kind, note, missing, why }] — `missing`/`why` are the
//              shape lib/scoped-recarve.js already takes, so routing is a handoff
//              rather than a translation.
//   rejected : [{ reason, defect }] — surfaced, never silently dropped. A defect
//              that names a unit nobody can find is itself worth seeing: it usually
//              means A3 is reasoning about a stale or renamed carve.
// -----------------------------------------------------------------------------
function routeElementDefects(defects, decomposition) {
  const units = Array.isArray(decomposition) ? decomposition : [];
  const byId = new Map();
  for (const u of units) {
    if (u && typeof u.unit_id === 'string') byId.set(u.unit_id, u);
  }

  const requests = [];
  const rejected = [];
  const seen = new Set();
  let truncated = 0;

  for (const d of (Array.isArray(defects) ? defects : [])) {
    if (!d || typeof d !== 'object') {
      rejected.push({ reason: 'malformed', defect: d });
      continue;
    }
    const unitId = typeof d.unit_id === 'string' ? d.unit_id.trim() : '';
    if (!unitId) {
      rejected.push({ reason: 'no_unit_id', defect: d });
      continue;
    }
    // A defect must name a unit that EXISTS. Routing one that does not would send
    // the Decomposer looking for a node it cannot find, burn the re-carve attempt
    // cap, and return unmet — noise that looks like a source problem.
    if (!byId.has(unitId)) {
      rejected.push({ reason: 'unknown_unit', defect: d });
      continue;
    }
    // One request per unit. Two defects on the same principle are one re-carve of
    // that principle — the Decomposer re-cuts the whole element set, so asking
    // twice would just spend the cap on the same work.
    if (seen.has(unitId)) {
      rejected.push({ reason: 'duplicate_unit', defect: d });
      continue;
    }
    if (requests.length >= MAX_DEFECTS_PER_CLOSE) {
      truncated += 1;
      continue;
    }
    seen.add(unitId);

    const kind = normalizeKind(d.kind);
    const note = typeof d.note === 'string' && d.note.trim() ? d.note.trim() : null;
    const unit = byId.get(unitId);
    const label = (unit && typeof unit.label === 'string' && unit.label) || unitId;

    requests.push({
      unitId,
      kind,
      note,
      // The scoped-recarve flag shape. `missing` has to be plain enough that the
      // Decomposer can go look for it in the source, so it leads with the principle
      // by NAME rather than by id — an id means nothing against source material.
      missing: `the element set for "${label}" — ${describeKind(kind)}`,
      why: note
        ? `Agent 3 surfaced this during a live session: ${note}`
        : 'Agent 3 surfaced this during a live session.',
    });
  }

  return { requests, rejected, truncated };
}

function describeKind(kind) {
  switch (kind) {
    case 'boundary_miscut':
      return 'a step boundary appears to be cut in the wrong place';
    case 'element_missing':
      return 'a step the learner had to make is not in the set';
    case 'element_falsely_split':
      return 'one step appears to have been split into two';
    default:
      // 'unspecified' — say so plainly rather than inventing a diagnosis the
      // Decomposer would then try to act on.
      return 'the set did not hold up in session; the specific defect was not named';
  }
}

// Is this close worth routing at all? Cheap guard so the caller can skip the whole
// path on the overwhelming majority of closes, which report nothing.
function hasElementDefects(defects) {
  return Array.isArray(defects) && defects.some((d) => d && typeof d === 'object');
}

module.exports = {
  routeElementDefects,
  hasElementDefects,
  normalizeKind,
  describeKind,
  DEFECT_KINDS,
  MAX_DEFECTS_PER_CLOSE,
};
