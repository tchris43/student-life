'use strict';

// =====================================================================
// computed-score.js — the session score, computed from parts (#321)
// =====================================================================
// IN ONE LINE: the backend computes the score from the counts Agent 4 emitted,
// and that computed number IS the score — A4's own typed number is kept only as
// a diagnostic and never used.
//
// WHY (Scott, shared-todo #321, 2026-08-25). A4 emits per-principle element
// counts AND separately types a 0-100 number, and the backend stored the typed
// one. Session 67eab3f1 emitted principle_scores summing to 8/18 — 44% coverage
// — and typed 62. Two other Isaiah sessions, at 67% and 71% coverage, ALSO
// stored 62. The number had come loose from the evidence and drifted to a
// familiar-feeling value.
//
// The counting engine already produces the real measurement. Computing from it
// is what makes the score reproducible, and it is the only way to enforce A4's
// own rule — "if your score would come out identical across sessions of visibly
// different quality, the score is wrong." A model cannot hold itself to that. A
// formula can.
//
// SCOTT'S FORMULA, VERBATIM:
//   score = round(100 x [0.70 x (SUM_k / SUM_n) + 0.30 x (j/m)])
// renormalised to round(100 x SUM_k/SUM_n) when no transfer response was posed.
//
// THE RENORMALISATION IS THE SUBTLE PART AND IT IS EASY TO GET BACKWARDS.
// Scott: the transfer response is "frequently ABSENT (the session ends before
// the close is posed) — this is normal, not an error." Treating an absent
// transfer as 0/m would multiply the whole score by 0.70 and quietly punish
// every learner whose session simply ran out of time. Absent means the transfer
// term does not exist, not that it scored zero.
//
// WHEN THIS RETURNS null THE CALLER MUST FALL BACK TO A4'S TYPED NUMBER — the
// legacy path, unchanged. That is Scott's instruction for a row with no
// principle_scores, and Taylor's ruling (2026-08-25) for a zero denominator.
// Returning 0 in either case would tell the learner they produced nothing, when
// the truth is that nothing could be measured.

const COVERAGE_WEIGHT = 0.70;
const TRANSFER_WEIGHT = 0.30;

// Bumped off scott-v1-2026-05-22 so a computed row is distinguishable from a
// legacy holistic one. It is PER ROW, not a global constant: a session that fell
// back to the legacy path must keep the legacy version, or the bump marks rows
// that were never computed and the distinction it exists to draw is destroyed.
const RUBRIC_VERSION_LEGACY = 'scott-v1-2026-05-22';
const RUBRIC_VERSION_COMPUTED = 'scott-v2-computed-2026-08-25';

function _int(v) {
  return Number.isFinite(v) && Number.isInteger(v) ? v : null;
}

// computeSessionScore(scoreInput) → null | {
//   score, coverage, sumK, sumN, transferUsed, j, m, rubricVersion
// }
//
// null = "not computable, use the legacy path".
function computeSessionScore(scoreInput) {
  if (!scoreInput || typeof scoreInput !== 'object') return null;

  const parts = scoreInput.principle_scores;
  // Scott: "leave the legacy path untouched when principle_scores is absent (no
  // scoring_path / degraded row)." An empty array is the same condition — a
  // scorer that scored nothing has measured nothing.
  if (!Array.isArray(parts) || parts.length === 0) return null;

  let sumK = 0;
  let sumN = 0;
  let malformed = 0;
  for (const p of parts) {
    if (!p || typeof p !== 'object') { malformed += 1; continue; }
    const k = _int(p.k);
    const n = _int(p.n);
    // A MALFORMED ENTRY IS COUNTED, NOT JUST SKIPPED (intent-check, 2026-08-25).
    // Skipping drops the principle from the DENOMINATOR as well as the numerator,
    // so a principle the learner produced nothing on, whose `n` came back
    // non-integer, silently RAISES the score. Same inflation shape as the
    // application_score salvage case, on a path salvage never touches — and
    // invisible, because a partly-readable array looks exactly like a short one.
    if (k === null || n === null || n < 0 || k < 0) { malformed += 1; continue; }
    // A principle cannot yield more elements than it has. Clamping rather than
    // discarding keeps a miscount costing accuracy on one principle instead of
    // dropping the whole computation to the legacy path.
    sumK += Math.min(k, n);
    sumN += n;
  }

  // Taylor ruled 2026-08-25: a zero denominator is "no element set", not a zero
  // score. Scott's formula assumes SUM_n > 0 and says nothing about this case,
  // and NaN is what it produces untreated.
  if (sumN <= 0) return null;

  const coverage = sumK / sumN;

  // The transfer term. j/m — how much of the closing transfer problem landed.
  // OPTIONAL by contract, and absent far more often than present.
  const app = scoreInput.application_score;
  let j = null;
  let m = null;
  if (app && typeof app === 'object') {
    j = _int(app.j);
    m = _int(app.m);
  }
  const transferUsed = j !== null && m !== null && m > 0 && j >= 0;

  const raw = transferUsed
    ? 100 * (COVERAGE_WEIGHT * coverage + TRANSFER_WEIGHT * Math.min(j / m, 1))
    : 100 * coverage;   // renormalised — NOT coverage x 0.70

  // Math.round is half-up. The inputs are small integer ratios, so this is the
  // rounding a person doing it by hand would apply, which matters because
  // Scott's acceptance test is exactly that: hand-recompute and compare.
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  return {
    score,
    coverage,
    sumK,
    sumN,
    transferUsed,
    j: transferUsed ? j : null,
    m: transferUsed ? m : null,
    // How many principle entries could not be read at all. NOT used in the
    // arithmetic — it is the caller's signal that this score was computed over a
    // partial array, so an inflated number is attributable instead of mysterious.
    malformed,
    rubricVersion: RUBRIC_VERSION_COMPUTED,
  };
}

module.exports = {
  computeSessionScore,
  COVERAGE_WEIGHT,
  TRANSFER_WEIGHT,
  RUBRIC_VERSION_LEGACY,
  RUBRIC_VERSION_COMPUTED,
};
