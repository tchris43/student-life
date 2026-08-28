'use strict';

// lib/ocr.js — page selection + scanned-source OCR for professor uploads.
//
// IN ONE LINE
// A professor uploads a photographed or scanned chapter, names the pages that
// matter, and gets back the text on those pages — read by Claude's vision, not
// by a separate OCR engine.
//
// WHY THIS EXISTS
// Reynolds assigns chapters that are pictures of pages. Until now Summit
// detected that case and refused the upload (unusableSourceReason in
// server.js), so he converted the pages to text by hand every time. This module
// removes that step. See notes/specs/scanned_source_ocr_spec.md.
//
// WHY IT IS ITS OWN MODULE
// (a) it is the seam the unit tests mock — the vision client is injected, never
// constructed here, so tests/unit/ocr.test.js runs without an API key; and
// (b) server.js is already ~10k lines.
//
// THE SHAPE OF A RUN
//   1. count the document's pages
//   2. parse the professor's range against that count (refuse, never clamp)
//   3. per selected page: pull its native text
//   4. any page whose text is empty/near-empty is a picture -> OCR just that page
//   5. merge everything back in DOCUMENT ORDER, not grouped by kind
//
// AUDIT: OCR is lossy in a way that is silent — a garbled formula reads as
// plausible text. That is the entire reason the professor sees this output at a
// review stop before the carve runs. Nothing here should ever be wired to feed
// runDecomposeJob directly.

const { PDFDocument } = require('pdf-lib');

// How many pages one upload may put through OCR. The professor may choose
// "the entire document", but that does not license an unbounded job over a
// 400-page scanned book (spec F4) — above this he is refused and asked for a
// range, the same shape as an out-of-range request. NEVER truncate to the first
// N pages instead: that looks like success while dropping most of the book.
const PAGE_CEILING = 50;

// How many times OCR may run over one material's pages, across the first read
// and every retry the professor asks for at the review stop. Bounds the spend of
// a professor who keeps retrying bad output.
const OCR_MAX_ATTEMPTS = 4;

// Below this many characters, a page is a picture rather than prose. A scanned
// page usually still extracts a few characters — a page number, a running header,
// a stray ligature — so the test cannot be "empty".
//
// AUDIT: mirrors MIN_PDF_TEXT_LENGTH in server.js but is PER PAGE, not per
// document. They are deliberately different numbers; do not collapse them.
const MIN_PAGE_TEXT_LENGTH = 40;

const OCR_MODEL = 'claude-opus-5';

// ============================================================
// PAGE RANGES
// ============================================================

// Parse what the professor typed into a sorted, de-duplicated list of 1-indexed
// page numbers. Accepts "61-78", "7", "9, 3-5", and "all".
//
// Page numbers are 1-indexed and ranges are INCLUSIVE on both ends, because
// that is how a human reads a book: "pages 61-78" is 18 pages and includes 78.
//
// Every failure throws rather than returning a best-effort list. An out-of-range
// request is refused, never clamped (spec F1) — quietly delivering pages 61-40
// of a 40-page file would be worse than the error.
function parsePageRange(input, pageCount) {
  if (input === undefined || input === null || String(input).trim() === '') {
    throw new Error('page_range_required');
  }
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error('page_count_unknown');
  }

  const raw = String(input).trim().toLowerCase();

  let pages;
  if (raw === 'all') {
    pages = [];
    for (let p = 1; p <= pageCount; p += 1) pages.push(p);
  } else {
    const seen = new Set();
    for (const part of raw.split(',')) {
      const piece = part.trim();
      if (!piece) continue;

      const asRange = piece.match(/^(\d+)\s*-\s*(\d+)$/);
      const asSingle = piece.match(/^(\d+)$/);

      if (asRange) {
        const start = Number(asRange[1]);
        const end = Number(asRange[2]);
        // A backwards range is refused rather than silently reversed: "78-61"
        // is more likely a typo than an intent, and guessing at intent here is
        // exactly the kind of silent decision this feature must not make.
        if (start > end) throw new Error('page_range_invalid');
        if (start < 1 || end > pageCount) throw new Error('page_range_out_of_bounds');
        for (let p = start; p <= end; p += 1) seen.add(p);
      } else if (asSingle) {
        const only = Number(asSingle[1]);
        if (only < 1 || only > pageCount) throw new Error('page_range_out_of_bounds');
        seen.add(only);
      } else {
        throw new Error('page_range_invalid');
      }
    }
    if (seen.size === 0) throw new Error('page_range_invalid');
    pages = [...seen].sort((a, b) => a - b);
  }

  if (pages.length > PAGE_CEILING) throw new Error('page_range_too_many');
  return pages;
}

