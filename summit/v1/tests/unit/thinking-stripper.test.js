// Unit tests for the streaming <thinking>...</thinking> stripper.
// Run: node --test tests/unit/thinking-stripper.test.js
//
// Pure-function tests (no server, no network). The stripper is the load-bearing
// backstop that keeps the model's out-loud planning from reaching a learner:
// every learner-facing token in /api/chat flows through it (server.js stream
// loop). A bug here corrupts EVERY message, so these pin the boundary cases —
// especially tags split across streaming deltas.
//
// Contract: feed the model's text deltas via push(); concatenating every push()
// return + the final flush() return yields the learner-visible text with all
// <thinking>...</thinking> ranges removed. Text outside the tags is verbatim.

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeThinkingStripper, partialTagSuffixLen } = require('../../lib/thinking-stripper');

// Helper: run a delta sequence through a fresh stripper, return the full visible
// output (all push returns concatenated + flush).
function run(deltas) {
  const s = makeThinkingStripper();
  let out = '';
  for (const d of deltas) out += s.push(d);
  out += s.flush();
  return out;
}

// T1 — plain text, no tags → verbatim.
// Counter-example: a stripper that swallows or mangles ordinary text.
test('T1: plain text passes through verbatim', () => {
  assert.equal(run(['Hey — welcome. I\'m Summit.']), 'Hey — welcome. I\'m Summit.');
});

// T2 — leading thinking block is removed.
// Counter-example: no-op stripper leaves the tags + reasoning in the output.
test('T2: leading <thinking> block stripped', () => {
  assert.equal(
    run(['<thinking>this is a genuine first hello, orient to the project</thinking>Hey — welcome.']),
    'Hey — welcome.',
  );
});

// T3 — the actual failure mode: tags split ACROSS deltas.
// Counter-example: a naive per-delta indexOf() that never sees a whole tag.
test('T3: open + close tags split across deltas', () => {
  assert.equal(run(['<think', 'ing>plan the opening</thi', 'nking>hello there']), 'hello there');
});

// T4 — a "<thi" that turns out NOT to be a tag must be emitted, not eaten.
// Counter-example: a stripper that holds the partial prefix forever / drops it.
test('T4: false partial-open is flushed as normal text', () => {
  assert.equal(run(['a<thi', 'nk oops']), 'a<think oops');
});

// T5 — text on both sides of a mid-message thinking block.
test('T5: text before and after a thinking block', () => {
  assert.equal(run(['hi <thinking>x</thinking>there']), 'hi there');
});

// T6 — multiple thinking blocks in one response.
test('T6: multiple thinking blocks stripped', () => {
  assert.equal(
    run(['<thinking>a</thinking>answer<thinking>b</thinking> tail']),
    'answer tail',
  );
});

// T7 — model opens <thinking> but never closes (malformed turn).
// D3 decision: emit the buffered text as FALLBACK, never a blank message.
// Counter-example: returning '' → learner sees nothing.
test('T7: unclosed <thinking> emits buffer as fallback (not blank)', () => {
  assert.equal(run(['<thinking>never closes and is the whole reply']), 'never closes and is the whole reply');
});

// T8 — real text, then an unclosed thinking block: both surface.
test('T8: text then unclosed thinking → both emitted', () => {
  assert.equal(run(['ok ', '<thinking>oops no close']), 'ok oops no close');
});

// T9 — close tag split across deltas (the inThinking-side boundary).
test('T9: close tag split across deltas', () => {
  assert.equal(run(['<thinking>plan</thi', 'nking>done']), 'done');
});

// T10 — streaming ordering: text before the tag must be emitted PROMPTLY on the
// same push (not held until flush) so the learner keeps live typing. Only the
// partial-open suffix may be held.
test('T10: text before an unopened tag is emitted on its own push', () => {
  const s = makeThinkingStripper();
  assert.equal(s.push('hello world'), 'hello world'); // no tag, no partial → all out now
});

// T11 — a trailing partial-open at true end-of-stream is flushed (it was never a tag).
test('T11: trailing partial-open char flushed at stream end', () => {
  assert.equal(run(['hello<']), 'hello<');
});

// T12 — partialTagSuffixLen: longest suffix of s that is a proper prefix of tag.
test('T12: partialTagSuffixLen finds boundary partials', () => {
  assert.equal(partialTagSuffixLen('foo<thi', '<thinking>'), 4);   // "<thi"
  assert.equal(partialTagSuffixLen('foo<', '<thinking>'), 1);      // "<"
  assert.equal(partialTagSuffixLen('foobar', '<thinking>'), 0);    // none
  assert.equal(partialTagSuffixLen('a</thin', '</thinking>'), 6);  // "</thin"
  // A FULL tag is not a "partial" (proper prefix only, length < tag).
  assert.equal(partialTagSuffixLen('<thinking>', '<thinking>'), 0);
});
