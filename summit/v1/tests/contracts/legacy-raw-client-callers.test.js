// @covers L19
//
// CONTRACT — who may read the raw vendor SDK client (legacyRawClient()).
//
// WHY THIS EXISTS. This exists so a split-out route module can't quietly start
// reading the raw vendor SDK object again. On 2026-09-22 (risk register L19) four
// files each read the raw Anthropic stream themselves, so when Sentry wrapped the SDK
// every streaming turn in the product died at once. The AI gateway (lib/ai-gateway.js)
// is now the one door; legacyRawClient() is the escape hatch kept ONLY for the six
// server.js call sites that predate it (A4 scoring, score-test, two summary paths,
// two OCR reads). New code goes through streamModel / callModelWithTool.
//
// WHAT IT PINS: exactly six calls, all in server.js. No file under lib/ (other than
// the gateway's own definition), no scripts/, and no future routes/ folder may call it.
// Moving one of the six into a route module is fine — update the expected map in the
// same commit, on purpose.
//
// COUNTER-EXAMPLE: add `legacyRawClient()` to any lib/ or routes/ file, or a seventh
// call in server.js, and this goes red (seen red 2026-10-05 with a call injected
// into lib/probe-v2.js).
//
// Run: node --test tests/contracts/legacy-raw-client-callers.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { callSites } = require('./helpers/source-calls.js');

test('legacyRawClient() is called at exactly the six known server.js sites and nowhere else', () => {
  const sites = callSites('legacyRawClient');
  const counts = Object.fromEntries(Object.entries(sites).map(([f, lines]) => [f, lines.length]));
  assert.deepEqual(counts, { 'server.js': 6 },
    `legacyRawClient() callers changed: ${JSON.stringify(sites)}. Route new model calls through `
    + 'streamModel / callModelWithTool (lib/ai-gateway.js), never the raw SDK client.');
});
