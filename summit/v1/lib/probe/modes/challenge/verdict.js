// ==== Challenge verdict — four weighted areas → hire / no-hire ====
// PUBLIC API
//   AREAS                    the four areas: { id, w, label, q } (q = the question Jev scores)
//   VERDICTS                 worst → best
//   verdictOf(overall)       -> verdict name for a 0–100 score
//   weightedVerdict(areas)   areas with p (0–1 or null) -> { overall, verdict, cap }
// USED BY: lib/probe/modes/challenge/grade.js; inlined into prototype/interview by build.py
// TO CHANGE: a table case in tests/unit/challenge-verdict.test.js first; this is a scoring rule.
// ====
// =====================================================================
// lib/probe/modes/challenge/verdict.js — the interview verdict (CM-10)
// =====================================================================
//
// IN ONE LINE: weight the four areas 40/25/20/15 into a 0–100 score, name the verdict
// (≥80 Strong hire, ≥65 Hire, ≥50 Lean no hire), and let any ONE area under 40 cap it
// at Lean no hire. Taylor 2026-10-21 (option 2); no extra floor for Strong hire (#163).
//
// SHARED WITH THE PROTOTYPE: build.py inlines this file byte for byte. No require() here.
// =====================================================================
'use strict';

const AREAS = [
  { id: 'problem_solving', w: 0.40, label: 'Problem solving', q: 'Would reach a correct approach that fits the constraints on a similar problem, without hints' },
  { id: 'communication', w: 0.25, label: 'Communication', q: 'Thought out loud clearly: gave reasons, compared options and explained trade-offs, not just conclusions' },
  { id: 'coding', w: 0.20, label: 'Coding', q: 'The code is correct and clean for the approach they described' },
  { id: 'testing', w: 0.15, label: 'Testing', q: 'Traced examples and caught the important edge cases themselves' },
];

const VERDICTS = ['No hire', 'Lean no hire', 'Hire', 'Strong hire'];

function verdictOf(x) {
  return x >= 80 ? 'Strong hire' : x >= 65 ? 'Hire' : x >= 50 ? 'Lean no hire' : 'No hire';
}

function weightedVerdict(areas) {
  const scored = areas.filter((a) => a.p != null);
  if (!scored.length) return { overall: null, verdict: null, cap: null };
  const wsum = scored.reduce((s, a) => s + a.w, 0);
  const overall = Math.round(100 * scored.reduce((s, a) => s + a.w * a.p, 0) / wsum);
  let verdict = verdictOf(overall);
  let cap = null;
  const weak = scored.filter((a) => a.p < 0.4);
  if (weak.length && VERDICTS.indexOf(verdict) > 1) {
    verdict = 'Lean no hire';
    cap = weak.map((a) => a.label).join(' and ') + ' under 40';
  }
  return { overall, verdict, cap };
}

module.exports = { AREAS, VERDICTS, verdictOf, weightedVerdict };
