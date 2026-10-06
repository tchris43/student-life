// ==== probe mode registry — which mode serves a material; the only file that names a mode ====
// PUBLIC API
//   modeFor(probeConfig) — the mode object (today always Gap-Finder)
//   MODES                — frozen { name: modeModule } table
// USED BY: lib/probe/engine.js, lib/probe/wiring.js, server.js
// TO CHANGE: new mode → lib/probe/modes/<name>/index.js with gapfinder's export shape; add to MODES.
// ====
// =====================================================================
// lib/probe/modes/index.js — the mode registry: which pedagogy runs this material?
// =====================================================================
//
// IN ONE LINE: the probe engine asks modeFor(probeConfig) and gets a mode object
// (see lib/probe/modes/gapfinder/index.js for the interface). The engine never names
// a mode itself — this registry is the only place that does.
//
// TODAY THERE IS ONE MODE. Every material — a stored probe_config.mode of
// 'gapfinder' / 'pretest' / 'lecture', a corrupt one, or none at all — runs the
// Gap-Finder family, and the mode itself picks the VARIANT (resolveVariant). So
// modeFor() ignores its argument and the result is the same on every path.
//
// AUDIT: THE BET (Design B rationale, logged 2026-10-06). Modes differ in pedagogy,
// not lifecycle. When a SECOND mode lands, three things change here and in the
// engine, and nowhere else:
//   1. modeFor() reads probeConfig (probably a new `pedagogy` key, so the existing
//      `mode` key keeps meaning "variant") and returns the matching module;
//   2. the paths that today call modeFor(null) because they hold a session but not
//      its material's config — the result read and the scoring wiring — must read
//      the config first (one more query each). Grep `modeFor(null)`;
//   3. a mode whose lifecycle differs (several sittings, no single finish) breaks the
//      bet and changes the engine too.
// =====================================================================
'use strict';

const gapfinder = require('./gapfinder/index.js');

const MODES = Object.freeze({ gapfinder });

// Never null, never throws. Ignores its argument today (one mode).
// eslint-disable-next-line no-unused-vars
function modeFor(probeConfig) {
  return gapfinder;
}

module.exports = { modeFor, MODES };
