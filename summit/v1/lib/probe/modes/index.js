// ============================================================
// MODULE: probe mode registry — SECRET: which mode module serves a given material.
//   The only file that names a mode; the engine never does.
// PUBLIC INTERFACE (what other code may call):
//   modeFor(probeConfig) — the mode object for this material's probe_config (or null)
//   MODES                — frozen { name: modeModule } table of every registered mode
// CALLED BY: lib/probe/engine.js (runTurn, readResult), lib/probe/wiring.js, server.js
//   ASKS: lib/probe/modes/gapfinder/index.js
// RULES IT ENFORCES: #111 engine owns lifecycle, modes own pedagogy — this registry is
//   the single seam between them.
// TO CHANGE …:
//   add a probe mode → new folder lib/probe/modes/<name>/ whose index.js exports the
//     same interface as gapfinder/index.js; add it to MODES; make modeFor read
//     probeConfig (probably a new `pedagogy` key — `mode` already means "variant");
//     engine untouched; mirror tests/contracts/probe-mode-gapfinder.test.js
//   then fix every modeFor(null) call (grep it) so result + scoring read the config first
// NOT YET: modeFor ignores its argument (one mode today); modeFor(null) is used on the
//   result read (engine.js), the scoring/prober wiring (wiring.js) and server.js's
//   resolveProberPrompt alias, because those paths hold no material config.
// TESTS THAT PIN IT: tests/contracts/probe-mode-gapfinder.test.js,
//   tests/contracts/probe-engine-turn.test.js, tests/contracts/probe-engine-result.test.js
// ============================================================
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

// CONTRACT modeFor(probeConfig: object | null) -> mode object   (synchronous)
//   The mode interface documented at the top of lib/probe/modes/gapfinder/index.js.
//   PROMISES: never null, never throws — any config (absent, corrupt, unknown mode)
//     gets a mode. Variant choice is the mode's job (mode.resolveVariant), not this one.
// eslint-disable-next-line no-unused-vars
function modeFor(probeConfig) {
  return gapfinder;
}

module.exports = { modeFor, MODES };
