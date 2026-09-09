// CHARACTERIZATION tests for the upload boundary — risk register row L6.
//
// L6 asks: what happens when an outsider's bytes are not what the filename
// says they are? Nothing in the suite asserted the size cap, and nothing
// asserted what a renamed file does. The mechanisms mostly existed
// (server.js:733 multer limits, server.js:861 extractText, server.js:885
// unusableSourceReason) — what was missing was anything holding them still.
//
// These are CHARACTERIZATION tests: the code already runs, so the "must fail
// first" rule does not apply. Each test instead carries the exact edit that
// would turn it red, written above the assertion it guards.
//
// WHAT THIS FILE DELIBERATELY DOES NOT DO: it does not assert that any of the
// characterized behavior is CORRECT. One of these (a binary renamed .txt
// sailing through as source material) is an open decision for Taylor, and the
// test pins today's behavior so the decision is made deliberately rather than
// drifted into.
//
// Run: node --test tests/unit/upload-hardening-l6.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const { app, extractText, unusableSourceReason } = require('../../server.js');

// A DOS/PE header — the first bytes of any Windows .exe. Real enough that
// "is this actually a PDF/text file?" has an unambiguous answer: no.
const PE_HEADER = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff junk', 'latin1');
// A local-file-header — the first bytes of any .zip (and therefore of any
// .docx/.pptx, which is why the .docx leg fails differently below).
const ZIP_HEADER = Buffer.from('PK\x03\x04\x14\x00\x00\x00\x08\x00' + 'B'.repeat(64), 'latin1');

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => new Promise((r) => server.close(r)));

function upload(bytes, filename) {
  const form = new FormData();
  form.append('sessionId', 'l6-characterization');
  form.append('file', new Blob([bytes]), filename);
  return fetch(`${baseUrl}/api/upload`, { method: 'POST', body: form });
}

// ---------------------------------------------------------------------------
// THE SIZE CAP
// ---------------------------------------------------------------------------

test('L6: a file over the 10MB cap is refused by multer before the route body runs', async () => {
  const res = await upload(Buffer.alloc(11 * 1024 * 1024, 0x61), 'big.txt');
  const body = await res.json();

  // Counter-example: raise `limits.fileSize` in the multer config at
  // server.js:733 above 11MB (or delete the `limits` key entirely) and this
  // goes red — the upload succeeds with a 200 instead.
  assert.equal(res.status, 400);
  assert.match(body.error, /File too large/);
  // The cap is stated to the uploader in the message. Counter-example: change
  // the handleUpload LIMIT_FILE_SIZE branch (server.js:1933) to a bare
  // "Upload error" and this goes red.
  assert.match(body.error, /10MB/);
});

test('L6: a file under the cap is accepted, and MAX_TEXT_LENGTH truncates rather than refuses', async () => {
  const res = await upload(Buffer.alloc(9 * 1024 * 1024, 0x61), 'under-cap.txt');
  const body = await res.json();

  // The negative case for the test above: the cap is a SIZE cap, not a
  // truncation trigger. 9MB passes multer and is then cut to MAX_TEXT_LENGTH.
  // Counter-example: lower `limits.fileSize` below 9MB and this goes red.
  assert.equal(res.status, 200);
  assert.equal(body.charCount, 200000);
  assert.equal(body.truncated, true);
});

// ---------------------------------------------------------------------------
// THE FILENAME LIE — what today's dispatch does when bytes do not match the
// extension the dispatch is keyed on
// ---------------------------------------------------------------------------

test('L6: an .exe renamed .pdf is refused — pdf-parse rejects the structure', async () => {
  // Extension dispatch (server.js:861) sends this down the .pdf leg, and
  // pdf-parse refuses it. The refusal is a PARSER failure, not a type
  // rejection, so it carries no `code` and surfaces as could_not_read_file.
  await assert.rejects(
    () => extractText(PE_HEADER, 'malware.pdf'),
    (e) => {
      assert.match(e.message, /Invalid PDF structure/);
      // Counter-example: give the parser-failure path an
      // `err.code = 'unsupported_file_type'` and this goes red — which would
      // matter, because that code is what decides whether the professor sees
      // the actionable "send it as one of these types" sentence.
      assert.equal(e.code, undefined);
      return true;
    },
  );

  const res = await upload(PE_HEADER, 'malware.pdf');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'could_not_read_file');
});

