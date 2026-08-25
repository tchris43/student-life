'use strict';

// =====================================================================
// generated-count.js — the ELEMENTS-GENERATED token (shared-todo #328)
// =====================================================================
// IN ONE LINE: Agent 3 emits a hidden per-turn count of how many of the current
// principle's elements the learner has actually PRODUCED; this module reads it,
// refuses to let it run backwards, and hands back an honest position.
//
// WHY A THIRD MARKER, when two already exist. There was no honest within-
// principle progress signal, and the obvious candidate is backwards:
//
//   ⟦n/N⟧   PRINCIPLE progress. n = 1-based principle index, N = total.
//           Advances on Bridge Forward. Parsed in public/index.html.
//   <k/n>   POSTURE, inside A3's identifier tag. k = elements the current
//           QUESTION asks the learner to hold at once. n = scoring_n.
//   ⟨g/n⟩   THIS. g = elements the learner has PRODUCED so far. n = scoring_n.
//
// Driving a progress bar off the posture slot is the trap Scott names outright.
// Posture FALLS as the learner struggles and A3 descends to isolate fewer
// elements. In his Isaiah 45 run (session 67eab3f1, msg 17559) the learner had
// generated 4 of 5 elements — nearly the whole arc — while posture read 2/5,
// having fallen 5/5 → 4/5 → 3/5 → 2/5. A bar on posture would have shown nearly
// empty at the learner's strongest moment. The two numbers move in OPPOSITE
// directions and only the generated count is a position.
//
// ==== WHAT THIS COUNT IS NOT ====
// It is Agent 3's running best-read, live, mid-turn. It is NOT the score. A4 may
// discount at close an element A3 credited live — the "credited live, discounted
// at close" two-standards trap A4's own prompt warns about. Taylor ruled
// 2026-08-25: the bar runs on the live read and is explicitly a HYPOTHESIS; the
// scorer's k stays authoritative and the card shows the scorer's number, never
// this one. Do not wire this into scoring.
//
// ==== THE TOKEN'S LITERAL SHAPE IS NOT SETTLED ====
// Scott owns A3's prompt and has not ruled on the syntax (shared-todo #329 Q3).
// The proposal is ⟨g/n⟩ — mathematical angle brackets, U+27E8/U+27E9, chosen so
// it cannot collide with the ⟦⟧ marker or with a `<k/n>` inside the identifier
// tag. If he picks another shape, MARKER_RE below is the only line that changes.

// Deliberately anchored to the head of the message, exactly as index.html bounds
// the ⟦n/N⟧ match: A3 emits its markers first, before the identifier tag, and an
// unbounded scan would happily match an "⟨2/5⟩" a learner or the prose used
// further down. Bounded scanning is what keeps a body-text coincidence from
// rewriting the learner's progress bar.
const MARKER_RE = /⟨\s*(\d+)\s*\/\s*(\d+)\s*⟩/;
const HEAD_CHARS = 200;

// parseGeneratedCount(text) → { g, n } | null
//
// null means "A3 said nothing about generation this turn" and is the NORMAL case
// on every prompt older than #328 and on any salvaged turn. It is never an error
// — same posture the ⟦n/N⟧ marker already takes when it is absent.
function parseGeneratedCount(text) {
  if (typeof text !== 'string' || text === '') return null;
  const m = MARKER_RE.exec(text.slice(0, HEAD_CHARS));
  if (!m) return null;
  const g = Number(m[1]);
  const n = Number(m[2]);
  // Number() on a \d+ capture cannot produce NaN, but it CAN produce something
  // past Number.MAX_SAFE_INTEGER on a pathological emission, and a denominator
  // of 0 would make every downstream ratio meaningless rather than wrong-looking.
  if (!Number.isSafeInteger(g) || !Number.isSafeInteger(n) || n <= 0) return null;
  return { g, n };
}

