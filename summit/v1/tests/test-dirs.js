// The directories that make up the unit-tier suite, in one place.
//
// There are three of them. `tests/unit/` is the permanent suite. `tests/verify/` holds
// one small file per REPORTED BUG, named for the symptom, kept together so they are
// easy to find while triaging and easy to delete once a fix is trusted long-term.
// See tests/verify/README.md for the protocol they follow. `tests/contracts/` is the
// readable suite of BORDER contracts: one file per border (and, while a refactor runs,
// the characterization tests pinning each consumer of it), each opening with a
// plain-language header saying what it protects. Helpers live in
// tests/contracts/helpers/ and are not test files.
//
// This module exists because four separate places had to agree on that list — the
// runner, the guarantees suite-runner, its source locator, and its cache
// fingerprint. A directory that one of them missed would pass silently forever,
// which is the exact blind spot tests/verify/ was created to close.

const fs = require('fs');
const path = require('path');

const TESTS_ROOT = __dirname;

/** Suite directories, as names relative to tests/. Order is discovery order. */
const SUITE_DIRS = ['unit', 'verify', 'contracts', 'trusted'];

/** Absolute path of a suite dir. */
function suiteDir(name) {
  return path.join(TESTS_ROOT, name);
}

/**
 * Every unit-tier test file, as a path relative to the v1 root (what `node --test`
 * is handed).
 *
 * AUDIT: every consumer of this list keys results by BASENAME — the junit reporter's
 * `file=` attribute, the guarantees dashboard's per-file rows, and locate.js's source
 * lift all do. Two files with the same basename in different suite dirs would silently
 * merge into one dashboard row, so a collision throws here rather than reading as a
 * file that grew extra tests.
 */
function suiteFiles() {
  const out = [];
  const seen = new Map();
  for (const dir of SUITE_DIRS) {
    const abs = suiteDir(dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) {
      if (!f.endsWith('.test.js')) continue;
      if (seen.has(f)) {
        throw new Error(
          `Duplicate test filename "${f}" in tests/${seen.get(f)}/ and tests/${dir}/. ` +
          'Results are attributed by basename, so the two would merge into one row. Rename one.');
      }
      seen.set(f, dir);
      out.push(path.join('tests', dir, f));
    }
  }
  return out;
}

module.exports = { SUITE_DIRS, TESTS_ROOT, suiteDir, suiteFiles };
