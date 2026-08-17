// lecture-outline.js — builds Lecture Mode's annotated outline (2026-08-17).
// Spec: notes/specs/lecture_mode_spec.md § A1/A2/A3.
//
// DELIBERATELY NOT AN LLM CALL. The outline is a bullet per topic in the lecture's
// principle_hierarchy, with a learning objective attached only where the pre-scan found
// a gap. The bullets are the hierarchy's own labels and the selection is a filter — both
// are deterministic, and CLAUDE.md's own caution against "an LLM executor for a
// deterministic plan" applies squarely. Only the objective WORDING is judgment, so only
// that is delegated: `writeObjective` is injected, so this module stays pure and unit-
// testable and the model (or a template) can sit behind it.
//
// Consequence worth knowing: with no model in the path, an outline can always be
// produced. A model failure degrades to the plain unannotated outline (spec A3/F1's
// shape) rather than to nothing.

const DEFAULT_MAX_OBJECTIVES = 3;

// Spec A2. Three is Claude's number, not Taylor's — flagged in the spec as one of the
// first knobs to move if the outline reads thin or overwhelming.
//
// WHICH gaps win when there are more than the cap: the ones EARLIEST in the hierarchy.
// The hierarchy is ordered foundational→advanced by the Decomposer, so this puts the
// objectives on the load-bearing layer rather than on whatever scored worst. A learner
// shaky on the base and on an advanced flourish is better served by the base.
// The alternative (worst-scoring first) is deliberately not taken: it would chase the
// most broken thing even when the thing under it is what makes it broken.
function buildLectureOutline({
  principleHierarchy,
  gappedPrincipleIds,
  writeObjective,
  maxObjectives = DEFAULT_MAX_OBJECTIVES,
} = {}) {
  const nodes = Array.isArray(principleHierarchy) ? principleHierarchy : [];
  // A material with no hierarchy has no outline to give. Empty, not an exception —
  // callers render "no outline available", they don't 500.
  if (nodes.length === 0) return { bullets: [], objectiveCount: 0, annotated: false };

  const gapped = new Set(Array.isArray(gappedPrincipleIds) ? gappedPrincipleIds : []);

  // Spec A3: EVERY topic gets a bullet, including for a learner with no gaps at all.
  // An outline built only from gaps is three bullets in the middle of a fifty-minute
  // lecture — it omits everything they already know, which they still have to sit
  // through. The bullets are the territory; the objectives are only the emphasis.
  let spent = 0;
  const bullets = nodes.map((n) => {
    const id = n && typeof n.id === 'string' ? n.id : null;
    const label = n && typeof n.label === 'string' ? n.label : '';
    const isGap = !!id && gapped.has(id);

    // The cap is spent in hierarchy order, so the earliest gaps claim it.
    if (!isGap || spent >= maxObjectives) return { id, label, objective: null };

    let objective = null;
    try {
      objective = typeof writeObjective === 'function' ? writeObjective(n) : null;
    } catch (_) {
      // A writer that throws must not cost the learner the whole outline — the bullet
      // still ships, just unannotated. Same fail-soft direction as the rest of the path.
      objective = null;
    }
    if (!objective || typeof objective !== 'string' || !objective.trim()) {
      return { id, label, objective: null };
    }
    spent += 1;
    return { id, label, objective: objective.trim() };
  });

  return { bullets, objectiveCount: spent, annotated: spent > 0 };
}

module.exports = { buildLectureOutline, DEFAULT_MAX_OBJECTIVES };
