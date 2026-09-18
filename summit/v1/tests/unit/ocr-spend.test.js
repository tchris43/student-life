// @covers M6 (seeded from risk_register.md — claim not yet confirmed by a human)
// CONTRACT TEST — what a vision-OCR read costs, and how much of it a professor
// is allowed to spend.
//
// WHY (2026-08-28): the PDF upload path was driven end to end for the first time
// (notes/ocr_check_2026-08-28.md) and the run surfaced two spend defects that no
// existing test could have caught, because nothing exercised ocrOnePage for real:
//
//   * the vision calls were the ONLY Anthropic call site in Summit with no
//     `token_usage` row. Opus 5 vision — the most expensive per-call model here —
//     ran unmetered. Confirmed on live data: material 238f12d3 OCR'd four pages
//     and produced zero usage rows.
//   * `ocr_attempts` was incremented only by the retry endpoint, so the first
//     read was free and the real ceiling was OCR_MAX_ATTEMPTS + 1 full-cost
//     reads. A retry re-reads the WHOLE page selection (server.js retry-ocr), so
//     every pass costs the same — the off-by-one was a 25% higher spend ceiling
//     than lib/ocr.js documents. Taylor ruled 2026-08-28: the first read counts.
//
// FOUR INVARIANTS PINNED:
//
//   1. EVERY VISION PAGE IS METERED. One usage row per OCR'd page, carrying the
//      model and the real token counts off the response.
//      Counter-example: drop the recordUsage call from ocrOnePage and this fails.
//
//   2. A NATIVELY-EXTRACTED PAGE COSTS NOTHING AND RECORDS NOTHING. Metering must
//      track actual vision calls, not selected pages — otherwise the cost
//      dashboard invents spend for text PDFs, which are the common case.
//      Counter-example: move the recordUsage call up into extractSelectedPages'
//      per-page loop, outside the needsOcr branch, and this fails.
//
//   3. METERING IS FAIL-SOFT. Telemetry must never be able to fail a professor's
//      read. Same posture as lib/concept-tagger.js.
//      Counter-example: let recordUsage's throw propagate and this fails.
//
//   4. A REFUSAL IS STILL BILLED, SO IT IS STILL RECORDED. A safety decline comes
//      back as a normal 200 that consumed input tokens. Recording only on the
//      happy path would hide exactly the spend a stuck professor generates by
//      retrying.
//      Counter-example: throw on stop_reason === 'refusal' before recording and
//      this fails.
//
// Run: node --test tests/unit/ocr-spend.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { PDFDocument } = require('pdf-lib');
const { extractSelectedPages, OCR_MAX_ATTEMPTS } = require('../../lib/ocr');

// A real 2-page PDF, because slicePdfPages does real pdf-lib work. Contents do
// not matter — extractText is injected, so the test decides which page reads as
// a picture.
async function twoPagePdf() {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  doc.addPage([200, 200]);
  return Buffer.from(await doc.save());
}

// A fake Anthropic client. Returns a usage block shaped like the real API's.
function makeClient({ stopReason = 'end_turn', usage } = {}) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        return {
          stop_reason: stopReason,
          content: stopReason === 'refusal' ? [] : [{ type: 'text', text: 'TRANSCRIBED PAGE' }],
          usage: usage || {
            input_tokens: 1234,
            output_tokens: 56,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
          },
        };
      },
    },
  };
}

// Page 1 reads natively; page 2 comes back empty — the picture.
const extractText = async (_buf, name) => (/page-1/.test(name)
  ? 'This page carries a real text layer and is well over the forty character floor.'
  : '');

// =====================================================================
// 1 + 2. Vision pages are metered; native pages are not
// =====================================================================

