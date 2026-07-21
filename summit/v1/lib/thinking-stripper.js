'use strict';

// ✅ COLD-READ VERIFIED 2026-07-21
// Streaming stripper for <thinking>...</thinking> ranges.
//
// WHY: /api/chat streams every model text-delta straight to the learner AND into
// the stored transcript (server.js stream loop). The model was leaking its
// out-loud planning ("this is a genuine first hello, orient to the project...")
// as ordinary answer text. A server-owned prompt block now tells the model to
// wrap any planning in <thinking>...</thinking>; this helper removes that range
// from the streamed output so it never reaches the learner or the transcript.
//
// Streaming-strip (not buffer-then-strip): text OUTSIDE the tags is emitted on
// the same push() so live typing survives; only a leading planning block delays
// the first visible token until </thinking> arrives.
//
// The hard part is that tags can split across deltas ("<think" | "ing>"): while
// OUTSIDE a block we must hold back any trailing substring that could still turn
// into a "<thinking>" so we never emit half a tag as real text.

const OPEN = '<thinking>';
const CLOSE = '</thinking>';

// Longest suffix of `s` that is a PROPER prefix of `tag` (length 1..tag.length-1).
// A full tag returns 0 — that's handled by indexOf, not by holding. Used to hold
// back a partial tag sitting at a delta boundary.
function partialTagSuffixLen(s, tag) {
  const max = Math.min(s.length, tag.length - 1);
  for (let n = max; n > 0; n--) {
    if (s.slice(s.length - n) === tag.slice(0, n)) return n;
  }
  return 0;
}

// Returns { push(text)->visibleChunk, flush()->visibleChunk }.
//   push()  — feed a model text delta; returns the newly-emittable visible text.
//   flush() — call once at stream end; returns any held-back tail.
function makeThinkingStripper() {
  let carry = '';          // un-emitted text (partial tags OUTSIDE; whole block INSIDE)
  let inThinking = false;  // currently between <thinking> and </thinking>

  function push(incoming) {
    carry += incoming;
    let out = '';
    while (true) {
      if (!inThinking) {
        const i = carry.indexOf(OPEN);
        if (i >= 0) {
          out += carry.slice(0, i);              // everything before the tag is visible
          carry = carry.slice(i + OPEN.length);  // drop the tag, enter the block
          inThinking = true;
          continue;
        }
        // No full OPEN tag: emit all but a trailing partial-OPEN (might complete
        // into a real tag on the next delta).
        const hold = partialTagSuffixLen(carry, OPEN);
        out += carry.slice(0, carry.length - hold);
        carry = carry.slice(carry.length - hold);
        break;
      } else {
        const j = carry.indexOf(CLOSE);
        if (j >= 0) {
          carry = carry.slice(j + CLOSE.length);  // discard the whole thinking range
          inThinking = false;
          continue;
        }
        // Inside a block, no close yet: keep buffering (nothing emitted). We hold
        // the WHOLE block — bounded by max_tokens — so an unclosed tag can still
        // be surfaced by flush() as a fallback instead of a blank message.
        break;
      }
    }
    return out;
  }

  function flush() {
    // Unclosed <thinking> (malformed turn): emit the buffer as fallback so the
    // learner never gets nothing. Otherwise emit any held partial-tag tail.
    const leftover = carry;
    carry = '';
    inThinking = false;
    return leftover;
  }

  return { push, flush };
}

module.exports = { makeThinkingStripper, partialTagSuffixLen };
