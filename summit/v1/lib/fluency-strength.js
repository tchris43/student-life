// =====================================================================
// Fluency Mode — strength scores (Spec C slice 1). PURE — no DB, no I/O.
// =====================================================================
// Two derived per-node scores, computed on read from the two append-only logs
// (full-derive — the logs are the source of truth, T8):
//   - computeRetention(reps, now)         → recall probability now (half-life)
//   - computeAutomaticity(speedItems, now)→ recency-weighted accuracy + latency
//
// UNIT RULE: ALL time math is in DAYS. Timestamps convert to ms once at the
// boundary (msOf), then to days via DAY_MS. half_life is in days. (CLAUDE.md
// unit-consistency rule — keep one unit, convert at the edge.)
//
// The CONFIG values below are PLACEHOLDERS — [SCOTT] tunes them (assistance
// multipliers, the Bjork bonus, the automaticity weighting). The STRUCTURE is
// engineering; the numbers are pedagogy.
// =====================================================================
'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;
const UNKNOWN = null; // empty log → score is unknown (queue treats as high priority)

// [SCOTT] placeholder config.
const DEFAULT_CONFIG = {
  initialHalfLifeDays: 1, // first rep's starting durability
  resetHalfLifeDays: 0.5, // a failed/heavy rep drops back to this
  // MAX half-life growth per WELL-SPACED success, by assistance level. A massed
  // rep (recalled while still fresh) earns far less — see spacingGain. 'failed'
  // → isFailure (reset).
  multiplierByAssistance: { none: 2.5, operational: 1.6, conceptual: 1.05 },
  defaultMultiplier: 1.0, // unknown assistance label → no growth even when spaced
  // Spacing gate: at/below this retrievability-at-recall → FULL growth; at
  // retrievability 1 (massed) → none. So cramming can't inflate durability (the
  // spacing effect — Bjork). [SCOTT] tunes the peak.
  bjorkPeakRetrievability: 0.5,
  automaticity: {
    recencyHalfLifeDays: 7, // older speed items weigh exponentially less
    // Correctness GATES speed (Scott ruling #3) — no accuracy/latency blend weights.
    fastLatencyMs: 1500, // at/under → full speed credit
    slowLatencyMs: 6000, // at/over → zero speed credit
  },
  // Queue bucket thresholds (slice 2): retention below the floor → "at-risk";
  // automaticity at/above the target → "automatic enough". [SCOTT rulings #8/#9]:
  // at-risk floor ~0.70–0.75 (ripen, don't catch early); automaticity = a HIGH bar.
  // Tunable against real data; the posture is the ruling.
  thresholds: { retentionFloor: 0.72, automaticityTarget: 0.85 },
};

// [SCOTT] outcome shape — what counts as a failed rep.
function isFailure(outcome) {
  return outcome === 'fail' || outcome === 'failed' || outcome === 'incorrect';
}

function msOf(ts) {
  return ts instanceof Date ? ts.getTime() : new Date(ts).getTime();
}

// The fraction of the assistance multiplier a rep actually earns, by SPACING.
// rAtRecall ∈ [0,1]: 0 when recalled while still fresh (massed, rAtRecall ≥ 1 →
// no durability gain); 1 when recalled after meaningful decay (rAtRecall ≤ peak
// → full gain). The spacing effect — cramming doesn't build durable memory.
function spacingGain(rAtRecall, config = DEFAULT_CONFIG) {
  const peak = config.bjorkPeakRetrievability;
  if (rAtRecall <= peak) return 1;
  if (rAtRecall >= 1) return 0;
  return (1 - rAtRecall) / (1 - peak);
}

// Retention = current recall probability, folding half_life from the node's reps.
// reps: chronological array of { assistance_level, outcome, created_at }. UNKNOWN if empty.
function computeRetention(reps, now, config = DEFAULT_CONFIG) {
  if (!Array.isArray(reps) || reps.length === 0) return UNKNOWN;
  const nowMs = msOf(now);
  let h = config.initialHalfLifeDays;
  // AUDIT (first-rep, flagged): prevMs seeds at the FIRST rep's time, so the first
  // rep is "massed" (elapsed 0 → rAtRecall 1 → spacingGain 0 → no growth): h stays
  // at initialHalfLifeDays. Durability only builds once the learner returns after
  // decay. The session-build→first-drill gap is not modeled (no built-at rep). v1.
  let prevMs = msOf(reps[0].created_at);
  for (const rep of reps) {
    const atMs = msOf(rep.created_at);
    if (isFailure(rep.outcome)) {
      h = config.resetHalfLifeDays;
    } else {
      const elapsedDays = (atMs - prevMs) / DAY_MS;
      const rAtRecall = Math.pow(2, -elapsedDays / h);
      // h grows only as far as the rep was SPACED: massed → ×1 (no durability
      // gain), well-spaced → up to the assistance multiplier. Fixes cramming
      // inflating half-life (Taylor 2026-06-25).
      const maxMult = config.multiplierByAssistance[rep.assistance_level] ?? config.defaultMultiplier;
      const mult = 1 + (maxMult - 1) * spacingGain(rAtRecall, config);
      h = h * mult;
    }
    prevMs = atMs;
  }
  const lastMs = msOf(reps[reps.length - 1].created_at);
  const elapsedDays = (nowMs - lastMs) / DAY_MS;
  return Math.pow(2, -elapsedDays / h);
}

// Automaticity = recency-weighted speed over the node's CORRECT speed-round items.
// Correctness GATES speed (Scott ruling #3): a WRONG item scores 0 — fast-but-wrong
// is guessing, not fluency; speed is scored ONLY among correct items. speedItems:
// array of { correct, latency_ms, created_at }. UNKNOWN if empty.
function computeAutomaticity(speedItems, now, config = DEFAULT_CONFIG) {
  if (!Array.isArray(speedItems) || speedItems.length === 0) return UNKNOWN;
  const cfg = config.automaticity;
  const nowMs = msOf(now);
  let wSum = 0;
  let scoreSum = 0;
  for (const it of speedItems) {
    const ageDays = (nowMs - msOf(it.created_at)) / DAY_MS;
    const w = Math.pow(2, -ageDays / cfg.recencyHalfLifeDays); // recency weight
    // correct → its latency score; wrong → 0 (the gate). Among correct, faster =
    // more automatic; a correct-but-slow item scores low too.
    const itemScore = it.correct ? latencyScore(it.latency_ms, cfg) : 0;
    wSum += w;
    scoreSum += w * itemScore;
  }
  if (wSum === 0) return UNKNOWN;
  return scoreSum / wSum;
}

// 1 at/under fastLatencyMs, 0 at/over slowLatencyMs, linear between. null → 0.
function latencyScore(latencyMs, cfg) {
  if (latencyMs == null) return 0;
  if (latencyMs <= cfg.fastLatencyMs) return 1;
  if (latencyMs >= cfg.slowLatencyMs) return 0;
  return 1 - (latencyMs - cfg.fastLatencyMs) / (cfg.slowLatencyMs - cfg.fastLatencyMs);
}

module.exports = {
  computeRetention,
  computeAutomaticity,
  spacingGain,
  latencyScore,
  isFailure,
  DEFAULT_CONFIG,
  UNKNOWN,
  DAY_MS,
};
