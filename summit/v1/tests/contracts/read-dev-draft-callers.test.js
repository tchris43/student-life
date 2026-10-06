// @covers X6
//
// CONTRACT — who may call readDevDraft().
//
// WHY THIS EXISTS. readDevDraft ignores the learner's opt-in: it returns the saved
// dev draft to whoever asks. A learner-path caller would re-run the 2026-08-03
// incident, when five probe-pipeline prompts served unpublished drafts to real
// learners with no signal. Learner-facing code must resolve prompts through
// loadActivePromptFor / getDraftPromptForAgent (lib/prompt-registry.js), which check
// the summit_draft_optin cookie.
//
// WHAT IT PINS: the only callers are prompt-registry.js itself (its two gated
// resolvers) and two admin/status sites in server.js — GET /api/prompt/draft-status
// (whether a draft exists, no content) and GET /api/prompt/draft (password-gated
// read-back for the editor). Anything else is red.
//
// COUNTER-EXAMPLE: call readDevDraft() from any lib/ module, a route, or a third
// server.js site and this goes red (seen red 2026-10-05 with a call injected into
// lib/probe-v2.js).
//
// Run: node --test tests/contracts/read-dev-draft-callers.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { callSites } = require('./helpers/source-calls.js');

test('readDevDraft() is called only by the registry and the two admin/status sites', () => {
  const sites = callSites('readDevDraft');
  const counts = Object.fromEntries(Object.entries(sites).map(([f, lines]) => [f, lines.length]));
  assert.deepEqual(counts, { 'lib/prompt-registry.js': 2, 'server.js': 2 },
    `readDevDraft() callers changed: ${JSON.stringify(sites)}. It is viewer-blind — a learner-facing `
    + 'caller must use loadActivePromptFor or getDraftPromptForAgent instead.');
});
