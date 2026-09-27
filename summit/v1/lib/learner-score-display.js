'use strict';

// =====================================================================
// learner-score-display.js — server-side handle on the learner scale
// =====================================================================
// IN ONE LINE: this is a THIN RE-EXPORT of public/learner-scale.js, which is the
// single band table shared by the server and by every browser page that shows a
// learner a score.
//
// WHY IT IS NOT THE IMPLEMENTATION. The same table has to run in three browser
// pages (probe.html, index.html, demo/session.html) and on the server. A browser
// cannot require() lib/, so the implementation lives under public/ where a
// <script src> can reach it, and the server reaches it from here. Before this,
// the cuts existed in three hand-mirrored copies and had already drifted — the
// demo still banded Expert at 85 after the product moved to 90.
//
// The full rationale, the ruling it implements, and the "never apply this to a
// prof/research/ops/stored value" rule all live in public/learner-scale.js.
// Read that file; this one only forwards.

const scale = require('../public/learner-scale.js');

module.exports = {
  ...scale,
  // Kept for the server's own call sites, which read it as a tier NAME.
  // public/learner-scale.js calls the field `name`; the older server code called
  // it `label`. Both are present so neither spelling silently reads undefined.
  BANDS: scale.BANDS.map((b) => ({ ...b, label: b.name })),
};
