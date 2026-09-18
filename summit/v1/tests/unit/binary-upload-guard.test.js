// @covers L6 (seeded from risk_register.md — claim not yet confirmed by a human)
// The binary-content guard on the readable-text upload leg (risk register L6).
//
// THE BUG THIS CLOSES. `.txt` and the 34 other entries in
// READABLE_TEXT_EXTENSIONS are read with buffer.toString('utf-8') and have no
// parser to reject foreign bytes — so an .exe renamed .txt became non-empty
// "source material", passed unusableSourceReason (non-empty, not .pdf), and was
// carved at full Opus cost with the failure reported as though the professor's
// document were bad. Characterized first in upload-hardening-l6.test.js; Taylor
// ruled 2026-09-09 to ship the check at a 20% floor.
//
// THE SHAPE OF THE FIX, AND THE TRADE IT MAKES. A lossy utf-8 decode leaves
// U+FFFD replacement characters. A binary is 30-50%+ replacement characters; a
// legitimately mis-encoded text file (a Windows-1252 Spanish exam, say) is 2-5%.
// The floor sits at 20% — comfortably above real accented text and comfortably
// below binary — because a FALSE REFUSAL is the more expensive failure here: it
// blocks a real professor, and the thing being prevented costs a dollar and a
// confusing error, not corruption.
//
// Run: node --test tests/unit/binary-upload-guard.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { unusableSourceReason, READABLE_TEXT_EXTENSIONS } = require('../../server.js');

const FFFD = '�';

// Build a string of `total` characters of which `bad` are replacement chars,
// so a test can sit on either side of the floor by construction rather than by
// hoping a fixture happens to land there.
function withReplacementRatio(total, bad) {
  return FFFD.repeat(bad) + 'a'.repeat(total - bad);
}

// ---------------------------------------------------------------------------
// THE POSITIVE CASES — what must now be refused
// ---------------------------------------------------------------------------

test('a decoded binary is refused on the .txt leg', () => {
  // What an .exe actually looks like after toString('utf-8') — roughly half the
  // bytes are unmappable. Counter-example: delete the binary branch from
  // unusableSourceReason and this returns null.
  const decoded = Buffer.from(
    'MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00\xb8\x00\x00\x00'
    + '\x00\x00\x00\x00\x40\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00',
    'latin1',
  ).toString('utf-8');
  const reason = unusableSourceReason(decoded, 'malware.txt');
  assert.notEqual(reason, null);
  assert.match(reason, /does not look like text/i);
});

test('the refusal names the fix a real accented file would need', () => {
  // The message has to distinguish itself from "your file is empty", because
  // the most likely person to see it is a professor with an encoding problem,
  // not an attacker. Counter-example: reuse the plain "contained no readable
  // text" sentence for this branch and this goes red.
  const reason = unusableSourceReason(withReplacementRatio(100, 60), 'exam.txt');
  assert.match(reason, /UTF-8/);
});

test('the guard covers every readable-text extension, not just .txt', () => {
  // The hole was never .txt-specific — .py/.json/.sql read off the same leg.
  // Counter-example: key the check on `ext === '.txt'` and this goes red on the
  // first non-.txt entry.
  const binary = withReplacementRatio(200, 100);
  for (const ext of READABLE_TEXT_EXTENSIONS) {
    assert.notEqual(
      unusableSourceReason(binary, `payload${ext}`), null,
      `${ext} accepted a 50% replacement-character payload`,
    );
  }
});

// ---------------------------------------------------------------------------
// THE NEGATIVE CASES — what must still be accepted (the false-positive risk)
// ---------------------------------------------------------------------------

test('a mis-encoded accented exam is still accepted — under the floor', () => {
  // THE CASE THE FLOOR EXISTS FOR. A Windows-1252 Spanish exam decoded as utf-8
  // loses one character per accent, landing a few percent replacement. Refusing
  // this professor is worse than the dollar the guard saves.
  // Counter-example: lower the floor to 0.02 and this goes red.
  const spanish = withReplacementRatio(200, 8); // 4%
  assert.equal(unusableSourceReason(spanish, 'examen.txt'), null);
});

