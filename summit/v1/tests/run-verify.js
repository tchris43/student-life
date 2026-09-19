#!/usr/bin/env node
// Runs ONLY tests/verify/ — the one-file-per-reported-bug suite.
//
// The point is a seconds-long loop after each fix instead of the full deploy gate.
// It is NOT a substitute for the gate: these same files also run in the CLIENT UNIT
// TIER via tests/run-unit.js, so a verify test that goes red still blocks a push.
//
// Protocol these files follow: tests/verify/README.md.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { suiteDir } = require('./test-dirs');

const dir = suiteDir('verify');
const files = fs.existsSync(dir)
  ? fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => path.join('tests', 'verify', f))
  : [];

if (files.length === 0) {
  console.log('No verify tests found in tests/verify/ — nothing to run.');
  process.exit(0);
}

// AUDIT: SUMMIT_TEST_HARNESS marks the child as a test process so token-usage.js
// refuses to write to production Supabase. Copied from tests/run-unit.js on purpose
// — any new runner needs it, and a missing one fails silently by writing real rows.
const result = spawnSync(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
  env: { ...process.env, SUMMIT_TEST_HARNESS: '1' },
});

process.exit(result.status === null ? 1 : result.status);