// A plain-language sentence for each refusal above, for the professor's screen.
// Kept beside the throws so a new code cannot be added without one.
function pageRangeMessage(code, pageCount) {
  switch (code) {
    case 'page_range_required':
      return 'Choose which pages to use, or select the entire document.';
    case 'page_range_out_of_bounds':
      return `That document has ${pageCount} page${pageCount === 1 ? '' : 's'} — enter a range inside it.`;
    case 'page_range_invalid':
      return 'Enter pages like 61-78, or 3, 7, 12.';
    case 'page_range_too_many':
      return `Summit can read up to ${PAGE_CEILING} pages at a time — select a smaller range.`;
    case 'page_count_unknown':
      return 'Summit could not read how many pages that document has.';
    default:
      return 'That page selection could not be used.';
  }
}

// ============================================================
// PDF SLICING
// ============================================================

async function pdfPageCount(buffer) {
  const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  return doc.getPageCount();
}

// Build a new PDF containing only `pages` (1-indexed), in the order given.
// Used both to isolate a single page for extraction and to hand exactly the
// selected pages to the vision call — the model never sees the rest of the book.
async function slicePdfPages(buffer, pages) {
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(source, pages.map((p) => p - 1));
  for (const page of copied) out.addPage(page);
  return Buffer.from(await out.save());
}

// ============================================================
// THE SCANNED DECISION
// ============================================================

// pdf-parse stamps a "-- N of M --" marker into every page it extracts. Reading
// page by page turns each of those into "-- 1 of 1 --", which carries no
// information at all and would sit in the middle of the professor's review text
// and then go to the carve as if it were part of his chapter.
//
// AUDIT: scoped to this module on purpose. The whole-document extractText path
// in server.js is untouched, so nothing that works today changes shape.
function stripPageMarkers(pageText) {
  return String(pageText || '').replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gim, '');
}

// Is this page a picture rather than prose? Called per page, on that page's
// native extraction.
function needsOcr(pageText) {
  if (!pageText) return true;
  return pageText.trim().length < MIN_PAGE_TEXT_LENGTH;
}

// ============================================================
// MERGING
// ============================================================

// Put the pages back together in DOCUMENT order — OCR'd and natively-extracted
// pages interleaved by page number, never grouped by kind (spec F3). A page that
// yielded nothing is dropped rather than left as a blank hole, so the carve does
// not read a gap as a section break.
function mergePageTexts(entries) {
  return [...entries]
    .sort((a, b) => a.page - b.page)
    .map((e) => (e.text || '').trim())
    .filter((t) => t.length > 0)
    .join('\n\n');
}

// ============================================================
// THE VISION CALL
// ============================================================

// AUDIT: `client` is injected, never constructed here. That is what lets the
// unit tests run this module without an API key, and what lets server.js reuse
// the one client it already configures.
const OCR_INSTRUCTION = [
  'Transcribe every word of text visible on this page, in reading order.',
  '',
  'Return only the transcription. Do not summarize, explain, correct, or comment.',
  'Preserve headings, numbered lists, and paragraph breaks as they appear.',
  'Where a formula, symbol, or word is genuinely illegible, write [illegible]',
  'rather than guessing at it.',
  'If the page carries no text at all, return nothing.',
].join('\n');

// Hand one page's spend to the caller's meter. Every other Anthropic call site
// in Summit records through the callModel wrapper in server.js; this one cannot,
// because requiring server.js from here would be circular and would take the
// module's no-API-key testability with it. So the meter is INJECTED, exactly the
// way `client` and `extractText` already are.
//
// AUDIT: fail-soft, always. A telemetry write must never be able to fail a
// professor's read — same posture as lib/concept-tagger.js. If this swallows an
// error you will see it in the log and nowhere else, which is the correct trade
// for a metering call sitting in front of the thing the professor is waiting on.
function meterOnePage({ recordUsage, page, model, response, latencyMs }) {
  if (typeof recordUsage !== 'function') return;
  const usage = (response && response.usage) || {};
  try {
    recordUsage({
      sessionId: null,          // an upload is material-scoped; there is no session yet
      endpoint: 'ocr_page',     // labels the OPERATION, not an HTTP route
      model,
      inputTokens: usage.input_tokens || 0,
      outputTokens: usage.output_tokens || 0,
      cacheCreationInputTokens: usage.cache_creation_input_tokens || 0,
      cacheReadInputTokens: usage.cache_read_input_tokens || 0,
      latencyMs,
      // NULL, not zero: this call is not streamed, so it has no first-token
      // moment (migration 067). A zero here would make OCR read as the fastest
      // endpoint in the system.
      ttftMs: null,
      // Explicitly set below in the request, so it is a recorded fact rather
      // than a guess (migration 068).
      effort: 'low',
      page,
    });
  } catch (err) {
    console.error(`[ocr] usage metering failed page=${page}:`, err && err.message);
  }
}