test('19% is accepted and 21% is refused — the floor is where it is claimed to be', () => {
  // The boundary pair. Counter-example: move BINARY_NON_TEXT_RATIO off 0.20
  // in either direction and one of these two goes red.
  assert.equal(unusableSourceReason(withReplacementRatio(100, 19), 'a.txt'), null);
  assert.notEqual(unusableSourceReason(withReplacementRatio(100, 21), 'b.txt'), null);
});

test('EXACTLY 20% is accepted — the comparison is > and not >=', () => {
  // Found by the intent-check pass, which mutated `>` to `>=` and watched the
  // whole suite stay green: the one comparison encoding Taylor's
  // err-toward-accepting ruling had nothing holding it. 19/21 cannot tell the
  // two apart; only the exact boundary can.
  //
  // Counter-example: change looksLikeBinary's comparison to >= and this is the
  // only test in the file that goes red.
  assert.equal(unusableSourceReason(withReplacementRatio(100, 20), 'c.txt'), null);
});

test('KNOWN FALSE REFUSAL: a UTF-16LE text file is refused, at ~50%', () => {
  // Pinned because it is a REAL document being turned away, not because it is
  // desired. A UTF-16LE file with ASCII content is ~half NUL bytes, and NUL is
  // in the numerator — so this trips the guard at roughly 50%. That is what
  // SSMS writes for .sql by default, what Notepad's "Unicode" option writes,
  // and what Excel's "Unicode Text" export writes.
  //
  // The refusal is not WRONG — the bytes genuinely are not readable as utf-8,
  // and the message tells the professor to re-save as UTF-8. But per Taylor's
  // ruling a false refusal is the expensive failure, so this is the test that
  // should be consulted if anyone reports "my file won't upload".
  //
  // THE FIX IF IT BITES, and why it is not here: sniff the BOM (FF FE / FE FF)
  // in extractTextRaw's readable-text leg and decode as 'utf16le'. That changes
  // what extraction ACCEPTS, not what this guard refuses, and wants its own
  // decision. Counter-example: add that BOM sniff and this test goes red — by
  // design, because the file would then upload successfully.
  const utf16 = Buffer.from('Chapter 4: Conservation of Momentum.', 'utf16le').toString('utf-8');
  const reason = unusableSourceReason(utf16, 'exam.txt');
  assert.notEqual(reason, null);
  assert.match(reason, /UTF-8/);
});

test('clean text is untouched', () => {
  assert.equal(unusableSourceReason('Chapter 4 — Conservation of Momentum.', 'ch4.txt'), null);
});

test('a very short file is exempt — the ratio is noise below the sample floor', () => {
  // A 3-character file containing one bad byte is 33% and would be refused on
  // ratio alone. Below MIN_BINARY_SAMPLE the ratio says nothing, and the
  // existing rule that a legitimately tiny .txt is valid still stands.
  // Counter-example: remove the sample-size gate and this goes red.
  assert.equal(unusableSourceReason(`a${FFFD}b`, 'tiny.txt'), null);
});

// ---------------------------------------------------------------------------
// THE OTHER LEGS — the guard must not reach past the hole it closes
// ---------------------------------------------------------------------------

test('the .pdf leg is unaffected — its own floor still owns it', () => {
  // Scoped to readable-text extensions on purpose: .pdf/.docx/.pptx have
  // parsers that already refuse foreign bytes, and their extracted text is
  // parser output rather than raw decode. Counter-example: apply the ratio
  // check to every extension and this goes red — a 300-char PDF extraction
  // carrying stray replacement chars would start failing for a new reason.
  const pdfText = withReplacementRatio(400, 200);
  const reason = unusableSourceReason(pdfText, 'scan.pdf');
  assert.equal(reason, null);
});

test('an empty file still gets the empty message, not the binary one', () => {
  // Ordering: the empty/scan check runs first and keeps its wording.
  // Counter-example: put the binary branch above it and this goes red.
  assert.match(unusableSourceReason('', 'empty.txt'), /contained no readable text/);
});
