// ==== OpenAI adapter — interface only, switched off (ENABLED = false) ====
// PUBLIC API: the adapter interface (see lib/vendors/anthropic.js); every answer throws 'vendor_not_enabled'
// USED BY: lib/ai-gateway.js, which refuses it while ENABLED is false (the school's learners see "try again shortly")
// TO CHANGE: build it → the TODO below here; flip ENABLED after a live test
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
//   * createMessage         — NEEDED: A4 scoring and both session summaries send
//     their own request body through createMessage and route to the school's vendor
//     (ruling #122), so it must translate an Anthropic-format body and answer
//     in Anthropic-format Message shape
//   * renderPrompt          — where OpenAI phrasing of the shared prompt and its
//     private signals (the Prober's <mark> channel, end_probe) goes. Must not edit
//     Scott's prompt text; it may only translate how signals are expressed.
//   * a live test (ruling #60) before ENABLED flips.
// =====================================================================
'use strict';

const NAME = 'openai';
const ENABLED = false;

// internal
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
