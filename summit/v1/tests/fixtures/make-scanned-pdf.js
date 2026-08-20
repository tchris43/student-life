'use strict';

// Build a test PDF that LOOKS like a photographed chapter.
//
// WHY THIS EXISTS
// The scanned-source OCR feature (migration 090) can only be exercised by a PDF
// whose pages are pictures — one with a text layer takes the ordinary path and
// never reaches OCR. Real scans are awkward to keep in the repo (size, and they
// are usually someone's copyrighted chapter), so this generates one.
//
// WHAT IT MAKES
// A 6-page PDF, deliberately MIXED so one file exercises both halves of spec F3:
//   pages 1-2  real text (a syllabus-ish preamble)      -> extracted natively
//   pages 3-6  images of text, no text layer            -> sent to OCR
//
// The images are rendered with a built-in 5x7 bitmap font and roughed up with
// speckle and a slight page tint, so they read like a photocopy rather than a
// clean render — the point is to make the vision call do real work.
//
// AUDIT: this is a FIXTURE GENERATOR, not a test. It is never run by the gate.
// It writes a file and exits.
//
// Run: node tests/fixtures/make-scanned-pdf.js [outputPath]

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

// ============================================================
// A 5x7 BITMAP FONT
// ============================================================
// Each glyph is 7 rows of 5 bits, high bit leftmost. Enough of ASCII to write
// prose: uppercase, digits, and the punctuation that shows up in a textbook.

