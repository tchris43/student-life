// @covers L5 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for lib/ocr.js — page selection + scanned-source OCR.
//
// WHY (2026-08-20): Reynolds assigns chapters that are photographs of pages, and
// often only wants a probe on a few of them. Until now Summit detected that case
// and politely refused it (unusableSourceReason, server.js), so he converted the
// pages to text by hand before every upload. This module is what removes that step.
//
// FOUR INVARIANTS PINNED HERE:
//
//   1. PAGE NUMBERS ARE HOW A HUMAN READS A BOOK. 1-indexed, inclusive on both
//      ends. "61-78" is 18 pages, not 17, and never touches page 0.
//      Counter-example: switch parsePageRange to 0-indexed or exclusive-end and
//      the "61-78 is 18 pages" test fails.
//
//   2. AN OUT-OF-RANGE REQUEST IS REFUSED, NEVER CLAMPED. Asking for pages 61-78
//      of a 40-page file is a red error (spec F1), not a silent delivery of pages
//      61-40 or of the whole document.
//      Counter-example: clamp `end` to pageCount and the over-range test fails.
//
//   3. "ENTIRE DOCUMENT" IS NOT UNBOUNDED. A 400-page scanned book is refused
//      above the ceiling with the same shape as F1 — never truncated to the first
//      N pages, which would look like success while dropping most of the book.
//      Counter-example: replace the throw with `pages.slice(0, PAGE_CEILING)` and
//      the ceiling test fails.
//
//   4. MIXED DOCUMENTS COME BACK IN PAGE ORDER. OCR'd pages and natively-extracted
//      pages interleave by page number, never grouped by kind (spec F3).
//      Counter-example: concatenate the OCR'd set after the text set and the
//      interleave test fails.
//
// Spec: notes/specs/scanned_source_ocr_spec.md
// Run: node --test tests/unit/ocr.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parsePageRange,
  mergePageTexts,
  needsOcr,
  stripPageMarkers,
  PAGE_CEILING,
  OCR_MAX_ATTEMPTS,
} = require('../../lib/ocr');

// ---------------------------------------------------------------- page ranges

test('parsePageRange: a hyphenated range is inclusive on both ends', () => {
  const pages = parsePageRange('61-78', 100);
  assert.equal(pages.length, 18, '61 through 78 inclusive is 18 pages');
  assert.equal(pages[0], 61);
  assert.equal(pages[pages.length - 1], 78);
});

test('parsePageRange: a bare number is a single page', () => {
  assert.deepEqual(parsePageRange('7', 100), [7]);
});

test('parsePageRange: comma-joined parts combine, sorted and de-duplicated', () => {
  assert.deepEqual(parsePageRange('9, 3-5, 4', 100), [3, 4, 5, 9]);
});

test('parsePageRange: whitespace around and inside parts is tolerated', () => {
  assert.deepEqual(parsePageRange('  3 - 5 ', 100), [3, 4, 5]);
});

test('parsePageRange: page 0 is refused — humans number pages from 1', () => {
  assert.throws(() => parsePageRange('0-3', 100), /page_range_out_of_bounds/);
});

test('parsePageRange: a range past the end of the document is REFUSED, not clamped', () => {
  // Spec F1: pages 61-78 requested on a 40-page file.
  assert.throws(() => parsePageRange('61-78', 40), /page_range_out_of_bounds/);
});

test('parsePageRange: a backwards range is refused rather than silently reversed', () => {
  assert.throws(() => parsePageRange('78-61', 100), /page_range_invalid/);
});

test('parsePageRange: unparseable input is refused', () => {
  assert.throws(() => parsePageRange('chapter four', 100), /page_range_invalid/);
  assert.throws(() => parsePageRange('', 100), /page_range_required/);
  assert.throws(() => parsePageRange(null, 100), /page_range_required/);
});

test('parsePageRange: "all" selects the whole document when it fits under the ceiling', () => {
  const pages = parsePageRange('all', 12);
  assert.equal(pages.length, 12);
  assert.equal(pages[0], 1);
  assert.equal(pages[11], 12);
});

test('parsePageRange: "all" on a document above the ceiling is REFUSED, not truncated', () => {
  // Spec F4: the professor may choose the entire document, but that does not
  // license an unbounded OCR job over a 400-page scanned book.
  assert.throws(() => parsePageRange('all', PAGE_CEILING + 1), /page_range_too_many/);
});

