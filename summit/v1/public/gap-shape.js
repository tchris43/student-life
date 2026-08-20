// gap-shape.js — name the SHAPE of a class's scores on one concept.
// Pure function, no DOM, no fetch — testable in Node.
//
// Loaded via <script src="/gap-shape.js"> in class-gap-map.html (global), and via
// require() in node:test. Same dual-export pattern as probe-report-rows.js and
// probe-join.js.
//
// WHY THIS IS ITS OWN FILE. The sentence this returns is shown to a professor as a
// finding — "The class splits in two" is a claim that changes what they do on
// Thursday. That is judgment, not formatting, and judgment that lives inline in a
// 900-line HTML file gets edited by someone who never sees what it asserts.
//
// WHY IT EXISTS AT ALL. The report used to show a class MEAN per concept. A mean
// cannot distinguish "everyone is at 55" from "half the class at 20 and half at
// 90", and those call for opposite responses — a reteach versus a targeted note to
// nine people. The dot strip shows the difference; this names it.
//
// THE POSTURE IS CONSERVATIVE ON PURPOSE. Every branch is a claim about a real
// class, so a distribution that does not clearly match one returns '' and the row
// shows dots with no sentence. Saying nothing is correct; guessing is not. A wrong
// shape is worse than no shape, because a professor who reteaches a split that does
// not exist wastes a lecture and trusts the tool less afterwards.

// Below this many students, no shape is claimed at all. Four scores can look like
// anything, and a confident sentence over n=3 is exactly the kind of false
// precision that makes a professor stop believing the rest of the page.
var MIN_N = 4;

// EVERY THRESHOLD BELOW WAS MEASURED, NOT GUESSED. The first version of this file
// used round numbers picked by eye and got three of six real distributions wrong —
// most damagingly, it called a class bunched at 61 "almost nobody has this",
// because it treated "entirely below 70" as "at the bottom". Those are different
// classes and they need different lectures. The values here separate the six
// reference distributions in tests/unit/gap-shape.test.js with margin on each side.

// A gap this wide between consecutive scores, with real mass on both sides, is a
// split class. Measured: a genuine split shows ~38; the widest gap in a merely
// scattered class is ~16.
var BIMODAL_GAP = 22;

// Standard deviation above this means the class shares no story about the concept.
// Measured: scattered ~17.6, versus ~10 for a loose-but-single group.
var WIDE_SD = 15;

// A mean below this is a class at the BOTTOM, not merely below the ready line.
// Measured: a low clump sits near 25; a middling group near 54.
var LOW_MEAN = 45;

// Tight enough to be one clump rather than a loose crowd. Measured: a real clump
// sits near 3, a loose middling group near 10.
var TIGHT_SD = 8;

// At most this share below the ready line still counts as the room holding it.
var SOLID_SHARE = 0.15;

// The point where an idea holds up under questioning and transfers. Same 70 the
// report draws as a reference line and counts "below 70" against.
var READY = 70;

function shapeOfScores(scores) {
  var list = (Array.isArray(scores) ? scores : []).filter(function (v) {
    return typeof v === 'number' && isFinite(v);
  });
  var n = list.length;
  if (n < MIN_N) return '';

  var sorted = list.slice().sort(function (a, b) { return a - b; });
  var below = sorted.filter(function (v) { return v < READY; }).length;
  var mean = sorted.reduce(function (a, b) { return a + b; }, 0) / n;
  var sd = Math.sqrt(sorted.reduce(function (a, v) {
    return a + (v - mean) * (v - mean);
  }, 0) / n);

  // BIMODALITY IS CHECKED FIRST, and the order is load-bearing: a split class has a
  // large standard deviation too, so a spread check running first would swallow it
  // and report "spread wide" for the one shape that most changes what a professor
  // does. Find the widest gap between consecutive scores and ask whether both sides
  // hold a real share of the class.
  var widestGap = 0, gapAt = 0;
  for (var i = 1; i < n; i++) {
    var g = sorted[i] - sorted[i - 1];
    if (g > widestGap) { widestGap = g; gapAt = sorted[i - 1] + g / 2; }
  }
  var lowSide = sorted.filter(function (v) { return v < gapAt; }).length;
  if (widestGap >= BIMODAL_GAP && lowSide >= n * 0.25 && lowSide <= n * 0.75) {
    return 'The class splits in two.';
  }

  // Past here the class is one group. Everything below describes WHERE that group
  // sits, so each branch tests the mean rather than the count below the line —
  // that distinction is the bug the first version shipped.
  if (sd > WIDE_SD) return 'Spread wide — no shared story.';
  if (mean < LOW_MEAN) return 'Almost nobody has this.';
  if (below <= n * SOLID_SHARE) return 'Solid across the room.';
  // The specific case worth naming separately: a TIGHT clump that is close but
  // short. It wants a nudge, not a reteach, and a professor reading only the mean
  // would treat it the same as a class at 30.
  if (sd <= TIGHT_SD && mean >= 55 && mean < READY) return 'Bunched just under the line.';

  return '';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { shapeOfScores, MIN_N, BIMODAL_GAP, WIDE_SD, LOW_MEAN, TIGHT_SD, READY };
}
