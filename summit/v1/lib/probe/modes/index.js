// ==== probe mode registry — which mode serves a material; the only file that names a mode ====
// PUBLIC API
//   modeFor(pedagogy)    — the mode object for a session's locked pedagogy name
//   MODES                — frozen { name: modeModule } table
// USED BY: lib/probe/engine.js, lib/probe/wiring.js, server.js
// TO CHANGE: new mode → lib/probe/modes/<name>/index.js with gapfinder's export shape; add to MODES.
// ====
// =====================================================================
// lib/probe/modes/index.js — the mode registry: which pedagogy runs this material?
// =====================================================================
//
// IN ONE LINE: the probe engine asks modeFor(session.pedagogy) and gets a mode object
// (see lib/probe/modes/gapfinder/index.js for the interface). The engine never names
// a mode itself — this registry is the only place that does.
//
// THE INPUT IS THE SESSION'S LOCKED PEDAGOGY (ruling #141, CM-04), never the
// material's config: a professor changing the material must not move an in-flight
// scan onto another interviewer or grader. The pedagogy picks the MODE; the
// material's probe_config.mode still picks the VARIANT inside it (resolveVariant).
//
// AUDIT: THE BET (Design B rationale, logged 2026-10-06). Modes differ in pedagogy,
// not lifecycle. When a SECOND mode lands, three things change here and in the
// engine, and nowhere else:
//   1. its module is added to MODES below (the key is the sessions.pedagogy value);
//   2. the mint paths stamp that name (CM-03 wrote the column; what the MATERIAL
//      stores to choose it is still an open ruling — CM-04's key-name question);
//   3. a mode whose lifecycle differs (several sittings, no single finish) breaks the
//      bet and changes the engine too.
// =====================================================================
'use strict';

const gapfinder = require('./gapfinder/index.js');
const challenge = require('./challenge/index.js');
const codereview = require('./codereview/index.js');

// AUDIT: challenge is registered for the CM-15d skeleton, but no mint path stamps it
// yet (CM-04), so only tests reach it.
// codereview (2026-11-27): minted when the material says probe_config.pedagogy = codereview.
const MODES = Object.freeze({ gapfinder, challenge, codereview });

// Never null, never throws. A NULL/absent pedagogy is a pre-lock row and reads as
// Gap-Finder (ruling #141).
// AUDIT: an UNKNOWN name also falls back to Gap-Finder, silently. Right while
// gapfinder is the only mode; once challenge exists, a typo'd stamp would grade a
// challenge scan with the Gap-Finder grader. Consider a console line here then.
function modeFor(pedagogy) {
  return Object.prototype.hasOwnProperty.call(MODES, pedagogy) ? MODES[pedagogy] : gapfinder;
}

module.exports = { modeFor, MODES };
