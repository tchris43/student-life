// The guarantees dashboard's cache fingerprint must notice a change ANYWHERE under
// lib/ — including subfolders.
//
// WHY. tests/guarantees/run-suite.js skips re-running the suite when its fingerprint
// is unchanged. It used to read only the TOP level of lib/. lib/probe/ (refactor
// step 2, 2026-10-06) is the first subfolder, so an edit to the probe engine, a mode
// or the wiring left the fingerprint unchanged and /ops kept serving the old
// results as if they were fresh.
//
// Runs against a temp copy of the folder shape, so the real cache and the real files
// are never touched.
//
// COUNTER-EXAMPLE: make fingerprint() read only the top level of each watched folder
// again (fs.readdirSync with no recursion) and both tests below go red.
//
// Run: node --test tests/unit/guarantees-fingerprint.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { fingerprint } = require('../guarantees/run-suite.js');

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guarantees-fp-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'lib', 'probe', 'modes', 'gapfinder'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'unit'), { recursive: true });
  fs.writeFileSync(path.join(root, 'lib', 'top.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(root, 'lib', 'probe', 'engine.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(root, 'lib', 'probe', 'modes', 'gapfinder', 'turn.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(root, 'tests', 'unit', 'a.test.js'), '// a\n');
  return root;
}

test('a change under lib/probe/ changes the fingerprint', (t) => {
  const root = tempRoot(t);
  const before = fingerprint(root);
  fs.writeFileSync(path.join(root, 'lib', 'probe', 'engine.js'), 'module.exports = 2; // edited\n');
  assert.notEqual(fingerprint(root), before, 'an edit to lib/probe/engine.js must bust the cache');
});

test('a change two folders deep (lib/probe/modes/gapfinder/) changes the fingerprint', (t) => {
  const root = tempRoot(t);
  const before = fingerprint(root);
  fs.writeFileSync(path.join(root, 'lib', 'probe', 'modes', 'gapfinder', 'turn.js'), 'module.exports = 22; // edited\n');
  assert.notEqual(fingerprint(root), before);
});

test('an unchanged tree keeps the same fingerprint (the cache still works)', (t) => {
  const root = tempRoot(t);
  assert.equal(fingerprint(root), fingerprint(root));
});
