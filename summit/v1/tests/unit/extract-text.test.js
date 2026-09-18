// @covers L5 (seeded from risk_register.md — claim not yet confirmed by a human)
// Regression test for extractText PDF parsing (bug fix 2026-06-16).
//
// Bug: pdf-parse was bumped to 2.x, whose module export is a { PDFParse }
// CLASS, not the callable function 1.x had. server.js still did
// `pdfParse(buffer)`, so EVERY PDF upload threw "pdfParse is not a function"
// and /api/probe/v2/configure returned could_not_read_file. Scott hit this
// trying to upload a syllabus PDF when configuring a course.
//
// Fix: use the v2 API — new PDFParse({ data: buffer }).getText() -> .text.
//
// Counter-example (what makes this test fail): revert extractText's .pdf branch
// to the 1.x form `const data = await pdfParse(buffer)` with the module imported
// as a callable. That throws "is not a function" and this test goes red.
//
// Origin: Taylor 2026-06-16.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// extractText does not call Anthropic, but requiring server.js initializes the
// app; mirror the other unit tests' env so the import is side-effect-clean.
process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { extractText } = require('../../server.js');

// Minimal valid single-page PDF with the literal text "Course syllabus text".
function makeTextPdf(text) {
  const content = `BT /F1 24 Tf 100 700 Td (${text}) Tj ET`;
  return Buffer.from(
    '%PDF-1.4\n' +
      '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
      '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
      '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
      `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
      '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n' +
      'xref\n0 6\n0000000000 65535 f \ntrailer<</Root 1 0 R/Size 6>>\nstartxref\n0\n%%EOF',
    'latin1',
  );
}

test('extractText parses a text-based PDF (pdf-parse 2.x API)', async () => {
  const buffer = makeTextPdf('Course syllabus text');
  const text = await extractText(buffer, 'syllabus.pdf');
  assert.equal(typeof text, 'string');
  assert.match(text, /Course syllabus text/);
});

test('extractText reads plain text files unchanged', async () => {
  const text = await extractText(Buffer.from('hello notes', 'utf-8'), 'notes.txt');
  assert.equal(text, 'hello notes');
});

test('extractText rejects unsupported file types', async () => {
  await assert.rejects(
    () => extractText(Buffer.from('x'), 'thing.xyz'),
    /Unsupported file type/,
  );
});
