// lecture-route.js — what a lecture material actually DOES when a learner opens it
// (2026-08-17). Spec: notes/specs/lecture_mode_spec.md § F1/F2.
//
// Three outcomes, decided from the decomposed payload alone. Pure, no I/O — the caller
// does the work, this only names it.
//
//   plain_outline        the lecture assumes nothing. NO probe runs at all; the learner
//                        is handed the unannotated outline. (F1. Taylor ruled 2026-08-17,
//                        explicitly NOT falling back to probing the lecture's own
//                        foundational topics — that tests content the learner has not
//                        seen yet, which is the failure the whole design exists to avoid.)
//   prerequisite_probe   the normal case: a short probe over what the lecture assumes.
//   wide_scan            the lecture assumes more than a scan's worth — a review lecture,
//                        where the assumed set is essentially the whole course. Taylor
//                        ruled 2026-08-17 that this is not a broken prerequisite probe,
//                        it IS a wide scan, run before AND after. That collapses a
//                        special case rather than adding one.

const { GAPFINDER_SCAN_MAX } = require('./probe-v2');

// The F2 threshold reuses the existing wide-scan ceiling rather than inventing a second
// number that would drift against it. Imported, not copied — probe-v2.js already exports
// it, so spec A7 costs nothing here (no edit to the shared module was needed).
const REVIEW_LECTURE_THRESHOLD = GAPFINDER_SCAN_MAX;

function routeLecture(payload) {
  const raw = payload && payload.assumed_knowledge;
  // A non-array is treated as "assumes nothing" rather than as an error. The field is
  // REQUIRED by the lecture decompose tool, so a malformed one means the carve is
  // already suspect — and the safe direction is a plain outline, not a probe built on
  // garbage. The carve's own validation is what should reject it upstream (F3).
  const items = Array.isArray(raw) ? raw : [];

  // An item with no usable id/label cannot be probed OR marked, so it is not counted.
  // Counting it would let one malformed entry push a lecture over the review threshold.
  const probeItems = items.filter(
    (i) => i && typeof i.id === 'string' && i.id.trim() && typeof i.label === 'string' && i.label.trim(),
  );
  const assumedCount = probeItems.length;

  if (assumedCount === 0) {
    return {
      route: 'plain_outline',
      assumedCount: 0,
      probeItems: [],
      postScan: false,
      reason: 'the material assumes nothing this learner has to already hold (F1)',
    };
  }

  if (assumedCount > REVIEW_LECTURE_THRESHOLD) {
    return {
      route: 'wide_scan',
      assumedCount,
      probeItems,
      // F2's "before and after the lecture". The caller schedules the second pass;
      // this flag is what tells it there is one.
      postScan: true,
      reason: `assumes ${assumedCount} things (> ${REVIEW_LECTURE_THRESHOLD}) — a review lecture (F2)`,
    };
  }

  return {
    route: 'prerequisite_probe',
    assumedCount,
    probeItems,
    postScan: false,
    reason: `a short check over ${assumedCount} assumed ${assumedCount === 1 ? 'thing' : 'things'}`,
  };
}

module.exports = { routeLecture, REVIEW_LECTURE_THRESHOLD };
