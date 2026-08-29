// Contract test for extractText's return TYPE (bug fix 2026-08-28).
//
// Bug: officeparser v6 changed parseOffice() to resolve an OBJECT
// ({ type, metadata, content, attachments, toText }) instead of the string
// earlier majors returned. server.js's .pptx branch still returned it straight
// through, so extractText handed an object to its callers.
//
// Nothing threw, because two defensive layers absorbed it:
//   - truncateSourceAtBoundary(object, n) returns '' rather than throwing.
//   - unusableSourceReason does `typeof text === 'string' ? text.trim() : ''`,
//     so the object became '' and tripped the no-readable-text branch.
// Net effect: EVERY .pptx upload was rejected with a message telling the
// professor their slides were images. The text was there the whole time —
// 19,891 chars in the real ch3.pptx this was found on.
//
// This is the SECOND time a parser library's return shape changed silently;
// see extract-text.test.js for the pdf-parse 1.x -> 2.x version. Hence the
// type assertion below is the point of this file, not the substring match.
//
// Counter-example (what makes this test fail): in server.js's .pptx branch,
// return officeparser.parseOffice(buffer) directly instead of reading .toText().
// The first assertion goes red with 'expected object to be string'.
//
// Origin: Taylor 2026-08-28, found staging probe walkthrough run 2.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { extractText } = require('../../server.js');

// A minimal valid .pptx with one slide carrying one text run. Committed as a
// fixture rather than built at test time so this does not depend on jszip,
// which is only a transitive dependency here.
const PPTX = path.join(__dirname, '..', 'fixtures', 'minimal-slides.pptx');

test('extractText returns a STRING for .pptx (officeparser v6 object shape)', async () => {
  const out = await extractText(fs.readFileSync(PPTX), 'minimal-slides.pptx');

  // The load-bearing assertion. An object here is what shipped the bug.
  assert.equal(typeof out, 'string', 'extractText must return a string, not the parser result object');
  assert.match(out, /Process Scheduling Concept/);
});

test('extractText returns a string for every supported text extension', async () => {
  const plain = await extractText(Buffer.from('hello notes', 'utf-8'), 'notes.md');
  assert.equal(typeof plain, 'string');

  const slides = await extractText(fs.readFileSync(PPTX), 'deck.pptx');
  assert.equal(typeof slides, 'string');
});