async function ocrOnePage({ buffer, page, client, recordUsage }) {
  const onePage = await slicePdfPages(buffer, [page]);

  const startedAt = Date.now();
  const response = await client.messages.create({
    model: OCR_MODEL,
    max_tokens: 16000,
    // Effort low, thinking left at its default. Transcription is not a
    // reasoning task, and Opus 5 thinks by default — low effort keeps the cost
    // near the floor. Deliberately NOT `thinking: {type:'disabled'}`: with
    // thinking off this model can leak <thinking> tags into the visible
    // response, which would land verbatim in the professor's transcript.
    output_config: { effort: 'low' },
    messages: [{
      role: 'user',
      content: [
        {
          type: 'document',
          source: {
            type: 'base64',
            media_type: 'application/pdf',
            data: onePage.toString('base64'),
          },
        },
        { type: 'text', text: OCR_INSTRUCTION },
      ],
    }],
  });

  // Metered BEFORE the refusal check on purpose. A safety decline is a normal
  // 200 that already consumed input tokens, so it is billed; recording only on
  // the happy path would hide exactly the spend a stuck professor generates by
  // retrying into the same refusal.
  meterOnePage({
    recordUsage, page, model: OCR_MODEL, response, latencyMs: Date.now() - startedAt,
  });

  // A safety decline comes back as a normal 200 with stop_reason 'refusal' and
  // an empty content array — reading content[0] unconditionally would throw.
  if (response.stop_reason === 'refusal') {
    throw new Error('ocr_refused');
  }
  return (response.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

// ============================================================
// THE ENTRY POINT
// ============================================================

// Read the professor's selected pages out of an uploaded PDF.
//
// Returns { text, pages, pageCount, ocrRan, ocrPages }.
//   ocrRan  — did any page need OCR? This is what decides whether the material
//             parks at the review stop or flows straight to the carve. A clean
//             text document is NOT lossy, so it does not stop.
//
// `extractText` is injected for the same reason `client` is: server.js owns the
// one real implementation and this module stays testable without it. So is
// `recordUsage` — the optional spend meter, called once per page that actually
// reaches the vision model. Omitting it is legal and simply meters nothing,
// which is what the unit tests do.
//
// AUDIT: recordUsage fires per VISION CALL, not per selected page. A text PDF
// costs nothing and must record nothing, or the cost dashboard invents spend for
// the common case.
async function extractSelectedPages({
  buffer, pageRange, client, extractText, recordUsage,
}) {
  const pageCount = await pdfPageCount(buffer);
  const pages = parsePageRange(pageRange, pageCount);

  const entries = [];
  const ocrPages = [];

  for (const page of pages) {
    const slice = await slicePdfPages(buffer, [page]);
    let native = '';
    try {
      native = await extractText(slice, `page-${page}.pdf`);
    } catch {
      // A page that will not extract is treated as a picture rather than a
      // hard failure — OCR is exactly the fallback for it.
      native = '';
    }

    native = stripPageMarkers(native);

    if (needsOcr(native)) {
      ocrPages.push(page);
      entries.push({
        page, text: await ocrOnePage({ buffer, page, client, recordUsage }), ocr: true,
      });
    } else {
      entries.push({ page, text: native, ocr: false });
    }
  }

  return {
    text: mergePageTexts(entries),
    pages,
    pageCount,
    ocrRan: ocrPages.length > 0,
    ocrPages,
  };
}

module.exports = {
  parsePageRange,
  stripPageMarkers,
  pageRangeMessage,
  pdfPageCount,
  slicePdfPages,
  needsOcr,
  mergePageTexts,
  extractSelectedPages,
  PAGE_CEILING,
  OCR_MAX_ATTEMPTS,
  MIN_PAGE_TEXT_LENGTH,
};
