// ==== Class-report privacy floors — the rules every mode's professor section obeys ====
// PUBLIC API
//   MIN_MISCONCEPTION_COHORT (2)      per finding: how many students must share it
//   MIN_MISCONCEPTION_CLASS_SIZE (5)  per material: how many completers a pooled view needs
//   reportsOn(reportMode) -> bool     a material that shares nothing shows nothing
//   completersOf(sessions) -> sessions[]   finished (scored) sessions only
// USED BY: lib/probe/modes/gapfinder/report.js, lib/probe/modes/challenge/report.js
// TO CHANGE: never lower a floor without a re-ruling — it is a consent change (see
//   project_summit_prof_misconceptions_flag; the 5-student gate is ruled).
// ====
// =====================================================================
// lib/probe/class-floors.js — CM-17a: the floors, lifted out of Gap-Finder's shaper
// =====================================================================
//
// IN ONE LINE: the numbers and gates that decide whether a professor may see a pooled
// view at all live here, once, so a second mode cannot ship a section that forgets them.
// Gap-Finder's report.js header asked for exactly this before a second mode arrived.
// The VALUES moved verbatim (2 and 5); nothing about Gap-Finder's output changed
// (pinned by tests/contracts/probe-mode-gapfinder.test.js).
// =====================================================================
'use strict';

const { REPORT_MODE_ORDER } = require('./disclosure.js');

const MIN_MISCONCEPTION_COHORT = 2;
const MIN_MISCONCEPTION_CLASS_SIZE = 5;

function reportsOn(reportMode) {
  return (REPORT_MODE_ORDER[reportMode] ?? 0) > 0;
}

function completersOf(sessions) {
  return (sessions || []).filter((s) => s && s.completion === 'complete');
}

module.exports = { MIN_MISCONCEPTION_COHORT, MIN_MISCONCEPTION_CLASS_SIZE, reportsOn, completersOf };
