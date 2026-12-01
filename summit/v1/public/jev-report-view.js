// jev-report-view.js — wording and stepping for the student click-through report.
// Pure functions, no DOM, no fetch. Loaded via <script> in jev-report.html (global) and
// via require() in node:test (dual export at the bottom).
//
// WHY WORDS LIVE HERE: a student card carries a status and nothing else (no numbers, no link
// names — lib/probe/jev-report-cards.js). The sentence under it is fixed wording, never model
// text, so it cannot hand over the answer to a gap. Capacity-pointed: "you showed", not "you got right".
// AUDIT: names come from the decomposer (model-authored); the page must set them with textContent.
var JEV_STATUS_TEXT = {
  clear: { word: 'Clear', band: 'held', sentence: 'You showed the reasoning for this concept clearly, in your own words.' },
  building: { word: 'Building', band: 'shaky', sentence: 'Part of the reasoning for this concept was clear in your answers. The rest was not there yet this session.' },
  not_yet: { word: 'Not yet', band: 'gap', sentence: 'The reasoning for this concept was not there yet this session. This is where the real work is.' },
  different_question: { word: 'Covered differently', band: 'shaky', sentence: 'This concept came up through a different question than planned, so only what you showed is counted. Nothing is held against you.' },
};

function statusText(status) {
  return JEV_STATUS_TEXT[status] || { word: 'Not covered', band: 'shaky', sentence: 'This concept was not covered this time.' };
}

function stepIndex(i, delta, n) {
  return Math.max(0, Math.min(n - 1, i + delta));
}

function summaryCounts(cards) {
  var c = { clear: 0, building: 0, not_yet: 0, different_question: 0 };
  (cards || []).forEach(function (card) { if (c[card.status] !== undefined) c[card.status] += 1; });
  return c;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { statusText: statusText, stepIndex: stepIndex, summaryCounts: summaryCounts };
