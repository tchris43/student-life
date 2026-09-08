// PILOT blocker #1 — "Exam upload rejects code-based exam content."
//
// Bug: extractTextRaw knew exactly five extensions (.txt/.md/.csv/.pdf/.docx/.pptx).
// Professor Reynolds' intro-CS exams include code-based questions, so a `.py` /
// `.java` / `.sql` file fell through to the final leg and was refused — with a
// bare `could_not_read_file` that named nothing and left NO trace anywhere, which
// is why the failure read as a mystery rather than as a rejection.
//
// Fix: source-code files are plain UTF-8 text and are read by the same branch
// `.txt` already used. Genuinely unreadable types (.zip, legacy .doc) still
// refuse — but now name the extension and say what to do instead.
//
// SECURITY NOTE (Taylor asked, 2026-08-31): nothing executes an uploaded file.
// The buffer becomes a STRING and goes to a `<textarea>.value` and to the model.
// It is never eval'd, never imported, and never rendered through innerHTML — see
// the AUDIT block above READABLE_TEXT_EXTENSIONS in server.js. So there is
// nothing to "escape" at intake, and escaping here would in fact corrupt a C++
// answer by rewriting its `<` characters.
//
// Counter-example (what makes these tests fail): drop CODE_EXTENSIONS back out of
// READABLE_TEXT_EXTENSIONS in server.js and every `.py`/`.java`/`.sql` case below
// goes red with "Unsupported file type". Strip `.detail`/`.code` off the thrown
// error and the actionable-refusal tests go red.
//
// Origin: Taylor 2026-08-31 (PILOT_SCOPE blocker #1).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// extractText does not call Anthropic, but requiring server.js initializes the
// app; mirror the other unit tests' env so the import is side-effect-clean.
process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const {
  extractText,
  unsupportedFileTypeMessage,
  READABLE_TEXT_EXTENSIONS,
} = require('../../server.js');

// =============================================================================
// Code files parse — this is the blocker itself
// =============================================================================

// One real intro-CS exam question per language family Reynolds' three classes
// touch (intro CS / interview prep / DB modeling).
const CODE_SAMPLES = {
  'exam1.py': 'def fib(n):\n    if n < 2: return n\n    return fib(n-1) + fib(n-2)\n',
  'Q3.java': 'public class Q3 { public static int sum(int[] a) { return 0; } }\n',
  'q2.cpp': '#include <vector>\nint main() { std::vector<int> v; return v.size(); }\n',
  'linked.c': 'struct Node { int val; struct Node *next; };\n',
  'schema.sql': 'SELECT s.name FROM students s JOIN grades g ON g.sid = s.id;\n',
  'prep.js': 'const memo = new Map();\nfunction climb(n) { return n; }\n',
  'notes.json': '{"question": 4, "answer": "O(n log n)"}\n',
};

for (const [filename, source] of Object.entries(CODE_SAMPLES)) {
  test(`extractText reads ${filename} as source text`, async () => {
    const text = await extractText(Buffer.from(source, 'utf-8'), filename);
    assert.equal(typeof text, 'string');
    // Byte-for-byte. Code must arrive UNMODIFIED — no escaping, no normalizing.
    // A probe question built from mangled code is worse than a refused upload.
    assert.equal(text, source);
  });
}

test('code content is passed through verbatim — angle brackets are NOT escaped', () => {
  // THE REGRESSION THIS EXISTS FOR. The instinct on "we accept code now" is to
  // sanitize it at intake. That corrupts the exam: `a < b` and `#include <vector>`
  // and `List<String>` all become nonsense. Escaping belongs at the render
  // boundary (and the render boundary is a textarea, so there is none to do).
  // Counter-example: add `.replace(/</g,'&lt;')` to the text branch → red.
  const src = 'if (a < b && c > d) { List<String> xs; }';
  return extractText(Buffer.from(src, 'utf-8'), 'cmp.java').then((text) => {
    assert.equal(text, src);
    assert.ok(!text.includes('&lt;'), 'intake must not HTML-escape source code');
  });
});