test('L6: a .zip renamed .pdf is refused the same way', async () => {
  // Counter-example: add a magic-byte sniff that routes a PK local-file-header
  // to the .docx/.pptx parser and this goes red with a different message.
  await assert.rejects(
    () => extractText(ZIP_HEADER, 'archive.pdf'),
    /Invalid PDF structure/,
  );
});

test('L6: an .exe renamed .docx is refused by the zip container check', async () => {
  // Different failure text from the .pdf leg, and worth pinning separately:
  // .docx/.pptx are zip containers, so the first thing that rejects a PE
  // header is the zip reader, not mammoth. Counter-example: wrap the mammoth
  // call in a try/catch that returns '' and this goes red — and the file would
  // then be reported to the professor as "no readable text", blaming his
  // document for what is actually a type mismatch.
  await assert.rejects(
    () => extractText(PE_HEADER, 'malware.docx'),
    /end of central directory/,
  );
});

test('L6 — OPEN DECISION: an .exe renamed .txt is accepted as source material', async () => {
  // THIS IS THE ONE THAT IS NOT OBVIOUSLY RIGHT. `.txt` — and all 35 entries
  // in READABLE_TEXT_EXTENSIONS (.py, .json, .sql, …) — are read straight off
  // the wire with buffer.toString('utf-8') at server.js:797. There is no
  // parser to reject anything, so ARBITRARY BYTES become "source material":
  // the replacement characters asserted below are what a PE header looks like
  // after a lossy utf-8 decode, and unusableSourceReason has no opinion about
  // them because the string is non-empty and the extension is not .pdf.
  //
  // Consequence today: a mis-renamed binary is carved by the Decomposer at
  // full token cost, and the failure is reported to the professor as though
  // his document were the problem.
  //
  // Pinned, NOT endorsed. Counter-example: add a binary-content check to
  // unusableSourceReason (e.g. reject when the decoded text carries a
  // replacement-character ratio above some floor) and this test goes red —
  // which is the point: the day someone fixes this, the test names the
  // behavior that changed.
  const text = await extractText(PE_HEADER, 'malware.txt');
  assert.equal(typeof text, 'string');
  assert.match(text, /�/); // lossy decode of the non-utf8 bytes
  assert.equal(unusableSourceReason(text, 'malware.txt'), null);

  const res = await upload(PE_HEADER, 'malware.txt');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).success, true);
});

// ---------------------------------------------------------------------------
// THE DEGENERATE INPUTS
// ---------------------------------------------------------------------------

test('L6: a zero-byte .txt is refused after extraction, by unusableSourceReason', async () => {
  // Extraction SUCCEEDS here (the empty string is a valid string) — the guard
  // that stops it is the post-extraction one. Counter-example: remove the
  // unusableSourceReason call from the /api/upload handler (server.js:1991)
  // and this goes red with a 200 whose charCount is 0.
  assert.equal(await extractText(Buffer.alloc(0), 'empty.txt'), '');

  const res = await upload(Buffer.alloc(0), 'empty.txt');
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'no_readable_text');
});

test('L6: a zero-byte .pdf is refused earlier, by the parser', async () => {
  // The negative case for the test above: same empty file, different leg, and
  // it never reaches unusableSourceReason. Counter-example: short-circuit
  // extractTextRaw to return '' for an empty buffer and this goes red.
  await assert.rejects(
    () => extractText(Buffer.alloc(0), 'empty.pdf'),
    /size is zero bytes/,
  );
});

test('L6: a file with no extension is refused with the actionable type message', async () => {
  await assert.rejects(
    () => extractText(Buffer.from('hello world'), 'README'),
    (e) => {
      // Counter-example: drop the `code`/`detail` tagging from the final
      // throw in extractTextRaw (server.js:845) and this goes red — the
      // professor then gets a bare could_not_read_file with no next step,
      // which is the exact regression PILOT blocker #1 was.
      assert.equal(e.code, 'unsupported_file_type');
      assert.match(e.detail, /files without an extension/);
      return true;
    },
  );

  const res = await upload(Buffer.from('hello world'), 'README');
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.match(body.detail, /files without an extension/);
});
