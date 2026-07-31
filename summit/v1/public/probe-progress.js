// probe-progress.js — read the Prober's own area counter so the learner can see
// how far through a probe they are. Pure functions, no DOM, no fetch — testable
// in Node.
//
// Loaded via <script src="/probe-progress.js"> in probe.html (globals), and via
// require() in node:test. Dual-export at the bottom handles both — same pattern
// as auto-continue.js.
//
// SHIPS DARK (Taylor 2026-07-31). Nothing in the codebase knows which area the
// Prober is working — only the Prober does. Scott has been asked (shared-todo
// #220) to append a counter to the bracketed tag the Prober ALREADY emits at the
// front of every turn:
//
//     [Gap-Finder - Probe | area 3 of 6] So, looking at that tree...
//     [Pre-Test - Probe | problem 2 of 3] Show your work.
//
// Until that prompt edit lands, every real turn hits the null path below and the
// UI renders nothing — today's behavior exactly.
//
// WHY THE TAG AND NOT A NEW CHANNEL: that tag is already stripped from the
// learner's view (stripProbeTags in probe.html) and from the persisted transcript
// before the Scorer reads it (stripLeadingProbeTag in lib/probe-chat.js). So a
// counter inside it cannot leak into the conversation and cannot be graded
// against. The alternative — estimating progress from message count — was
// rejected because the bar would lie in both directions.

// Anchored to the START of the message: only the leading tag is read. A learner's
// own "area 2 of 3" quoted back mid-sentence, or real teaching prose about step
// counts, must never move the bar. `[^\]]*?` keeps the match inside the brackets.
//
// The closing ] is deliberately NOT required — the tag streams in a character at a
// time, and waiting for it would leave the indicator blank for most of the turn.
// Both numbers must be complete, so a half-arrived "area 3 of" matches nothing.
const AREA_TAG = /^\s*\[\s*(?:Probe|Gap[- ]?Finder|Pre[- ]?Test)\b[^\]]*?\b(area|problem|principle)\s*(\d+)\s*(?:of|\/)\s*(\d+)\b/i;

// Same, for the no-total case: Pre-Test has no configured length, and the ask to
// Scott says a missing total is acceptable where a WRONG total is not. Requires a
// boundary after the digits so "area 3 of 6" can't be read here as a bare "3".
const AREA_TAG_NO_TOTAL = /^\s*\[\s*(?:Probe|Gap[- ]?Finder|Pre[- ]?Test)\b[^\]]*?\b(area|problem|principle)\s*(\d+)\s*(?:\]|$)/i;

// Returns { current, total, unit } — total is null when the Prober couldn't name
// one — or null when there is no counter to read. Null is the dark path.
// `unit` is the Prober's own noun, so a Pre-Test reads "Problem 2 of 3" rather
// than borrowing the Gap-Finder's "area".
function parseProbeProgress(text) {
  if (typeof text !== 'string' || text === '') return null;

  const withTotal = text.match(AREA_TAG);
  if (withTotal) {
    const current = Number(withTotal[2]);
    const total = Number(withTotal[3]);
    // A zero or negative count is a prompt bug, not a position. Render nothing
    // rather than a broken widget.
    if (!(current >= 1) || !(total >= 1)) return null;
    return { current, total, unit: withTotal[1].toLowerCase() };
  }

  const noTotal = text.match(AREA_TAG_NO_TOTAL);
  if (noTotal) {
    const current = Number(noTotal[2]);
    if (!(current >= 1)) return null;
    return { current, total: null, unit: noTotal[1].toLowerCase() };
  }

  return null;
}

// Fold a freshly-parsed reading into what the UI is already showing.
//
// MONOTONIC BY DESIGN (Taylor's preference, stated in shared-todo #220): if the
// Prober circles back to an area it probed earlier, the count holds instead of
// dropping. A bar that goes backwards reads as the learner LOSING progress, which
// is the opposite of what this is for.
//
// A turn with no counter (the dark path, or one turn where the Prober forgot the
// tag) holds the last known state rather than blanking the indicator mid-probe.
function nextProgressState(prev, parsed) {
  if (!parsed) return prev || null;

  const total = parsed.total != null ? parsed.total : (prev && prev.total != null ? prev.total : null);
  let current = parsed.current;
  if (prev && prev.current > current) current = prev.current;      // never backwards
  if (total != null && current > total) current = total;           // never past the end
  return { current, total, unit: parsed.unit || (prev && prev.unit) || 'area' };
}

// Dual-export — browser gets globals, Node gets module.exports.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseProbeProgress, nextProgressState };
}