test('uppercase and mixed-case extensions are accepted', async () => {
  // Windows and macOS both hand back `.PY` from some export paths.
  const text = await extractText(Buffer.from('print(1)', 'utf-8'), 'EXAM.PY');
  assert.equal(text, 'print(1)');
});

test('the readable-text list still contains the original plain-text types', () => {
  // Widening the list must not have dropped what already worked.
  for (const ext of ['.txt', '.md', '.csv']) {
    assert.ok(READABLE_TEXT_EXTENSIONS.includes(ext), `${ext} must stay readable`);
  }
});

// CONTRACT TEST for the cross-module invariant the blast-radius pass surfaced.
// lib/fluency-upload.js keeps its OWN narrower list (a flashcard deck is
// line-structured, so it takes .txt/.md/.csv only) and documents itself as a
// SUBSET of what extractText reads as raw utf-8. Widening the superset is safe;
// NARROWING it later — dropping .csv, say — would silently turn a valid deck into
// "Summit couldn't read that file" with nothing pointing at the cause.
// Counter-example: remove '.csv' from TEXT_EXTENSIONS in server.js → this goes red.
test('every extension fluency decks accept is one extractText can read', () => {
  const { ACCEPTED_EXTENSIONS } = require('../../lib/fluency-upload.js');
  for (const ext of ACCEPTED_EXTENSIONS) {
    assert.ok(
      READABLE_TEXT_EXTENSIONS.includes(ext),
      `${ext} is accepted for decks but extractText can no longer read it`,
    );
  }
});

// =============================================================================
// The refusal is still a refusal — and is now actionable + diagnosable
// =============================================================================

test('a genuinely unreadable type is still refused', async () => {
  // Not every unknown extension becomes readable. A zip is a container and a
  // legacy .doc is binary OLE that mammoth cannot open; decoding either as UTF-8
  // would feed the model a screenful of garbage that LOOKS like source material.
  for (const name of ['project.zip', 'exam.doc', 'scan.pages', 'thing.xyz']) {
    await assert.rejects(
      () => extractText(Buffer.from('PKbinary'), name),
      /Unsupported file type/,
      `${name} must still be refused`,
    );
  }
});

test('the refusal carries a machine-readable code and a professor-facing detail', async () => {
  // This is the half that makes the NEXT failure diagnosable. The old throw was
  // an anonymous Error, so every call site could only answer `could_not_read_file`
  // with no way to distinguish "wrong file type" from "the parser library broke".
  const err = await extractText(Buffer.from('x'), 'exam.zip').then(
    () => null,
    (e) => e,
  );
  assert.ok(err, 'must reject');
  assert.equal(err.code, 'unsupported_file_type');
  assert.equal(typeof err.detail, 'string');
  assert.ok(err.detail.includes('.zip'), 'detail must name the rejected extension');
});

test('the detail sentence names the extension and lists what to send instead', () => {
  const msg = unsupportedFileTypeMessage('midterm.rtf');
  assert.ok(msg.includes('.rtf'), 'names the offending extension');
  assert.ok(/\.pdf/i.test(msg), 'lists at least PDF as an accepted type');
  assert.ok(/\.py/i.test(msg), 'tells a CS professor code files are accepted');
});

test('the detail sentence leaks no server internals', () => {
  // Taylor's ruling 2026-08-31: a detail is fine "if it doesn't give a hacking
  // clue." The extension list is already public in the page's `accept=` attribute,
  // so it reveals nothing new. What must NEVER cross is anything about the server:
  // absolute paths, module names, stack frames. Those stay in console.error.
  const msg = unsupportedFileTypeMessage('/var/data/tmp/upload_88.bin');
  assert.ok(!/[\\/](var|home|Users|opt|srv)[\\/]/.test(msg), 'no filesystem paths');
  assert.ok(!/node_modules|at Object\.|server\.js|officeparser|mammoth|pdf-parse/.test(msg),
    'no module names or stack frames');
});

test('a file with no extension at all is refused without crashing', () => {
  // First-use / edge case: some browsers submit a pasted file as "blob".
  const msg = unsupportedFileTypeMessage('blob');
  assert.equal(typeof msg, 'string');
  assert.ok(msg.length > 0);
  return assert.rejects(() => extractText(Buffer.from('x'), 'blob'), /Unsupported file type/);
});
