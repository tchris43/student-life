// Guard against silently-empty source extraction (bug fix 2026-07-31).
//
// Bug: a PDF of photographed/scanned textbook pages has no text layer, so
// pdf-parse returns "" (or a few chars of page numbers / running heads).
// Both upload paths returned HTTP 200 anyway — chat rendered
// "📎 file.pdf added to this session", projects stored parsed_text = ''.
// The user believed their 52-page chapter had loaded and only found out
// when the session was vague about everything. Silent + expensive.
//
// Fix: unusableSourceReason() classifies an extraction as unusable, and the
// three extractText call sites reject with its message.
//
// Counter-example (what makes these tests fail): make
// unusableSourceReason return null unconditionally, or drop the PDF-only
// MIN_PDF_TEXT_LENGTH branch and check only !trim() — the
// "page numbers only" case then reports usable and goes red.
//
// Origin: Taylor 2026-07-31.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { unusableSourceReason } = require('../../server.js');

// --- Unusable: nothing came out at all -------------------------------------

test('empty extraction is unusable', () => {
  assert.ok(unusableSourceReason('', 'chapter3.pdf'));
});

test('whitespace-only extraction is unusable', () => {
  assert.ok(unusableSourceReason('   \n\n \t ', 'chapter3.pdf'));
});

test('null/undefined extraction is unusable', () => {
  assert.ok(unusableSourceReason(null, 'chapter3.pdf'));
  assert.ok(unusableSourceReason(undefined, 'chapter3.pdf'));
});

test('empty extraction is unusable for non-PDF types too', () => {
  assert.ok(unusableSourceReason('', 'deck.pptx'));
  assert.ok(unusableSourceReason('  ', 'paper.docx'));
  assert.ok(unusableSourceReason('', 'notes.txt'));
});

// --- Unusable: the real scanned-PDF shape ----------------------------------
// A scan often yields a handful of chars — page numbers, a running head —
// which passes a bare !trim() check. This is the case Taylor ruled on.

test('a PDF yielding only page numbers / running heads is unusable', () => {
  const scanResidue = '12\n13\n14\nCHAPTER 3\n15\n16\n';
  assert.ok(scanResidue.trim().length > 0, 'fixture must survive a bare trim() check');
  assert.ok(scanResidue.trim().length < 200, 'fixture must sit under the PDF floor');
  assert.ok(unusableSourceReason(scanResidue, 'chapter3.pdf'));
});

test('the reason names the scanned-PDF cause and points at OCR', () => {
  const reason = unusableSourceReason('', 'chapter3.pdf');
  assert.match(reason, /scan|photograph/i);
  assert.match(reason, /OCR/i);
  assert.match(reason, /chapter3\.pdf/);
});

test('an image-only pptx/docx names the embedded-image cause, not a dead end', () => {
  // Same underlying failure as a scanned PDF (text baked into images), so the
  // message must give a next step rather than just "no readable text".
  for (const f of ['deck.pptx', 'scan.docx']) {
    const reason = unusableSourceReason('', f);
    assert.match(reason, /image/i, `${f} should name the embedded-image cause`);
    assert.match(reason, /OCR|export/i, `${f} should give a next step`);
  }
});

test('a plain empty .txt gets the plain sentence, not OCR advice', () => {
  // OCR advice is nonsense for a genuinely empty text file.
  const reason = unusableSourceReason('', 'notes.txt');
  assert.doesNotMatch(reason, /OCR/i);
  assert.match(reason, /no readable text/i);
});

// --- Usable: the guard must not over-trigger --------------------------------

test('a PDF with a real text layer is usable', () => {
  const realText = 'Lorem ipsum dolor sit amet. '.repeat(20); // ~560 chars
  assert.equal(unusableSourceReason(realText, 'chapter3.pdf'), null);
});

test('a short .txt note is usable — the char floor is PDF-only', () => {
  // The exact case the floor must NOT catch: legitimately tiny non-PDF input.
  assert.equal(unusableSourceReason('remember: exam is friday', 'note.txt'), null);
  assert.equal(unusableSourceReason('one slide', 'deck.pptx'), null);
  assert.equal(unusableSourceReason('short memo', 'memo.docx'), null);
});

test('a PDF exactly at the floor is usable (boundary: floor is exclusive)', () => {
  const atFloor = 'a'.repeat(200);
  assert.equal(unusableSourceReason(atFloor, 'chapter3.pdf'), null);
  assert.ok(unusableSourceReason('a'.repeat(199), 'chapter3.pdf'));
});

test('the PDF floor measures trimmed length, not raw length', () => {
  // 50 real chars padded to >200 with whitespace must still be caught.
  const padded = 'x'.repeat(50) + ' '.repeat(300);
  assert.ok(padded.length > 200, 'fixture must be long before trimming');
  assert.ok(unusableSourceReason(padded, 'chapter3.pdf'));
});

test('extension matching is case-insensitive', () => {
  assert.ok(unusableSourceReason('12\n13\n', 'CHAPTER3.PDF'));
});

test('a missing filename does not crash the guard', () => {
  assert.ok(unusableSourceReason('', undefined));
  assert.equal(unusableSourceReason('plenty of real text here', undefined), null);
});
