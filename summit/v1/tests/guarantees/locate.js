// Finds where a test is written, and lifts its source.
//
// The point is that a row on the dashboard must be checkable without taking its
// word for it: a name and a green tick prove nothing if you cannot see the
// assertion. So every test carries file:line and its own body, extracted at build
// time. Doing it at build time rather than through a read-a-file endpoint keeps the
// production server from ever serving source off disk.

const fs = require('fs');
const path = require('path');

const { SUITE_DIRS, suiteDir } = require('../test-dirs.js');

// Tests are attributed by basename, so the file could live in any suite dir. First
// hit wins; test-dirs.js refuses to build a suite with a duplicate basename, so
// there is never a second one to lose to.
function resolve(file) {
  for (const dir of SUITE_DIRS) {
    const q = path.join(suiteDir(dir), file);
    if (fs.existsSync(q)) return q;
  }
  return null;
}
const MAX_LINES = 60;

const sourceCache = new Map();
function lines(file) {
  if (!sourceCache.has(file)) {
    const p = resolve(file);
    sourceCache.set(file, p ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : null);
  }
  return sourceCache.get(file);
}

/** A test declaration opening at the start of a line, at any indent. */
const DECL = /^\s*(?:await\s+)?(?:test|it)\s*\(/;

/**
 * Tests are declared as test('name', ...) / test("name") / test(`name`), and the
 * name may contain quotes, escapes and unicode. Rather than parse JS, find the
 * declaration line whose literal contains the reported name.
 *
 * AUDIT: matching is by inclusion, not equality, because the junit reporter gives
 * the RESOLVED name while the source may build it from a template. Two tests whose
 * names are prefixes of one another would collide; `used` guards against handing
 * the same line to two different tests, so the second falls through to its own
 * later declaration rather than both pointing at the first.
 */
function findLine(file, testName, used) {
  const src = lines(file);
  if (!src) return null;
  const needle = testName.trim();
  for (let i = 0; i < src.length; i += 1) {
    if (!DECL.test(src[i])) continue;
    if (used.has(i)) continue;
    // Compare against the raw line plus the next one — a long name often wraps.
    const window = src[i] + (src[i + 1] || '');
    if (window.includes(needle) || window.includes(needle.slice(0, 60))) {
      used.add(i);
      return i + 1;
    }
  }
  return null;
}

/**
 * The test's own body: from its declaration to its own closing line.
 *
 * AUDIT: ending at "the next test declaration" is wrong and looks right. Files here
 * carry long explanatory comment blocks between tests, so that rule renders the next
 * test's preamble as though it were part of this test's proof. The close is found by
 * matching the DECLARATION's indent followed by `})` — the same column it opened in.
 * Falls back to the next declaration (then the cap) when no such line exists, so a
 * differently-formatted file degrades to the old behaviour instead of returning
 * nothing.
 */
function extract(file, line) {
  const src = lines(file);
  if (!src || !line) return null;
  const start = line - 1;
  const indent = src[start].match(/^\s*/)[0].length;
  // Tolerate up to one extra indent step: a declaration whose arguments wrap onto
  // their own lines closes at `  });`, two columns in from where it opened, and an
  // exact-column match would sail straight past it into the next comment block.
  const closes = (l) => l.trim().startsWith('})') && l.match(/^\s*/)[0].length <= indent + 2;

  let end = src.length;
  for (let i = start + 1; i < src.length; i += 1) {
    if (closes(src[i])) { end = i + 1; break; }
    if (DECL.test(src[i])) { end = i; break; }
    if (i - start >= MAX_LINES) { end = i; break; }
  }
  const body = src.slice(start, end);
  while (body.length && body[body.length - 1].trim() === '') body.pop();

  // Strip the common indent so a deeply nested test does not render as a thin
  // column of code pinned to the right of the panel.
  const indents = body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length);
  const dedent = indents.length ? Math.min(...indents) : 0;
  return {
    truncated: end < src.length && end - start >= MAX_LINES,
    text: body.map((l) => l.slice(dedent)).join('\n'),
  };
}

/** Annotates tests in place with { line, source }. `used` is per file. */
function annotate(tests) {
  const usedByFile = new Map();
  return tests.map((t) => {
    if (!usedByFile.has(t.file)) usedByFile.set(t.file, new Set());
    const line = findLine(t.file, t.name, usedByFile.get(t.file));
    const snippet = line ? extract(t.file, line) : null;
    return {
      ...t,
      line,
      source: snippet ? snippet.text : null,
      sourceTruncated: snippet ? snippet.truncated : false,
    };
  });
}

module.exports = { annotate, findLine, extract };
