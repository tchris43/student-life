// @covers L19
//
// CONTRACT — who may read the raw vendor SDK client, and who may load the SDK.
//
// WHY THIS EXISTS. This exists so a split-out route module can't quietly start
// reading the raw vendor SDK object again. On 2026-09-22 (risk register L19) four
// files each read the raw Anthropic stream themselves, so when Sentry wrapped the SDK
// every streaming turn in the product died at once. The AI gateway (lib/ai-gateway.js)
// is the one door, and since refactor step 3 (2026-10-06, ruling #117) the vendor's
// SDK lives behind it in ONE adapter file, lib/vendors/anthropic.js.
//
// WHAT IT PINS:
//   1. legacyRawClient() — the old escape hatch handing out the SDK client — has
//      ZERO callers. Its six server.js sites (A4 scoring, score-test, two summary
//      paths, two OCR reads) now go through createMessage / ocrMessageClient.
//      (Count changed deliberately 6 -> 0 in the step-3 move commit.)
//   2. In Summit's own runtime code, only lib/vendors/ may require the vendor SDK.
//      lib/replay-worker.js is the one known exception: the offline replay harness,
//      never on a learner's request path.
//
// COUNTER-EXAMPLE: add `legacyRawClient()` anywhere, or `require('@anthropic-ai/sdk')`
// to any lib/ or routes/ file or server.js, and this goes red (seen red 2026-10-06
// with a require injected into lib/probe-v2.js).
//
// Run: node --test tests/contracts/legacy-raw-client-callers.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { callSites, V1_ROOT } = require('./helpers/source-calls.js');

test('legacyRawClient() has no callers anywhere — the six legacy sites go through the gateway', () => {
  const sites = callSites('legacyRawClient');
  assert.deepEqual(sites, {},
    `legacyRawClient() callers reappeared: ${JSON.stringify(sites)}. Route model calls through `
    + 'streamModel / callModelWithTool / createMessage (lib/ai-gateway.js), never the raw SDK client.');
});

test('only lib/vendors/ (and the offline replay worker) load the vendor SDK', () => {
  const SDK_REQUIRE = /require\(\s*['"]@anthropic-ai\/sdk['"]\s*\)|import\(\s*['"]@anthropic-ai\/sdk['"]\s*\)/;
  const loaders = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', 'tests', 'coverage', 'experiments', 'scripts', '.claude', '.git',
          'scott-draft-kit', 'qa-reports', 'probe_source', 'source-materials', 'sample_uploads', 'sessions']
          .includes(entry.name)) walk(abs);
      } else if (entry.name.endsWith('.js') && SDK_REQUIRE.test(fs.readFileSync(abs, 'utf8'))) {
        loaders.push(path.relative(V1_ROOT, abs).split(path.sep).join('/'));
      }
    }
  })(V1_ROOT);
  assert.deepEqual(loaders.sort(), ['lib/replay-worker.js', 'lib/vendors/anthropic.js'],
    `the vendor SDK is loaded outside the adapter: ${JSON.stringify(loaders)}`);
});
