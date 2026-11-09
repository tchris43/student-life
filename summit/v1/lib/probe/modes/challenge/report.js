// ==== Challenge professor section — what a professor sees of a class's interviews ====
// PUBLIC API
//   shapeReportSection({ reportMode, sessions }) -> section   (pure)
// USED BY: lib/probe/modes/challenge/index.js (mode.shapeReportSection → the class report route)
// TO CHANGE: a new field reaching a professor is a CONSENT change (ruling #164 item 15).
// ====
// =====================================================================
// lib/probe/modes/challenge/report.js — CM-17b
// =====================================================================
//
// IN ONE LINE: counts, how many students got each verdict, and the average per area —
// and NOTHING per student: no names, no keys, no session ids, no moves, no quotes, no
// code. Pooled numbers appear only once 5 students have finished (the shared floor,
// lib/probe/class-floors.js); below that the professor sees counts only.
//
// Reads only each session's `profReport` (grade.js writes { verdict, overall, areas[{id,
// label, p}] } there and nothing else) plus completion/phase for the counts.
// RULE: name every field that crosses — never spread a session row (privacy).
// =====================================================================
'use strict';

const { MIN_MISCONCEPTION_CLASS_SIZE, reportsOn, completersOf } = require('../../class-floors.js');
const { VERDICTS } = require('./verdict.js');

// Does attempt `a` beat attempt `b` for the professor's view? More messages wins; a
// tie (or a missing count) goes to the newer one, which is the old rule.
function fullerOrNewer(a, b) {
  const am = Number(a.messageCount) || 0;
  const bm = Number(b.messageCount) || 0;
  if (am !== bm) return am > bm;
  return String(a.createdAt || '') > String(b.createdAt || '');
}

function shapeReportSection({ reportMode, sessions }) {
  if (!reportsOn(reportMode)) return { mode: 'none', reportsDisabled: true, pedagogy: 'challenge' };
  const all = sessions || [];
  // ONE finished attempt per student — a retake must never count twice toward the
  // 5-student floor (the 2026-08-26 consent bug, Gap-Finder's _latestPerStudent).
  // Which one: the FULLER attempt (more transcript messages), ties to the latest
  // (ruling #173). Since #172 a one-message retake is graded, and it must not replace
  // a student's full interview in what the professor sees.
  const chosen = new Map();
  for (const s of completersOf(all)) {
    const key = s.studentKey || s.sessionId;
    const held = chosen.get(key);
    if (!held || fullerOrNewer(s, held)) chosen.set(key, s);
  }
  const done = [...chosen.values()];
  const out = {
    pedagogy: 'challenge',
    mode: reportMode,
    counts: { completed: done.length, started: all.length },
  };
  if (done.length < MIN_MISCONCEPTION_CLASS_SIZE) {
    out.aggregateWithheld = { reason: 'cohort_too_small', need: MIN_MISCONCEPTION_CLASS_SIZE, have: done.length };
    return out;
  }
  const verdictCounts = Object.fromEntries(VERDICTS.map((v) => [v, 0]));
  const areaSums = {};
  for (const s of done) {
    const r = s.profReport || {};
    if (Object.prototype.hasOwnProperty.call(verdictCounts, r.verdict)) verdictCounts[r.verdict] += 1;
    for (const a of r.areas || []) {
      if (!a || typeof a.p !== 'number') continue;
      const acc = areaSums[a.id] || (areaSums[a.id] = { label: String(a.label || a.id), sum: 0, n: 0 });
      acc.sum += a.p; acc.n += 1;
    }
  }
  out.verdictCounts = verdictCounts;
  out.areaAverages = Object.entries(areaSums).map(([id, a]) => ({ id, label: a.label, average: Math.round(100 * a.sum / a.n), n: a.n }));
  return out;
}

module.exports = { shapeReportSection };
