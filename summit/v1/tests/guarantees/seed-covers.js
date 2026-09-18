#!/usr/bin/env node
// ONE-TIME bootstrap. Writes a `// @covers <ids>` header into every test file the
// risk register already names, so the first page render is not empty.
//
// AUDIT: the seeded claims inherit the register's UNVERIFIED coverage column —
// its own honest-floor note says those ✅ marks were established by filename plus
// grep, never by reading the assertion. Seeding therefore reproduces the old claim
// with real pass/fail attached; it does not validate the claim. Every seeded line
// is marked `(seeded)` so a human-confirmed tag is distinguishable from an
// inherited one. Re-running is safe: a file that already has @covers is skipped.

const fs = require('fs');
const path = require('path');
const { load } = require('./parse-register.js');
const { scan } = require('./covers.js');

const DIRS = [path.join(__dirname, '..', 'unit'), path.join(__dirname, '..', 'browser')];
const apply = !process.argv.includes('--dry-run');

const concerns = load();
const files = scan(DIRS);

const wanted = new Map();
const missingFiles = new Map();
for (const c of concerns) {
  for (const f of c.claimedFiles) {
    if (files.has(f)) {
      if (!wanted.has(f)) wanted.set(f, new Set());
      wanted.get(f).add(c.id);
    } else {
      if (!missingFiles.has(f)) missingFiles.set(f, []);
      missingFiles.get(f).push(c.id);
    }
  }
}

let written = 0, skipped = 0;
for (const [name, ids] of [...wanted].sort()) {
  const entry = files.get(name);
  if (entry.covers.length) { skipped += 1; continue; }
  const sorted = [...ids].sort();
  const header = `// @covers ${sorted.join(', ')} (seeded from risk_register.md — claim not yet confirmed by a human)\n`;
  if (apply) fs.writeFileSync(entry.path, header + fs.readFileSync(entry.path, 'utf8'));
  written += 1;
}

console.log(`${apply ? 'wrote' : 'would write'} ${written} header(s); ${skipped} already tagged`);
if (missingFiles.size) {
  console.log(`\nRegister names ${missingFiles.size} test file(s) that DO NOT EXIST — a ✅ resting on nothing:`);
  for (const [f, ids] of [...missingFiles].sort()) console.log(`  ${f}  (claimed by ${ids.join(', ')})`);
}
