// TIER LADDER — turns what a learner produced into a named tier.
//
// IN ONE LINE: mechanism gates entry, correctness gates Core, then independence
// and transfer separate the top three.
//
// Authored by Taylor 2026-09-01. Sent to Scott (shared-todo #348) as a SUGGESTION,
// not a decision -- he is the intent author on pedagogy and may override any of it.
// EVERYTHING HE COULD OVERRIDE IS DATA IN THIS FILE, not logic. To change the
// ladder, edit LADDER or CUTOFFS below; no call site should need to move.
//
// NOTHING CALLS THIS YET. It is deliberately unwired: the Scorer does not emit the
// dimensions this ladder reads (see THE GAP), and wiring it into lib/probe-v2.js
// would collide with the probe-pipeline worktree. Land the wiring separately.
//
// ── THE GAP, stated plainly ────────────────────────────────────────────────────
// `emit_reports` produces `principle_gaps: [{ principle_id, score }]` -- an integer
// 0-100 and nothing else (prompts/agent_scorer.md, "Output"). The ladder needs four
// dimensions the Scorer never emits. So there are two ways in, and BOTH are here:
//
//   fromDimensions()  the real one. Needs a Scorer change to emit the four
//                     dimensions. Drive-tier + a prompt edit -> replay harness,
//                     Scott's domain. Not built.
//   fromScore()       the bridge. Maps the existing 0-100 to a tier by cutoffs.
//                     Works today, LOSES INFORMATION -- a score cannot say whether
//                     the failure was mechanism or independence, so it cannot tell
//                     Forming from Practicing honestly, nor Core from Advanced.
//                     Its cutoffs are PLACEHOLDERS. See CUTOFFS.
//
// Prefer fromDimensions the moment the Scorer emits them. fromScore exists so the
// UI can be built and demoed before that lands -- not as the long-term answer.

'use strict';

// The ladder, ordered weakest -> strongest. `key` is stable and safe to store;
// `label` is what a learner reads and is the thing Reynolds still has to confirm
// (PILOT_SCOPE: he confirms the names and that there are five, not three).
const LADDER = [
  { key: 'practicing', label: 'Practicing', learner: 'cannot derive the causal chain at all' },
  { key: 'forming',    label: 'Forming',    learner: 'almost derives it, but not quite' },
  { key: 'core',       label: 'Core',       learner: 'derives it after a nudge' },
  { key: 'advanced',   label: 'Advanced',   learner: 'derives it cold, with no nudge' },
  { key: 'mastery',    label: 'Mastery',    learner: 'derives it cold and applies it to a transfer case' },
];

const KEYS = LADDER.map((t) => t.key);
const BY_KEY = Object.fromEntries(LADDER.map((t) => [t.key, t]));

// CORE IS THE BAR. A learner should reach it to feel ready to move forward
// (Taylor, PILOT_SCOPE). Exported rather than hardcoded at call sites so a UI does
// not re-derive "is this good enough" three different ways.
const BAR = 'core';

// ── Dimension vocabulary ───────────────────────────────────────────────────────
// Levels are 1..3, weakest first, matching the rubric Taylor wrote.
const MECHANISM = { NONE: 1, PARTIAL: 2, DERIVED: 3 };      // conclusion only / named, skipped steps / derived the chain
const INDEPENDENCE = { SCAFFOLDED: 1, NUDGED: 2, COLD: 3 }; // substantial help / a nudge / unprompted

/**
 * The real mapping. Two gates, then two separators.
 *
 * @param {object} d
 * @param {number} d.mechanism      1-3, required. Gate 1.
 * @param {boolean} d.correct       required. Gate 2 -- wrong caps at Forming.
 * @param {number} d.independence   1-3, required once mechanism is DERIVED.
 * @param {boolean} [d.transfer]    passed a transfer case. Absent/false both mean
 *                                  "no promotion" -- see WHY NOT TESTED, below.
 * @returns {{key: string, label: string, learner: string}}
 */
function fromDimensions(d) {
  const mech = num(d && d.mechanism, 'mechanism');
  const indep = d && d.independence;

  // GATE 1 -- mechanism. Below DERIVED the learner never enters the ladder proper,
  // and correctness is not even consulted: there is no chain to be right about.
  if (mech <= MECHANISM.NONE) return BY_KEY.practicing;
  if (mech < MECHANISM.DERIVED) return BY_KEY.forming;

  // GATE 2 -- correctness. Taylor ruled 2026-09-01: a wrong answer caps at Forming
  // however clean the reasoning was. This deliberately AGREES with the Scorer prompt
  // ("a correct answer puts the principle in the 60s and above; an incorrect one, 60
  // and below"), so the ladder and the instrument do not pull against each other.
  // AUDIT: `correct` is required and NOT defaulted. Defaulting it to true would
  // silently promote every caller that forgot to pass it -- and this gate exists to
  // stop a confidently-wrong learner reading as Core.
  if (typeof (d && d.correct) !== 'boolean') {
    throw new TypeError('tier-ladder: `correct` is required and must be a boolean');
  }
  if (!d.correct) return BY_KEY.forming;

  // SEPARATOR 1 -- independence.
  const ind = num(indep, 'independence');
  if (ind < INDEPENDENCE.COLD) return BY_KEY.core;

  // SEPARATOR 2 -- transfer. Only reachable from cold derivation.
  //
  // WHY NOT TESTED == NOT PASSED. Transfer is often never probed. Taylor ruled that
  // an untested transfer must not be prorated or assumed: a learner who was never
  // asked scores the same as one who was asked and missed. That means transfer can
  // only ever HELP -- it cannot demote, and a missing probe cannot silently promote.
  // OPEN with Scott (#348 fork B): whether transfer should promote a learner who
  // still needs a nudge. As written it cannot. Change it HERE if he rules otherwise.
  return d.transfer === true ? BY_KEY.mastery : BY_KEY.advanced;
}

