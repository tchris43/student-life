#!/usr/bin/env node
// Cross-platform unit-test discovery + runner. Replaces `node --test tests/unit/`
// because Node 24's --test does not reliably walk directories on Windows
// (errors with "Cannot find module ...\tests\unit"). Enumerating files
// explicitly and passing them as args works on every Node 22+ on every OS.
//
// Used by: tests/run-gate.js (deploy gate) and `npm run test:unit`.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Discovery lives in tests/test-dirs.js so the runner, the guarantees suite-runner,
// its source locator and its cache fingerprint cannot drift apart about which
// directories are part of the suite. It covers tests/unit/ AND tests/verify/.
const { SUITE_DIRS, suiteFiles } = require('./test-dirs');

// Explicit file args run just those files (scripts/test-affected.js uses this so the
// selected subset gets the same env and flags as the gate). No args = the whole suite,
// which is what the gate and `npm run test:unit` always pass.
const files = process.argv.length > 2 ? process.argv.slice(2) : suiteFiles();

if (files.length === 0) {
  console.log(`No test files found in ${SUITE_DIRS.map((d) => `tests/${d}/`).join(' or ')}`);
  process.exit(0);
}

// AUDIT (#350): SUMMIT_TEST_HARNESS marks the child as a test process so
// token-usage.js refuses to write to production Supabase and flags any row it
// does build as is_test. `node --test` also sets NODE_TEST_CONTEXT, which
// token-usage.js accepts as the same signal — this is the explicit belt to that
// implicit brace, and the one to copy into any future runner.
const result = spawnSync(
  process.execPath,
  ['--test', ...files],
  { stdio: 'inherit', env: { ...process.env, SUMMIT_TEST_HARNESS: '1' } }
);

process.exit(result.status === null ? 1 : result.status);
