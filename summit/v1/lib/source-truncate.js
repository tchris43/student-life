// source-truncate.js — boundary-aware truncation for uploaded source text.
//
// WHY THIS EXISTS (Taylor 2026-07-29, todo #202 thread):
// Both upload paths used to do a bare `text.slice(0, MAX_TEXT_LENGTH)` and log
// server-side. Two problems, both silent to the person uploading:
//   1. The cut landed mid-word / mid-sentence / mid-section, so the tail of the
//      stored source was a fragment the decomposer would try to teach from.
//   2. Nothing told the uploader that content was dropped, or WHERE. Scott has
//      been hand-chunking large sources (`Isaiah_36_39_CHUNK1_...md`) — the one
//      thing that workflow needs is "here's the last complete piece we kept,"
//      so the next chunk can start exactly there. That was unavailable.
//
// This module cuts at the nearest clean boundary BELOW the cap and reports what
// the uploader needs to resume: how much was kept/dropped, the last complete
// section retained, and — when we cut at a heading — the heading we stopped
// before.
//
// UNITS: characters, everywhere. No token math in here. (CLAUDE.md unit-
// consistency rule — the char/token conversion belongs at the Anthropic call
// boundary, not scattered through the upload path.)
//
// NOT a fix for large sources. Truncating honestly is damage CONTROL. Actually
// ingesting a big multi-chapter source needs the map-reduce decompose (chunked
// decompose turns + a reconcile pass) — see notes/file_upload_taylor_notes.md.

'use strict';

// How far back from the cap we're willing to search for a clean boundary.
// AUDIT: too small and a source with long sections never finds a boundary (we
// fall through to a hard cut); too large and we throw away content that would
// have been fine. 10% of the cap, clamped to [2000, 20000] chars. At the
// current 200k cap that's a 20k window — roughly one long chapter.
const BOUNDARY_LOOKBACK_MIN = 2000;
const BOUNDARY_LOOKBACK_MAX = 20000;

function lookbackWindow(maxChars) {
  const tenth = Math.floor(maxChars / 10);
  if (tenth < BOUNDARY_LOOKBACK_MIN) return Math.min(BOUNDARY_LOOKBACK_MIN, maxChars);
  if (tenth > BOUNDARY_LOOKBACK_MAX) return BOUNDARY_LOOKBACK_MAX;
  return tenth;
}