// ── The bridge ───────────────────────────────────────────────────────────────
// RE-ANCHORED TO THE SCORER PROMPT (Taylor ruled 2026-09-22: "Core at 70").
//
// The previous cutoffs (40/60/75/90) were spaced against the observed score
// distribution and nothing else. They put Core at 60, while the Scorer prompt puts
// "ready to advance" at 70 — a full band apart, so a learner at 64 read as Core to
// this ladder and as "still has holes" to the instrument that produced the number.
// Every cutoff below is now DERIVED from a named anchor in prompts/agent_scorer.md
// ("The Scale — What Each Number Means"), so the ladder and the Scorer cannot drift
// against each other without someone editing the prompt.
//
// THE DERIVATION, anchor by anchor — change the prompt, change these:
//   mastery  90  prompt: "90–92 — expert-of-the-field ... Expert-only-gets-90."
//   advanced 80  prompt: "between 80 and 90, understanding holds under pressure and
//                transfers" — which is Advanced's "derives it cold, no nudge".
//   core     70  prompt: "70 — ready to advance". Taylor's ruling. CORE IS THE BAR
//                (see BAR above), so this is the one cutoff a UI actually gates on.
//   forming  60  prompt's correctness threshold: "a correct answer puts the principle
//                in the 60s and above; an incorrect one, 60 and below." Gate 2 of
//                fromDimensions caps a wrong answer at Forming, so ≤60 must land
//                Forming-or-Practicing and can never reach Core. Consistent by
//                construction rather than by coincidence.
//
// STILL LOSSY, and the honest floor has NOT moved: a single 0-100 number cannot say
// whether a failure was mechanism or independence, so fromScore still cannot tell
// Forming from Practicing honestly. The forming cutoff is the weakest of the four —
// it is the only one whose anchor is about CORRECTNESS rather than about a tier, and
// nobody has ruled where "cannot derive the chain at all" actually starts.
// [ASSUMED] — flagged for Scott on #348 alongside the label question.
//
// Prefer fromDimensions the moment the Scorer emits the four dimensions.
const CUTOFFS = Object.freeze({
  forming: 60,    // below this -> practicing   [ASSUMED — correctness threshold, not a tier anchor]
  core: 70,       // below this -> forming      RULED (Taylor 2026-09-22)
  advanced: 80,   // below this -> core
  mastery: 90,    // at or above -> mastery
});

/**
 * Bridge mapping, for surfaces that must render a tier before the Scorer emits
 * dimensions. Lossy by construction -- see THE GAP.
 *
 * @param {number} score 0-100
 * @returns {{key, label, learner}}
 */
function fromScore(score) {
  const s = num(score, 'score');
  if (s >= CUTOFFS.mastery) return BY_KEY.mastery;
  if (s >= CUTOFFS.advanced) return BY_KEY.advanced;
  if (s >= CUTOFFS.core) return BY_KEY.core;
  if (s >= CUTOFFS.forming) return BY_KEY.forming;
  return BY_KEY.practicing;
}

/** Has this learner reached the bar? Single source of truth for "ready to move on". */
function meetsBar(tierKey) {
  const i = KEYS.indexOf(tierKey);
  if (i === -1) throw new RangeError(`tier-ladder: unknown tier "${tierKey}"`);
  return i >= KEYS.indexOf(BAR);
}

/** Compare two tiers. Negative if a is weaker. Lets callers sort weakest-first. */
function compare(a, b) {
  const ia = KEYS.indexOf(a);
  const ib = KEYS.indexOf(b);
  if (ia === -1) throw new RangeError(`tier-ladder: unknown tier "${a}"`);
  if (ib === -1) throw new RangeError(`tier-ladder: unknown tier "${b}"`);
  return ia - ib;
}

function num(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new TypeError(`tier-ladder: \`${name}\` must be a finite number, got ${JSON.stringify(v)}`);
  }
  return v;
}

module.exports = {
  LADDER, KEYS, BAR, CUTOFFS, MECHANISM, INDEPENDENCE,
  fromDimensions, fromScore, meetsBar, compare,
};
