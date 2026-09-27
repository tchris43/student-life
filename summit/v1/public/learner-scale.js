// learner-scale.js — THE learner-facing score scale. One file, every surface.
//
// IN ONE LINE: the Scorer measures 0-100 honestly; this shifts that number onto a
// 70-100 display scale so no learner is ever shown a number below 70, and every
// screen that shows a learner a score reads its bands from HERE.
//
// Loaded via <script src="/learner-scale.js"> in probe.html, index.html and
// demo/session.html (global `LearnerScale`), and via require() in node — the
// dual-export at the bottom handles both. lib/learner-score-display.js is a thin
// server-side re-export of this file, so there is exactly one band table in the
// product.
//
// WHY ONE FILE (Taylor 2026-09-22: "the whole journey, if that is easy to keep in
// sync that would be best"). Before this, the band cuts existed in three
// hand-mirrored copies — gvBand in probe.html, vBand in demo/session.html, and the
// server's own table — and they had already drifted: the demo still banded Expert
// at 85 after the product moved to 90. A copy is a future disagreement.
//
// THE RULING, verbatim: "I want learners to get like a 70 at the lowest for
// forming. 80 would be core, 90 would be advanced, and 100 would be excellent."
//
// WHAT THIS IS, said plainly: it IS inflation of the displayed number relative to
// the Scorer's scale, which is explicitly written to resist inflation. Taylor ruled
// it; the mapping goes to Scott (#348) because the scale is his.
//
// NEVER APPLY THIS TO A PROF, RESEARCH, OPS OR STORED VALUE. It is a render-time
// transform for a learner's own screen. The database keeps raw, and every
// non-learner surface reads the row, not this.

(function (global) {
  'use strict';

  // RAW band floors. These MUST equal CUTOFFS in lib/tier-ladder.js, which derives
  // them from the anchors in prompts/agent_scorer.md ("The Scale"). They are
  // duplicated as literals rather than required, because this file also runs in a
  // browser where require() does not exist.
  //
  // AUDIT: the duplication is guarded by a test, not by the language —
  // tests/unit/learner-score-display.test.js asserts these equal tier-ladder's
  // CUTOFFS and goes red the moment either side moves alone. That test IS the sync
  // mechanism; do not delete it as redundant.
  var RAW_CORE = 70;       // agent_scorer.md: "70 — ready to advance"
  var RAW_ADVANCED = 80;   // "between 80 and 90, understanding holds under pressure"
  var RAW_MASTERY = 90;    // "90–92 — expert-of-the-field ... Expert-only-gets-90"

  // raw floor -> display floor, weakest first. `tag` is the CSS class; `name` is
  // what the learner reads; `desc` is the one-line read under it.
  var BANDS = [
    { raw: 0,            display: 70,  tag: 'forming',   name: 'Forming',
      desc: 'The understanding is forming — real in places, with holes still to close.' },
    { raw: RAW_CORE,     display: 80,  tag: 'core',      name: 'Core',
      desc: 'This holds under pressure and transfers. Solid understanding.' },
    { raw: RAW_ADVANCED, display: 90,  tag: 'advanced',  name: 'Advanced',
      desc: 'You derive this cold, with no prompting. Strong command.' },
    { raw: RAW_MASTERY,  display: 100, tag: 'excellent', name: 'Excellent',
      desc: 'Expert territory — multiple perspectives and topic-wide depth.' },
  ];

  // Status thresholds are RAW-scale and stay that way: they decide a COLOUR, and a
  // colour must keep telling the truth even while the number reads kindly. Called
  // on the raw value before any shift.
  var RAW_STATUS_HOLDING = 65;
  var RAW_STATUS_FRAGILE = 50;

  function rawStatus(score) {
    if (typeof score !== 'number' || !isFinite(score)) return 'none';
    if (score >= RAW_STATUS_HOLDING) return 'holding';
    if (score >= RAW_STATUS_FRAGILE) return 'fragile';
    return 'gap';
  }

  // Shift a raw 0-100 Scorer number onto the learner's 70-100 display scale.
  // null/undefined/NaN in -> null out: "not probed" and "probed and weak" are
  // different claims, and turning the first into a 70 invents a measurement.
  function toLearnerScore(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== 'number' || !isFinite(raw)) return null;

    var r = Math.max(0, Math.min(100, raw));
    if (r >= RAW_MASTERY) return 100;          // top band is a point, not a range

    for (var i = BANDS.length - 2; i >= 0; i -= 1) {
      var band = BANDS[i];
      if (r >= band.raw) {
        var next = BANDS[i + 1];
        var rawSpan = next.raw - band.raw;             // 70, 10, 10
        var displaySpan = next.display - band.display; // 10, 10, 10
        // A value must never cross INTO the next band's floor and read as the tier
        // above. TWO guards, deliberately redundant: floor, and the clamp. Either
        // alone suffices (verified by counter-example 2026-09-22); both are kept so
        // a later switch to round() stays safe.
        var offset = Math.floor(((r - band.raw) / rawSpan) * displaySpan);
        return band.display + Math.min(offset, displaySpan - 1);
      }
    }
    return 70;
  }

  /** The band for a DISPLAY value (what the learner's screen already holds). */
  function bandForDisplay(display) {
    if (typeof display !== 'number' || !isFinite(display)) return null;
    var out = BANDS[0];
    for (var i = 0; i < BANDS.length; i += 1) {
      if (display >= BANDS[i].display) out = BANDS[i];
    }
    return out;
  }

  /** The band for a RAW value. Same band the display value will land in. */
  function bandForRaw(raw) {
    if (typeof raw !== 'number' || !isFinite(raw)) return null;
    var r = Math.max(0, Math.min(100, raw));
    var out = BANDS[0];
    for (var i = 0; i < BANDS.length; i += 1) {
      if (r >= BANDS[i].raw) out = BANDS[i];
    }
    return out;
  }

  var API = {
    BANDS: BANDS,
    RAW_BAND_FLOORS: { core: RAW_CORE, advanced: RAW_ADVANCED, mastery: RAW_MASTERY },
    RAW_STATUS_HOLDING: RAW_STATUS_HOLDING,
    RAW_STATUS_FRAGILE: RAW_STATUS_FRAGILE,
    toLearnerScore: toLearnerScore,
    rawStatus: rawStatus,
    bandForDisplay: bandForDisplay,
    bandForRaw: bandForRaw,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else global.LearnerScale = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