test('parsePageRange: an explicit range above the ceiling is refused too', () => {
  assert.throws(
    () => parsePageRange(`1-${PAGE_CEILING + 1}`, PAGE_CEILING + 50),
    /page_range_too_many/,
  );
});

test('parsePageRange: exactly at the ceiling is allowed', () => {
  const pages = parsePageRange(`1-${PAGE_CEILING}`, PAGE_CEILING + 50);
  assert.equal(pages.length, PAGE_CEILING);
});

// ------------------------------------------------------------ mixed documents

test('mergePageTexts: pages come back in document order, not grouped by kind', () => {
  // Spec F3: some selected pages carry real text, some are images. The result is
  // ONE continuous text in page order.
  const merged = mergePageTexts([
    { page: 3, text: 'third', ocr: true },
    { page: 1, text: 'first', ocr: false },
    { page: 4, text: 'fourth', ocr: false },
    { page: 2, text: 'second', ocr: true },
  ]);
  const order = ['first', 'second', 'third', 'fourth'];
  let cursor = -1;
  for (const chunk of order) {
    const at = merged.indexOf(chunk);
    assert.ok(at > cursor, `${chunk} should follow the page before it`);
    cursor = at;
  }
});

test('mergePageTexts: a page that yielded nothing does not leave a blank hole', () => {
  const merged = mergePageTexts([
    { page: 1, text: 'first', ocr: false },
    { page: 2, text: '   ', ocr: true },
    { page: 3, text: 'third', ocr: false },
  ]);
  assert.ok(merged.includes('first'));
  assert.ok(merged.includes('third'));
  assert.ok(!/\n\s*\n\s*\n\s*\n/.test(merged), 'no run of empty lines where page 2 was');
});

test('mergePageTexts: empty input is an empty string, not a crash', () => {
  assert.equal(mergePageTexts([]).trim(), '');
});

// ------------------------------------------------------- the scanned decision

test('needsOcr: a page with real prose is left alone', () => {
  assert.equal(needsOcr('Chapter 4. '.repeat(40)), false);
});

test('needsOcr: an empty or near-empty page is sent to OCR', () => {
  assert.equal(needsOcr(''), true);
  assert.equal(needsOcr('   \n  '), true);
  assert.equal(needsOcr('61'), true, 'a page number alone is a scanned page');
});

// ------------------------------------------------------------- retry ceiling

test('OCR_MAX_ATTEMPTS is a real bound a stuck professor cannot spend past', () => {
  assert.ok(Number.isInteger(OCR_MAX_ATTEMPTS));
  assert.ok(OCR_MAX_ATTEMPTS >= 2, 'at least one retry after the first read');
  assert.ok(OCR_MAX_ATTEMPTS <= 10, 'but bounded');
});

// ------------------------------------------------- extractor noise (2026-08-20)
//
// Found by running the real thing on tests/fixtures/sample-scanned-chapter.pdf:
// a natively-extracted page came back carrying "-- 1 of 1 --", pdf-parse's page
// marker. Reading page by page turns every one of those into "1 of 1", so it
// carries no information — and it would sit in the professor's review text and
// then go to the carve as if it were part of his chapter.

test('stripPageMarkers: a standalone pdf-parse page marker is removed', () => {
  const cleaned = stripPageMarkers('Reading guide\n\n-- 1 of 1 --\n\nnext line');
  assert.ok(!cleaned.includes('1 of 1'), 'the marker line should be gone');
  assert.ok(cleaned.includes('Reading guide'));
  assert.ok(cleaned.includes('next line'));
});

test('stripPageMarkers: multi-page markers are removed too', () => {
  const cleaned = stripPageMarkers('a\n-- 3 of 6 --\nb\n-- 4 of 6 --\nc');
  assert.ok(!/of 6/.test(cleaned));
});

test('stripPageMarkers: the same shape INSIDE a line of prose is left alone', () => {
  // Counter-example: drop the ^...$ anchors (or the m flag) from the pattern and
  // this fails — the stripper would start eating the professor's actual text.
  const prose = 'the answer is -- 1 of 1 -- inline, keep it';
  assert.equal(stripPageMarkers(prose), prose);
});

test('stripPageMarkers: null/undefined is an empty string, not a crash', () => {
  assert.equal(stripPageMarkers(null), '');
  assert.equal(stripPageMarkers(undefined), '');
});
