// ============================================================
// MODULE: Gap-Finder student view — SECRET: which fields of a finished report reach the
//   learner's own screen, and the raw -> 70-100 display-scale shift.
// PUBLIC INTERFACE (what other code may call):
//   studentReportView(result) — the report fields for the 'ready' payload (allowlist)
//   toLearnerGaps(gaps)       — per-principle rows shifted to the display scale
//   toLearnerCards(cards)     — misconception cards shifted (the rows that actually render)
// CALLED BY: ./index.js (studentReportView) -> lib/probe/engine.js readResult
//   ASKS: lib/learner-score-display.js (toLearnerScore, rawStatus — shared with the browser)
// RULES IT ENFORCES: answer firewall, read side — never probe_prof_report, never an
//   answer; every learner-facing number is display-scale, status is from the RAW score.
// TO CHANGE …:
//   show the learner a new report field → name it in studentReportView (never spread
//     the row); if it is a score, shift it with toLearnerScore; pin it in
//     tests/contracts/probe-engine-result.test.js
//   change the display scale or thresholds → lib/learner-score-display.js /
//     public/learner-scale.js, not here
// NOT YET: principleGaps is still shipped though probe.html no longer renders it.
// TESTS THAT PIN IT: tests/contracts/probe-engine-result.test.js
// ============================================================
// =====================================================================
// lib/probe/modes/gapfinder/student-view.js — what the learner sees of a scored
// Gap-Finder report.
// =====================================================================
//
// IN ONE LINE: the report fields the learner's own screen receives, with every score
// shifted onto the learner display scale. The probe engine decides WHETHER the
// learner may read a result (owner, phase, recovery) and adds the disclosure; this
// file decides WHAT of a finished Gap-Finder report crosses.
//
// HISTORY. Moved out of lib/probe-v2.js handleProbeV2Result on 2026-10-06 (refactor
// step 2, Design B, rulings #111/#115). numOrNull / toLearnerGaps / toLearnerCards
// are verbatim (they were nested inside the handler); studentReportView is the
// handler's old 'ready' line with the engine-owned keys (status, projectId, the
// disclosure) left in the engine, in the same order.
//
// AUDIT: THIS IS AN ALLOWLIST. Every key is named; nothing is spread from the row.
// The row also carries probe_prof_report — spreading it would put the professor's
// report on the learner's screen. Pinned by tests/contracts/probe-engine-result.test.js.
// =====================================================================
'use strict';

const { toLearnerScore, rawStatus } = require('../../../learner-score-display.js');

// ── THE LEARNER'S DISPLAY SCALE (Taylor 2026-09-22) ──────────────────────────
// Every number that crosses to the learner's own screen is shifted onto the
// 70-100 display scale here, at the firewall, so no surface downstream has to
// remember to do it. The RAW score stays in the database and keeps flowing to
// the prof, research and ops surfaces untouched — those read the row, not this
// response.
//
// `scoreStatus` IS COMPUTED FROM THE RAW NUMBER, NOT THE DISPLAYED ONE. The
// client's gap/fragile/holding thresholds (50/65) are raw-scale, and the remap
// compresses everything below raw 70 into the high 70s — so re-deriving status
// client-side from the shifted number would collapse three statuses into one and
// paint a bombed principle green. Deciding it here keeps the colour honest while
// the number reads kindly.
//
// scoreRank IS THE RAW SCORE, AND IT EXISTS ONLY SO THE CLIENT CAN SORT.
//
// The map's spine is weakest-first ordering. Below raw 70 the display scale is
// 7:1, so raw 42 and raw 48 both become 76 — sorting on the displayed number
// collapses the ordering to arbitrary across most of a real report, because most
// of a real report is in that range (measured: lecture median 51).
//
// AUDIT: this is a RAW number on a learner payload, which every other field here
// exists to avoid. It is named for its only legitimate use and it must never be
// RENDERED. A unit test asserts no page prints it; if you need a number on screen,
// `score` is the one that is safe to show.
// internal — not part of the interface
function numOrNull(v) {
  return (typeof v === 'number' && Number.isFinite(v)) ? v : null;
}

// THE THRESHOLDS ARE NOT DEFINED HERE ANY MORE. rawStatus comes from
// public/learner-scale.js, the one file the server and all three browser pages
// share, so the colour cannot disagree across surfaces. It was a local copy in
// the first cut of this change; the copy is exactly what the shared file exists
// to remove.

// Shift the per-principle rows. Shape is preserved exactly — the client already
// reads `score`, so it keeps reading `score` and simply gets the display value.
//
// NOTE ON WHAT THIS ACTUALLY FEEDS. principleGaps fed renderGapView, which
// probe.html:2877 marks "NO LONGER RENDERED (2026-08-19)". It is shifted anyway
// because the field is still in the payload and a future surface that picks it
// up must not get raw numbers by default. THE LIVE ARRIVAL SCREEN READS `cards`
// — see toLearnerCards below, which is the one that reaches pixels.
// CONTRACT toLearnerGaps(gaps: [{ principle_id, score, … }] | any) -> same shape with
//   score = display value, plus scoreStatus (from RAW) and scoreRank (RAW, sort-only).
//   Pure; a non-array is returned unchanged.
function toLearnerGaps(gaps) {
  if (!Array.isArray(gaps)) return gaps;
  return gaps.map((g) => {
    if (!g || typeof g !== 'object') return g;
    return { ...g, score: toLearnerScore(g.score), scoreStatus: rawStatus(g.score), scoreRank: numOrNull(g.score) };
  });
}

// THE ONE THAT RENDERS. arrRows (probe.html:3385) builds every per-principle row
// on the arrival screen from `cards`, not from principleGaps — principle_gaps
// omits unprobed principles by schema, so cards is the only complete source.
// Missing this is how the first cut of the remap shipped a shifted dial sitting
// directly above a column of raw numbers (intent-check, 2026-09-22).
//
// AUDIT: an 'unprobed' card has score null and MUST stay null — toLearnerScore
// returns null for null, and arrRows keys "not probed" off status, not score. A
// card that turned into a 70 here would claim a measurement nobody took.
// CONTRACT toLearnerCards(cards: [{ score|null, … }] | any) -> same, shifted like
//   toLearnerGaps; a null score stays null. Pure.
function toLearnerCards(cards) {
  if (!Array.isArray(cards)) return cards;
  return cards.map((c) => {
    if (!c || typeof c !== 'object') return c;
    return { ...c, score: toLearnerScore(c.score), scoreStatus: rawStatus(c.score), scoreRank: numOrNull(c.score) };
  });
}


// The 'ready' payload's report fields, in the order the handler always emitted them.
// FIREWALL: only the student report + per-principle SCORES — never prof_report, never
// gap-fill. See the long note at the call site in lib/probe/engine.js.
// CONTRACT studentReportView(result: the db.getProbeResult row) -> { studentReport,
//   principleGaps, gapClasses, cards: [...] | null, transfer: … | null, lectureScore,
//   headline: string | null }   Pure. Key order is pinned by the result contract test.
//   DON'T: add `...result` or any field not named here.
function studentReportView(result) {
  return {
    studentReport: result.studentReport,
    principleGaps: toLearnerGaps(result.principleGaps),
    gapClasses: result.gapClasses,
    cards: result.cards ? toLearnerCards(result.cards) : null,
    transfer: result.transfer ?? null,
    lectureScore: toLearnerScore(result.lectureScore),
    headline: result.headline ?? null,
  };
}

module.exports = { studentReportView, toLearnerGaps, toLearnerCards };