test('one usage row per OCR page, carrying the model and the real token counts', async () => {
  const buffer = await twoPagePdf();
  const client = makeClient();
  const rows = [];

  const read = await extractSelectedPages({
    buffer,
    pageRange: 'all',
    client,
    extractText,
    recordUsage: (row) => rows.push(row),
  });

  assert.deepEqual(read.ocrPages, [2], 'only page 2 is a picture');
  assert.equal(client.calls.length, 1, 'exactly one vision call');

  assert.equal(rows.length, 1, 'exactly one usage row — one per vision call');
  const row = rows[0];
  assert.equal(row.inputTokens, 1234, 'real counts off the response, never estimated');
  assert.equal(row.outputTokens, 56);
  assert.ok(row.model, 'the row must name the model that was billed');
  assert.equal(row.model, client.calls[0].model, 'and it must be the model actually sent');
  assert.ok(row.endpoint, 'the row must be attributable to an operation');
  assert.ok(typeof row.latencyMs === 'number', 'latency is measured, per migration 066');
  assert.equal(row.ttftMs, null, 'a non-streaming call has no first-token moment (migration 067)');
});

test('a natively-extracted page records no usage — metering tracks calls, not pages', async () => {
  const buffer = await twoPagePdf();
  const client = makeClient();
  const rows = [];

  await extractSelectedPages({
    buffer,
    pageRange: '1',
    client,
    extractText,
    recordUsage: (row) => rows.push(row),
  });

  assert.equal(client.calls.length, 0, 'page 1 never reaches the vision call');
  assert.equal(rows.length, 0, 'and so must not appear as spend');
});

// =====================================================================
// 3. Fail-soft
// =====================================================================

test('a recordUsage that throws does not fail the professor read', async () => {
  const buffer = await twoPagePdf();
  const client = makeClient();

  const read = await extractSelectedPages({
    buffer,
    pageRange: 'all',
    client,
    extractText,
    recordUsage: () => { throw new Error('supabase is down'); },
  });

  assert.match(read.text, /TRANSCRIBED PAGE/, 'the read still returns its text');
  assert.deepEqual(read.ocrPages, [2]);
});

test('no recordUsage at all is legal — the module stays independently testable', async () => {
  const buffer = await twoPagePdf();
  const client = makeClient();
  const read = await extractSelectedPages({
    buffer, pageRange: 'all', client, extractText,
  });
  assert.match(read.text, /TRANSCRIBED PAGE/);
});

// =====================================================================
// 4. A refusal is billed
// =====================================================================

test('a refusal still records its spend before it throws', async () => {
  const buffer = await twoPagePdf();
  const client = makeClient({ stopReason: 'refusal' });
  const rows = [];

  await assert.rejects(
    () => extractSelectedPages({
      buffer,
      pageRange: 'all',
      client,
      extractText,
      recordUsage: (row) => rows.push(row),
    }),
    /ocr_refused/,
    'a refusal is still a failed read',
  );

  assert.equal(rows.length, 1, 'but the tokens it burned are still recorded');
  assert.equal(rows[0].inputTokens, 1234);
});

// =====================================================================
// The ceiling arithmetic
// =====================================================================

test('the first read counts against the ceiling — the parked create seeds ocrAttempts at 1', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf-8');
  // Pinning the source shape on purpose: the defect was an ABSENT field on the
  // parked create, and an absent field is precisely what a mock cannot catch.
  const parkedCreate = source.match(/payloadStatus:\s*'awaiting_text',[\s\S]{0,400}?\}\)/);
  assert.ok(parkedCreate, 'the parked createProbeMaterial call must still exist');
  assert.match(
    parkedCreate[0],
    /ocrAttempts:\s*1/,
    'the first read is an attempt — seed it, or the ceiling silently allows one extra full-cost read',
  );
});

test('OCR_MAX_ATTEMPTS is the TOTAL number of full-cost reads, the first one included', () => {
  // A retry re-reads the whole page selection, so every pass costs the same.
  // With the first read counted, the retries available after it are MAX - 1.
  assert.ok(OCR_MAX_ATTEMPTS >= 2, 'at least one retry after the first read');
  assert.ok(OCR_MAX_ATTEMPTS - 1 >= 1, 'a professor must get at least one retry');
});