// parsePrincipleMarker(text) → { index, total } | null
//
// The EXISTING ⟦n/N⟧ marker, read server-side. public/index.html has parsed this
// for the session bar since long before #328 (LOOP_MARKER_RE); it is duplicated
// here rather than shared because the two live on opposite sides of the wire and
// the frontend copy also has to survive being edited by someone who never opens
// this file. The shape is Scott's and it is stable.
//
// It is needed here for ONE reason: the principle index is the only signal that
// tells a legitimate Bridge-Forward reset apart from a monotonic violation. Both
// look like the count dropping. Without it the reset gets clamped and the new
// principle's bar sits pinned at the old principle's total.
const PRINCIPLE_MARKER_RE = /⟦\s*(\d+)\s*\/\s*(\d+)\s*⟧/;

function parsePrincipleMarker(text) {
  if (typeof text !== 'string' || text === '') return null;
  const m = PRINCIPLE_MARKER_RE.exec(text.slice(0, HEAD_CHARS));
  if (!m) return null;
  const index = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total)) return null;
  return { index, total };
}

// stripGeneratedMarker(text) — remove a LEADING marker from displayed text.
// Mirrors stripLoopMarker in public/index.html: the stored transcript keeps the
// raw text (it is evidence), only the rendered copy is cleaned.
function stripGeneratedMarker(text) {
  if (typeof text !== 'string') return text;
  return text.replace(/^\s*⟨\s*\d+\s*\/\s*\d+\s*⟩\s*/, '');
}

// reconcileGeneratedCount({ prev, parsed, principleAdvanced }) → result
//
// `prev` is the last accepted count for the CURRENT principle (0 on first turn).
// `parsed` is parseGeneratedCount's output for this turn, or null.
// `principleAdvanced` is true when the ⟦n/N⟧ index moved this turn.
//
// Returns { g, n, adjusted, reason } — or null when there is nothing to record.
//
// THE CLAMP IS A FLOOR, NOT A CURE (Taylor ruled 2026-08-25). If A3 emits a
// falling count, the honest fix is in Scott's prompt, not here. But a bar that
// runs backward is the exact failure #328 exists to kill, so the backend refuses
// to render one — and LOGS the disagreement, because a repeated `reason:
// 'monotonic'` is the signal that the prompt needs the real fix.
function reconcileGeneratedCount({ prev = 0, parsed = null, principleAdvanced = false } = {}) {
  if (!parsed) return null;

  // Bridge Forward: a new principle is a new element set, so the count restarts.
  // Keyed off the PRINCIPLE MARKER advancing rather than off the count itself
  // dropping — those look identical from inside this function, and treating a
  // legitimate reset as a monotonic violation would pin the new principle's bar
  // at the old principle's total for the rest of the session.
  const floor = principleAdvanced ? 0 : prev;

  let g = parsed.g;
  const reasons = [];

  // ORDER MATTERS: floor first, ceiling second, and the ceiling is applied to the
  // FLOORED value rather than to the raw one. Ceiling-then-floor looks equivalent
  // and is not — if A3 shrinks the denominator mid-principle (prev 5, now n=4),
  // flooring last leaves g=5 against n=4 and renders a 125% bar. Running the
  // ceiling last means the denominator is always the last word, so the bar can
  // reach full and can never exceed it.
  if (g < floor) {
    g = floor;
    reasons.push('monotonic');
  }
  if (g > parsed.n) {
    // More elements produced than the principle has. A3 miscounted, or scoring_n
    // disagrees with what it was handed. Cap at the denominator: a bar past 100%
    // is a worse lie than a full one.
    g = parsed.n;
    reasons.push('ceiling');
  }

  return {
    g,
    n: parsed.n,
    adjusted: g !== parsed.g,
    reason: reasons.length ? reasons.join('+') : 'none',
  };
}

module.exports = {
  parseGeneratedCount,
  parsePrincipleMarker,
  stripGeneratedMarker,
  reconcileGeneratedCount,
  MARKER_RE,
  PRINCIPLE_MARKER_RE,
  HEAD_CHARS,
};
