// ============================================================
// MODULE: vendor list — SECRET: which adapters exist, keyed by the vendor name a school's
//   setting uses ('anthropic', 'openai').
// PUBLIC INTERFACE: { anthropic, openai } — adapter modules (interface: lib/vendors/anthropic.js header)
// CALLED BY: lib/ai-gateway.js only   ASKS: ./anthropic.js, ./openai.js
// RULES IT ENFORCES: Design B — agents never name a vendor; only the gateway reads this list
// TO CHANGE …: add a vendor → require it here under the name schools will use
// NOT YET: openai is listed but ENABLED=false
// ============================================================
// =====================================================================
// vendors/index.js — the list of AI vendor adapters the gateway can pick from.
// =====================================================================
//
// Every adapter answers the same five questions (see lib/vendors/anthropic.js):
// openStream, openTurn, callTool, createMessage, renderPrompt. Only the AI gateway
// (lib/ai-gateway.js) requires this file; no agent ever names a vendor
// (Design B: "the gateway picks the adapter, so agents never name a vendor").
// =====================================================================
'use strict';

const anthropic = require('./anthropic.js');
const openai = require('./openai.js');

module.exports = {
  anthropic,
  // Interface only, ENABLED = false — see the TODO in openai.js.
  openai,
};
