// ============================================================
// MODULE: OpenAI adapter — SECRET: (when built) everything only OpenAI's API knows.
// PUBLIC INTERFACE: the adapter interface (see lib/vendors/anthropic.js header) —
//   NAME, ENABLED (false), openStream, openTurn, callTool, createMessage, renderPrompt, clientForKey
// CALLED BY: lib/ai-gateway.js only, and only for a school whose setting names 'openai'
// ASKS: nothing yet
// RULES IT ENFORCES: #117 — while ENABLED is false the gateway refuses it, so the school's
//   learners see "try again shortly" and are NEVER served by Summit's AI instead
// TO CHANGE …: build it → follow the TODO below; flip ENABLED only after a live test (#60)
// NOT YET: everything — interface only; no `openai` dependency installed
// ============================================================
// =====================================================================
// vendors/openai.js — the OpenAI ADAPTER (interface only; DISABLED).
// =====================================================================
//
// Ruling #117 lets a school run Summit on OpenAI with its own key. This file holds
// the adapter's place so the gateway can pick it, but it is NOT implemented:
//
//   ENABLED = false. Every answer throws, and the gateway turns that into the
//   school's "try again shortly" (SchoolAiUnavailableError, reason
//   'vendor_not_enabled') — never a hop to Summit's vendor.
//
// TODO(#117 OpenAI): implement with the official `openai` npm SDK, pinned to an exact
// version and listed in THIRD-PARTY.md. It was NOT added in refactor step 3 because
// this worktree's node_modules is a junction into the main checkout — installing
// would change main's packages without changing main's package.json. What the
// implementation must do, answer by answer:
//   * openStream / openTurn  — stream a chat reply and decode it into Summit events
//     (text / tool / done + usage), the same shape lib/model-stream.js produces
//   * callTool              — a forced function call, returned in Summit's message
//     shape (Anthropic-format Message: content[].type 'tool_use', stop_reason,
//     usage.input_tokens/output_tokens) so no consumer changes
//   * createMessage         — not needed for school calls today (the createMessage
//     sites always run on Summit's account)
//   * renderPrompt          — where OpenAI phrasing of the shared prompt and its
//     private signals (the Prober's <mark> channel, end_probe) goes. Must not edit
//     Scott's prompt text; it may only translate how signals are expressed.
//   * a live test (ruling #60) before ENABLED flips.
// =====================================================================
'use strict';

// PUBLIC — adapter identity. ENABLED = false: the gateway never calls the stubs below.
const NAME = 'openai';
const ENABLED = false;

// internal — not part of the interface — every stub answer throws code 'vendor_not_enabled'
function notEnabled() {
  const err = new Error('the OpenAI adapter is not enabled yet');
  // @ts-ignore — read by the gateway to fail the school's call closed
  err.code = 'vendor_not_enabled';
  throw err;
}

module.exports = {
  NAME,
  ENABLED,
  openStream: notEnabled,
  openTurn: notEnabled,
  callTool: notEnabled,
  createMessage: notEnabled,
  renderPrompt: ({ systemPrompt, tools }) => ({ systemPrompt, tools }),
  clientForKey: notEnabled,
};
