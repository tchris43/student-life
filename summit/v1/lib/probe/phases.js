// =====================================================================
// lib/probe/phases.js — the four phases a probe session moves through.
// =====================================================================
//
// IN ONE LINE: the phase names the probe engine writes and every reader (db.js,
// the class report, the /api/chat hand-off) branches on. A leaf module so the
// engine and the modes can both read it without the modes depending on the engine.
//
// HISTORY. Moved verbatim out of lib/probe-v2.js on 2026-10-06 (refactor step 2,
// Design B, rulings #111/#115). lib/probe-v2.js re-exports both names.
// =====================================================================
'use strict';

// Probe v2 phase names (single source of truth for the handler + routing).
const PHASES = {
  ACTIVE: 'probe_v2_active',
  SCORING: 'probe_v2_scoring',
  REPORT: 'probe_v2_report',
  INCOMPLETE: 'probe_v2_incomplete',
};

// Any session whose phase is in this set routes to handleProbeV2Chat from
// /api/chat (mirrors probe-chat.js PROBE_PHASES). Non-active phases 409 inside.
const PROBE_V2_PHASES = new Set(Object.values(PHASES));

module.exports = { PHASES, PROBE_V2_PHASES };