// Matches a markdown ATX heading at the start of a line: "# X" ... "###### X".
// AUDIT: intentionally ATX-only. Setext headings (underlined with === / ---) and
// the bold-line pseudo-heading convention are NOT detected; those sources fall
// through to the paragraph boundary, which is still a clean cut — just a less
// informative label. Widen only with a test that pins the new shape.
const HEADING_LINE = /^(#{1,6})[ \t]+(.+?)[ \t]*$/;

// Collect every ATX heading in `text` as { index, level, title }.
// `index` is the offset of the '#' character — i.e. where the heading's section
// STARTS, which is exactly where we want to cut to keep the prior section whole.
function findHeadings(text) {
  const out = [];
  // AUDIT: line-by-line rather than a global multiline regex so `index` stays an
  // absolute offset we can slice on. Tracking the running offset is what makes
  // that correct — don't refactor to indexOf(line), which breaks on duplicate
  // lines (very common: repeated "## Notes" sections).
  let offset = 0;
  const lines = text.split('\n');
  for (const line of lines) {
    const m = HEADING_LINE.exec(line);
    if (m) out.push({ index: offset, level: m[1].length, title: m[2].trim() });
    offset += line.length + 1; // +1 for the '\n' consumed by split
  }
  return out;
}

// Trim a label down to something readable in a UI toast / API response.
function shortLabel(s, limit = 120) {
  const flat = String(s).replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  return flat.slice(0, limit - 1).trimEnd() + '…';
}

/**
 * Truncate `text` to at most `maxChars`, cutting at the cleanest boundary
 * available inside the lookback window.
 *
 * Boundary preference, best first:
 *   'heading'   — cut immediately before a markdown heading; the kept text ends
 *                 with a complete section.
 *   'paragraph' — cut at a blank line.
 *   'sentence'  — cut after sentence-ending punctuation.
 *   'hard'      — no boundary found in the window; cut at exactly maxChars.
 *
 * @returns {{
 *   text: string, truncated: boolean, boundary: string|null,
 *   totalChars: number, keptChars: number, droppedChars: number,
 *   lastKept: string|null, resumeAt: string|null
 * }}
 *   lastKept — human label for the last complete piece retained (the last
 *              heading kept, else a tail excerpt). Null when nothing was cut.
 *   resumeAt — the heading we stopped BEFORE, when the cut landed on a heading.
 *              Null otherwise (we can't name a section we never parsed).
 */
function truncateSourceAtBoundary(text, maxChars) {
  const src = typeof text === 'string' ? text : '';
  const cap = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 0;

  // Under the cap (or no cap): nothing to do. Note `<=` — a source of EXACTLY
  // maxChars is NOT truncated. The old call sites reported `truncated:
  // text.length >= MAX_TEXT_LENGTH`, which called that case truncated when it
  // wasn't; this is the fix for that off-by-one.
  if (!cap || src.length <= cap) {
    return {
      text: src,
      truncated: false,
      boundary: null,
      totalChars: src.length,
      keptChars: src.length,
      droppedChars: 0,
      lastKept: null,
      resumeAt: null,
    };
  }

  const window = lookbackWindow(cap);
  const floor = Math.max(0, cap - window);
  const headings = findHeadings(src);

  let cut = -1;
  let boundary = null;
  let resumeAt = null;

  // 1. Heading boundary — the last heading whose start falls inside the window.
  //    Cutting at its index keeps every prior section whole and drops that
  //    heading's section entirely (no half-taught section).
  for (let i = headings.length - 1; i >= 0; i -= 1) {
    const h = headings[i];
    if (h.index <= floor) break;      // walked out of the window
    if (h.index >= cap) continue;     // past the cap — not a candidate
    cut = h.index;
    boundary = 'heading';
    resumeAt = shortLabel('#'.repeat(h.level) + ' ' + h.title);
    break;
  }

  // 2. Paragraph boundary — last blank line in the window.
  if (cut < 0) {
    const idx = src.lastIndexOf('\n\n', cap);
    if (idx > floor) {
      cut = idx;
      boundary = 'paragraph';
    }
  }

  // 3. Sentence boundary — last sentence terminator followed by whitespace.
  //    AUDIT: naive on abbreviations ("Ch. 34") and decimals; acceptable here
  //    because this tier only runs when there's no heading AND no blank line in
  //    a multi-thousand-char window, and a slightly-early sentence cut is still
  //    far better than mid-word.
  if (cut < 0) {
    const slice = src.slice(floor, cap);
    const re = /[.!?]["')\]]?(?=\s)/g;
    let best = -1;
    let hit;
    while ((hit = re.exec(slice)) !== null) best = hit.index + hit[0].length;
    if (best >= 0) {
      cut = floor + best;
      boundary = 'sentence';
    }
  }

  // 4. Hard cut — nothing clean in the window.
  if (cut < 0) {
    cut = cap;
    boundary = 'hard';
  }

  const kept = src.slice(0, cut).replace(/\s+$/, '');

  // lastKept: prefer the last heading INSIDE the kept text (names the section a
  // human can find); fall back to a tail excerpt they can search for.
  let lastKept = null;
  for (let i = headings.length - 1; i >= 0; i -= 1) {
    if (headings[i].index < kept.length) {
      lastKept = shortLabel('#'.repeat(headings[i].level) + ' ' + headings[i].title);
      break;
    }
  }
  if (!lastKept) lastKept = shortLabel('…' + kept.slice(-160));

  return {
    text: kept,
    truncated: true,
    boundary,
    totalChars: src.length,
    keptChars: kept.length,
    droppedChars: src.length - kept.length,
    lastKept,
    resumeAt,
  };
}

/**
 * One-line human message for the upload response / server log.
 * Returns null when nothing was truncated, so call sites can spread-or-skip.
 */
function truncationNotice(result, filename) {
  if (!result || !result.truncated) return null;
  const pct = Math.round((result.keptChars / result.totalChars) * 100);
  const where = result.resumeAt
    ? ` Next chunk should start at "${result.resumeAt}".`
    : '';
  return (
    `"${filename}" is larger than Summit can take in one piece — kept the first ` +
    `${result.keptChars.toLocaleString()} of ${result.totalChars.toLocaleString()} characters (${pct}%). ` +
    `Last complete section kept: "${result.lastKept}".${where} ` +
    `Split the rest into another upload to cover it all.`
  );
}

// ===========================================================================
// CHUNK PLANNING — map-reduce decompose (Taylor ruled 2026-07-29, piece 2 of 5)
// ===========================================================================
//
// WHY: the Master-Decomposer has to emit a decomposition for everything it
// reads in ONE tool call. On a 31-chapter source that call exceeds the output
// cap, truncates mid-JSON, and the design session hangs (Scott's Isaiah 36-66,
// 7h38m in design_architect). The fix is to decompose a chunk at a time and
// reconcile at the end — this function decides where the chunks are.
//
// SIZE BAND — re-anchored 2026-08-12 on the OUTPUT BUDGET, not on a proven input size.
//
// The original band was anchored on the one run proven end-to-end:
// `Isaiah_36_39_CHUNK1_Historical_Bridge.md`, 94,013 chars in → 55,079 chars of
// decomposition out, 20 units, approved. That run is still real — but it anchored on a
// SINGLE source's density, and density is exactly what varies. Measured across all
// prod carves, output runs 595–740 tokens per 1k source chars
// (scripts/measure_chunk_output_headroom.js). The proven 94k run sits far below that
// band because that particular source was unusually sparse; a dense 94k chunk at
// 740 tok/1k would emit ~70k tokens.
//
// The binding constraint is the decompose call's max_tokens — now 64,000 (streamed;
// see lib/decompose-runner.js). At the WORST measured density that budget covers
// ~86k chars, so the old CHUNK_MAX of 120,000 could hand the model a chunk it
// physically could not finish, failing as 'truncated'.
//
// AUDIT: these three numbers and the runner's max_tokens are ONE system — raising a
// chunk size without raising max_tokens (or vice versa) is how output truncation comes
// back. CHUNK_TARGET must stay below CHUNK_MAX or the aim exceeds the hard cap.
// Re-run scripts/measure_chunk_output_headroom.js before touching any of them.
const CHUNK_TARGET = 75000;  // aim here (~55k tokens at worst-case density)
const CHUNK_MIN = 40000;     // below this, merge into a neighbour
const CHUNK_MAX = 85000;     // hard cap: ~63k tokens at worst-case density, under the 64k budget

// Snap a candidate cut back to the nearest paragraph break within a window, so
// a size-driven cut still lands somewhere clean. Returns the original index when
// nothing better is nearby.
function snapToParagraph(text, index, window = 5000) {
  const floor = Math.max(0, index - window);
  const idx = text.lastIndexOf('\n\n', index);
  return idx > floor ? idx : index;
}

// Split [start,end) into ~CHUNK_TARGET-sized pieces on paragraph breaks.
// Used for a headingless source AND for one oversized heading section.
// AUDIT: `max` MUST be threaded in, not read from the module constant. A caller
// passing a smaller band (tests, or a future per-model cap) would otherwise be
// silently ignored and get one oversized chunk back.
function splitBySize(text, start, end, target, max) {
  const out = [];
  let cursor = start;
  while (end - cursor > max) {
    const raw = cursor + target;
    let cut = snapToParagraph(text, raw);
    // AUDIT: snapToParagraph can return <= cursor when a single paragraph is
    // longer than the window (minified text, one giant line). Fall back to the
    // raw offset so the loop always advances — an infinite loop here would hang
    // the design turn, which is the exact failure we're fixing.
    if (cut <= cursor) cut = raw;
    out.push({ start: cursor, end: cut });
    cursor = cut;
  }
  if (cursor < end) out.push({ start: cursor, end });
  return out;
}

/**
 * Decide how to split `text` into decompose chunks.
 *
 * Returns `[{ start, end, label }]` — always at least one entry. `label` is the
 * heading that opens the chunk (for the "decomposing chunk 2 of 3: X" line and
 * for the reconcile turn's context), or null when the chunk doesn't start on a
 * heading.
 *
 * A source at or under CHUNK_MAX plans to a SINGLE chunk — that's what keeps
 * the current behaviour byte-identical for the 62-of-63 prod sources under
 * 100k chars. Only oversized sources take the new multi-chunk path.
 */
function planChunks(text, opts = {}) {
  const src = typeof text === 'string' ? text : '';
  const target = Number.isFinite(opts.target) && opts.target > 0 ? opts.target : CHUNK_TARGET;
  const max = Number.isFinite(opts.max) && opts.max > 0 ? opts.max : CHUNK_MAX;
  const min = Number.isFinite(opts.min) && opts.min > 0 ? opts.min : CHUNK_MIN;

  if (!src.length) return [{ start: 0, end: 0, label: null }];

  const headings = findHeadings(src);
  const labelAt = (offset) => {
    const h = headings.find((x) => x.index === offset);
    return h ? shortLabel('#'.repeat(h.level) + ' ' + h.title) : null;
  };

  // Single chunk — the common case. Identical to today's one-shot decompose.
  if (src.length <= max) {
    return [{ start: 0, end: src.length, label: labelAt(0) }];
  }

  // No headings → pure size windows.
  if (!headings.length) {
    return splitBySize(src, 0, src.length, target, max).map((c) => ({ ...c, label: null }));
  }

  // Heading sections: [heading_i.index, heading_{i+1}.index). Any preamble
  // before the first heading becomes its own leading section.
  const bounds = [];
  if (headings[0].index > 0) bounds.push(0);
  for (const h of headings) bounds.push(h.index);
  bounds.push(src.length);

  const sections = [];
  for (let i = 0; i < bounds.length - 1; i += 1) {
    const s = bounds[i];
    const e = bounds[i + 1];
    if (e <= s) continue;
    // An oversized single section (the two-headings-per-200k case) is split
    // internally on paragraphs — otherwise one chunk would blow the cap alone.
    if (e - s > max) sections.push(...splitBySize(src, s, e, target, max));
    else sections.push({ start: s, end: e });
  }

  // Greedily merge consecutive sections toward the target (the
  // heading-per-verse case, where every section is tiny).
  const chunks = [];
  let cur = null;
  for (const sec of sections) {
    if (!cur) { cur = { start: sec.start, end: sec.end }; continue; }
    const merged = sec.end - cur.start;
    // Close the chunk when it's already big enough, or when adding this section
    // would push it past max.
    if (cur.end - cur.start >= target || merged > max) {
      chunks.push(cur);
      cur = { start: sec.start, end: sec.end };
    } else {
      cur.end = sec.end;
    }
  }
  if (cur) chunks.push(cur);

  // A runt tail gets folded into the previous chunk when there's room — a
  // 3k-char final chunk isn't worth its own forced model call.
  if (chunks.length > 1) {
    const last = chunks[chunks.length - 1];
    const prev = chunks[chunks.length - 2];
    if (last.end - last.start < min && last.end - prev.start <= max) {
      prev.end = last.end;
      chunks.pop();
    }
  }

  return chunks.map((c) => ({ ...c, label: labelAt(c.start) }));
}

module.exports = {
  truncateSourceAtBoundary,
  truncationNotice,
  planChunks,
  CHUNK_TARGET,
  CHUNK_MIN,
  CHUNK_MAX,
};