const GLYPHS = {
  'A': [0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  'B': [0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E],
  'C': [0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E],
  'D': [0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E],
  'E': [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F],
  'F': [0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10],
  'G': [0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F],
  'H': [0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11],
  'I': [0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E],
  'J': [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0C],
  'K': [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  'L': [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F],
  'M': [0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11],
  'N': [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  'O': [0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
  'P': [0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10],
  'Q': [0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D],
  'R': [0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11],
  'S': [0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E],
  'T': [0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  'U': [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E],
  'V': [0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04],
  'W': [0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11],
  'X': [0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11],
  'Y': [0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04],
  'Z': [0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F],
  '0': [0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E],
  '1': [0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E],
  '2': [0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F],
  '3': [0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E],
  '4': [0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02],
  '5': [0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E],
  '6': [0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E],
  '7': [0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E],
  '9': [0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0C, 0x0C],
  ',': [0x00, 0x00, 0x00, 0x00, 0x0C, 0x04, 0x08],
  ':': [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x0C, 0x00],
  ';': [0x00, 0x0C, 0x0C, 0x00, 0x0C, 0x04, 0x08],
  '-': [0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  "'": [0x04, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00],
  '?': [0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  '=': [0x00, 0x00, 0x1F, 0x00, 0x1F, 0x00, 0x00],
  '+': [0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

// ============================================================
// A MINIMAL PNG ENCODER (8-bit grayscale)
// ============================================================
// Node ships zlib, which is the only hard part of PNG. Everything else is four
// length-prefixed, CRC'd chunks.

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

// pixels: Uint8Array of width*height grayscale samples.
function encodePng(pixels, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 0;    // colour type 0 = grayscale
  // 10..12 = compression, filter, interlace — all 0

  // Each scanline is prefixed with its filter byte (0 = none).
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width + 1)] = 0;
    pixels.subarray(y * width, (y + 1) * width)
      .forEach((v, x) => { raw[y * (width + 1) + 1 + x] = v; });
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================
// RENDERING TEXT INTO A PAGE-SHAPED BITMAP
// ============================================================

const PAGE_W = 1500;
const PAGE_H = 1941;   // roughly US Letter at the same aspect
const SCALE = 4;       // each font pixel becomes SCALE x SCALE
const CHAR_W = (5 + 1) * SCALE;
const LINE_H = (7 + 4) * SCALE;
const MARGIN = 90;

// A deterministic pseudo-random source. Deliberately NOT Math.random(): a
// fixture that changes every run makes "did the OCR get worse?" unanswerable.
function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function renderPage(lines, seed) {
  const rand = makeRandom(seed);
  const px = new Uint8Array(PAGE_W * PAGE_H);

  // Paper: not pure white, and unevenly lit — a flat white background is the
  // giveaway that a "scan" was actually rendered.
  for (let y = 0; y < PAGE_H; y += 1) {
    const band = 246 - Math.round(8 * Math.sin((y / PAGE_H) * Math.PI));
    for (let x = 0; x < PAGE_W; x += 1) {
      const vignette = Math.round(6 * Math.abs(x - PAGE_W / 2) / (PAGE_W / 2));
      px[y * PAGE_W + x] = Math.max(0, band - vignette);
    }
  }

  const plot = (x, y, value) => {
    if (x < 0 || y < 0 || x >= PAGE_W || y >= PAGE_H) return;
    px[y * PAGE_W + x] = value;
  };

  // A clipped line reads as damage the OCR then honestly marks [illegible] —
  // which makes the fixture look like an OCR failure when it is a rendering bug.
  // Fail loudly instead of shipping a silently truncated page.
  const MAX_CHARS = Math.floor((PAGE_W - 2 * MARGIN) / CHAR_W);
  for (const line of lines) {
    if (String(line).length > MAX_CHARS) {
      throw new Error(`fixture line is ${String(line).length} chars; the page fits ${MAX_CHARS}: "${line}"`);
    }
  }

  lines.forEach((line, row) => {
    const text = String(line).toUpperCase();
    const baseY = MARGIN + row * LINE_H;
    // A photographed page is never perfectly square to the camera.
    const drift = Math.round((rand() - 0.5) * 3);

    for (let i = 0; i < text.length; i += 1) {
      const glyph = GLYPHS[text[i]] || GLYPHS[' '];
      const baseX = MARGIN + i * CHAR_W + drift;
      for (let gy = 0; gy < 7; gy += 1) {
        for (let gx = 0; gx < 5; gx += 1) {
          if (!(glyph[gy] & (1 << (4 - gx)))) continue;
          // Ink varies stroke to stroke, as toner does.
          const ink = 20 + Math.round(rand() * 45);
          for (let sy = 0; sy < SCALE; sy += 1) {
            for (let sx = 0; sx < SCALE; sx += 1) {
              plot(baseX + gx * SCALE + sx, baseY + gy * SCALE + sy, ink);
            }
          }
        }
      }
    }
  });

  // Speckle — the dust and compression noise of a real scan.
  const specks = Math.round(PAGE_W * PAGE_H * 0.0009);
  for (let i = 0; i < specks; i += 1) {
    const x = Math.floor(rand() * PAGE_W);
    const y = Math.floor(rand() * PAGE_H);
    plot(x, y, rand() < 0.5 ? 150 : 210);
  }

  return encodePng(px, PAGE_W, PAGE_H);
}

// ============================================================
// THE CONTENT
// ============================================================

// Pages 1-2: real text. These take the ordinary extraction path.
const TEXT_PAGES = [
  [
    'CS 240 — Course Packet',
    '',
    'Unit 3 reading: Recursion and Memoization',
    '',
    'This preamble page is ordinary machine-readable text. It exists so this',
    'file exercises the mixed-document case: some selected pages carry a real',
    'text layer, and some are photographs. Both should come back interleaved in',
    'page order, never grouped by kind.',
    '',
    'The chapter itself begins on page 3.',
  ],
  [
    'Reading guide',
    '',
    'Before the session, work the two examples on pages 4 and 5 by hand. Do not',
    'look at the recurrence on page 6 until you have tried them.',
    '',
    'Bring your worked attempts to class.',
  ],
];

// Pages 3-6: images of text, no text layer. These are what OCR has to read.
const SCANNED_PAGES = [
  [
    'CHAPTER 4',
    'OVERLAPPING SUBPROBLEMS',
    '',
    'A RECURSIVE SOLUTION IS SAID TO HAVE OVERLAPPING',
    'SUBPROBLEMS WHEN THE SAME SUBPROBLEM IS SOLVED',
    'MORE THAN ONCE DURING THE COURSE OF THE',
    'RECURSION. THIS IS DISTINCT FROM SIMPLY HAVING',
    'MANY SUBPROBLEMS.',
    '',
    'CONSIDER THE NAIVE FIBONACCI RECURRENCE:',
    '',
    '   FIB(N) = FIB(N-1) + FIB(N-2)',
    '',
    'COMPUTING FIB(5) REQUIRES FIB(3) TWICE, AND FIB(2)',
    'THREE TIMES. THE WORK GROWS EXPONENTIALLY EVEN',
    'THOUGH THERE ARE ONLY N DISTINCT SUBPROBLEMS.',
    '',
    'THE FIX IS NOT A BETTER RECURRENCE. IT IS TO STOP',
    'RECOMPUTING WHAT YOU HAVE ALREADY SOLVED.',
    '',
    '                                              61',
  ],
  [
    'MEMOIZATION',
    '',
    'MEMOIZATION STORES THE RESULT OF EACH SUBPROBLEM',
    'THE FIRST TIME IT IS SOLVED, AND RETURNS THE STORED',
    'RESULT ON EVERY LATER CALL.',
    '',
    'THE STRUCTURE OF THE RECURSION IS UNCHANGED. ONLY',
    'THE NUMBER OF TIMES EACH NODE IS EVALUATED CHANGES.',
    '',
    'TWO CONDITIONS MUST HOLD:',
    '',
    '   1. THE SUBPROBLEM MUST BE IDENTIFIED BY A KEY',
    '      THAT CAPTURES EVERYTHING THE ANSWER DEPENDS',
    '      ON.',
    '',
    '   2. THE FUNCTION MUST BE PURE WITH RESPECT TO',
    '      THAT KEY. THE SAME KEY MUST ALWAYS PRODUCE',
    '      THE SAME ANSWER.',
    '',
    'A COMMON BUG IS A KEY THAT OMITS PART OF THE STATE.',
    'THE CACHE THEN RETURNS A CONFIDENT WRONG ANSWER.',
    '',
    '                                              62',
  ],
  [
    'WORKED EXAMPLE: GRID PATHS',
    '',
    'HOW MANY PATHS RUN FROM THE TOP LEFT OF AN M BY N',
    'GRID TO THE BOTTOM RIGHT, MOVING ONLY RIGHT OR',
    'DOWN?',
    '',
    'THE RECURRENCE IS:',
    '',
    '   PATHS(R, C) = PATHS(R-1, C) + PATHS(R, C-1)',
    '',
    'WITH PATHS(0, C) = PATHS(R, 0) = 1.',
    '',
    'THE KEY HERE IS THE PAIR (R, C). NOTHING ELSE',
    'AFFECTS THE ANSWER, SO THE PAIR IS SUFFICIENT.',
    '',
    'WITHOUT MEMOIZATION THIS IS EXPONENTIAL. WITH IT,',
    'EVERY CELL IS EVALUATED ONCE AND THE COST IS',
    'M TIMES N.',
    '',
    'EXERCISE: WORK PATHS(3, 3) BY HAND AND COUNT HOW',
    'MANY TIMES PATHS(1, 1) IS REACHED.',
    '',
    '                                              63',
  ],
  [
    'WHEN MEMOIZATION DOES NOT HELP',
    '',
    'MEMOIZATION PAYS ONLY WHEN SUBPROBLEMS REPEAT.',
    'IF EVERY CALL IS DISTINCT, THE CACHE IS PURE',
    'OVERHEAD: YOU PAY FOR THE STORAGE AND THE LOOKUP',
    'AND NEVER GET A HIT.',
    '',
    'MERGE SORT IS THE STANDARD EXAMPLE. IT RECURSES',
    'HEAVILY, BUT NO TWO CALLS EVER SEE THE SAME',
    'SUBARRAY, SO THERE IS NOTHING TO REUSE.',
    '',
    'BEFORE REACHING FOR A CACHE, ASK WHETHER THE SAME',
    'KEY WILL ACTUALLY RECUR. IF YOU CANNOT NAME TWO',
    'CALL PATHS THAT PRODUCE IT, IT WILL NOT.',
    '',
    'SUMMARY:',
    '',
    '   OVERLAPPING SUBPROBLEMS   MEMOIZE',
    '   DISTINCT SUBPROBLEMS      DO NOT',
    '',
    '                                              64',
  ],
];

// ============================================================
// BUILD
// ============================================================

async function main() {
  const out = process.argv[2]
    || path.join(__dirname, 'sample-scanned-chapter.pdf');

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const lines of TEXT_PAGES) {
    const page = doc.addPage([612, 792]);
    let y = 720;
    for (const line of lines) {
      page.drawText(line, { x: 60, y, size: 12, font, color: rgb(0.1, 0.1, 0.12) });
      y -= 20;
    }
  }

  for (let i = 0; i < SCANNED_PAGES.length; i += 1) {
    const png = await doc.embedPng(renderPage(SCANNED_PAGES[i], 1234 + i * 7919));
    const page = doc.addPage([612, 792]);
    page.drawImage(png, { x: 0, y: 0, width: 612, height: 792 });
  }

  fs.writeFileSync(out, Buffer.from(await doc.save()));

  console.log(`wrote ${out}`);
  console.log('  pages 1-2  real text   (extracted natively — no OCR)');
  console.log('  pages 3-6  images      (no text layer — these go to OCR)');
  console.log('');
  console.log('Try:  pages 3-6   → OCR only, parks at the review stop');
  console.log('      pages 1-6   → mixed; should come back in page order');
  console.log('      pages 1-2   → no OCR at all, straight to the carve');
  console.log('      pages 5-9   → refused (the file has 6 pages)');
}

main().catch((err) => { console.error(err); process.exit(1); });
