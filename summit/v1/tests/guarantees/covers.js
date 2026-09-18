// Reads the concern IDs a test file claims to cover, out of the test file itself.
//
// The claim lives in the file and nowhere else. That is the whole point: the
// register's old ✅ column was a human's assertion in a second document, which is
// why its own honest-floor note had to admit the marks were established by
// filename grep. A `@covers` line travels with the file when it is renamed or
// split, and a concern nobody claims shows as uncovered because nothing claimed it
// — not because someone forgot to update a table.
//
// Format, anywhere in the first 40 lines of a test file:
//   // @covers L6, L5
// A test NAME may also carry a bracket tag to attribute one test more precisely
// than its file:  test('[C4] a verbatim quote never reaches a professor view', ...)

const fs = require('fs');
const path = require('path');

const HEADER_SCAN_LINES = 40;
const ID = /\b([A-Z]{1,2}\d{1,2})\b/g;

/** IDs declared by a `// @covers ...` line in the file header. */
function fileCovers(source) {
  const head = source.split(/\r?\n/, HEADER_SCAN_LINES).join('\n');
  const ids = new Set();
  for (const line of head.split('\n')) {
    const m = /@covers\s+(.+)$/.exec(line);
    if (m) for (const id of m[1].matchAll(ID)) ids.add(id[1]);
  }
  return [...ids];
}

/** IDs a single test name claims via a leading `[X1]`-style tag. */
function nameCovers(testName) {
  const ids = new Set();
  for (const m of testName.matchAll(/\[([A-Z]{1,2}\d{1,2})\]/g)) ids.add(m[1]);
  return [...ids];
}

function scan(dirs) {
  const byFile = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!/\.(test|spec)\.js$/.test(name)) continue;
      const full = path.join(dir, name);
      byFile.set(name, { file: name, dir, path: full, covers: fileCovers(fs.readFileSync(full, 'utf8')) });
    }
  }
  return byFile;
}

module.exports = { scan, fileCovers, nameCovers };
