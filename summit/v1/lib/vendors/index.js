// ==== Vendor list — the adapters, keyed by the name a school's setting uses ====
// PUBLIC API: { anthropic, openai } — adapter modules
// USED BY: lib/ai-gateway.js
// TO CHANGE: add a vendor → require it here under the name schools will use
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
