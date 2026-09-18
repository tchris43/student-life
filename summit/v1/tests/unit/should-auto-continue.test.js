// @covers L9 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for client-side auto-continue logic.
// Run: node --test tests/unit/
//
// These tests pin down the behavior of the predictive formula and the
// continuation-state builder. They run as pure-function tests (no server,
// no browser, no network).

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  shouldAutoContinue,
  buildContinuationState,
} = require('../../public/auto-continue');

// Test D — Tipover race.
// The formula must budget for the worst-case response size (max_tokens × 4).
// If existing + new + max_response would overflow the cap, auto-continue
// BEFORE sending — never after.
test('D: tipover — auto-continues when existing + new + max_response would overflow', () => {
  const cap = 600000;
  const maxResponse = 16384; // max_tokens (4096) × 4
  // Set existing so that existing + newLen + maxResponse > cap by a small margin
  const existingChars = 584000;
  const conversationHistory = [
    { role: 'user', content: 'a'.repeat(existingChars) },
  ];

  const result = shouldAutoContinue({
    conversationHistory,
    newUserMessage: 'x'.repeat(100),
    serverSideContextChars: 0,
    serverCapChars: cap,
    maxResponseChars: maxResponse,
  });

  // 584000 + 100 + 16384 + 0 = 600484 > 600000 → must auto-continue
  assert.strictEqual(
    result,
    true,
    'expected auto-continue: existing(584k) + new(100) + max_response(16384) > cap(600k)',
  );
});

// Test E — Upload-aware cap.
// server_side_context_chars is the upload + system prompt size the server
// reports back. The client's predictive check must include it; uploads eat
// into the same cap conversation text does.
test('E: upload-aware — auto-continues when large server context pushes total over cap', () => {
  const cap = 600000;
  const maxResponse = 16384;
  const serverContext = 500000; // big upload
  const existingChars = 100000;

  const conversationHistory = [
    { role: 'user', content: 'a'.repeat(existingChars) },
  ];

  const result = shouldAutoContinue({
    conversationHistory,
    newUserMessage: 'x'.repeat(100),
    serverSideContextChars: serverContext,
    serverCapChars: cap,
    maxResponseChars: maxResponse,
  });

  // 100000 + 100 + 16384 + 500000 = 616484 > 600000 → must auto-continue
  assert.strictEqual(
    result,
    true,
    'large server context should push combined total over the cap',
  );
});

// Test E2 — Upload alone triggers (isolation test).
// Proves uploads are accounted for independently of conversation size —
// even a tiny conversation + big upload should trigger auto-continue.
test('E2: upload-aware — big upload alone triggers with tiny conversation', () => {
  const cap = 600000;
  const maxResponse = 16384;
  const serverContext = 590000; // upload nearly fills cap
  const existingChars = 100;    // trivial conversation

  const conversationHistory = [
    { role: 'user', content: 'a'.repeat(existingChars) },
  ];

  const result = shouldAutoContinue({
    conversationHistory,
    newUserMessage: 'x'.repeat(50),
    serverSideContextChars: serverContext,
    serverCapChars: cap,
    maxResponseChars: maxResponse,
  });

  // 100 + 50 + 16384 + 590000 = 606534 > 600000 → must auto-continue
  assert.strictEqual(
    result,
    true,
    'upload alone should trigger: tiny conversation + big upload still overflows',
  );
});

// Test E3 — Negative case: everything small, no auto-continue.
// Proves we don't over-trigger — normal conversations with small uploads
// should proceed without interruption.
test('E3: upload-aware — does NOT auto-continue when everything is small', () => {
  const cap = 600000;
  const maxResponse = 16384;
  const serverContext = 10000;
  const existingChars = 100000;

  const conversationHistory = [
    { role: 'user', content: 'a'.repeat(existingChars) },
  ];

  const result = shouldAutoContinue({
    conversationHistory,
    newUserMessage: 'x'.repeat(100),
    serverSideContextChars: serverContext,
    serverCapChars: cap,
    maxResponseChars: maxResponse,
  });

  // 100000 + 100 + 16384 + 10000 = 126484 < 600000 → no auto-continue
  assert.strictEqual(result, false);
});

// Test F1 — First message in a fresh session.
// Proves the formula behaves normally when conversationHistory is empty.
// Catches any bug where len(0) produces unexpected values.
test('F1: first message — empty history with small message does not trigger', () => {
  const result = shouldAutoContinue({
    conversationHistory: [],
    newUserMessage: 'hello',
    serverSideContextChars: 0,
    serverCapChars: 600000,
    maxResponseChars: 16384,
  });

  // 0 + 5 + 16384 + 0 = 16389 < 600000 → no auto-continue
  assert.strictEqual(
    result,
    false,
    'fresh session with a normal-size message should not trigger auto-continue',
  );
});

// Test G — buildContinuationState structural shape.
// When the summary is present, the new history must be exactly 2 entries:
// a user message prefixed with [CONTINUATION containing the summary, and
// an assistant acknowledgment. No warning.
test('G: buildContinuationState — summary present produces 2-entry history with continuation prefix', () => {
  const summary = 'TOPIC: caching\nCEILING: shallow\nCURRENT THREAD: fixing caps';
  const state = buildContinuationState({ summaryText: summary });

  assert.strictEqual(state.newHistory.length, 2, 'should produce exactly 2 messages');
  assert.strictEqual(state.newHistory[0].role, 'user');
  assert.ok(
    state.newHistory[0].content.startsWith('[CONTINUATION'),
    'first message should start with [CONTINUATION prefix',
  );
  assert.ok(
    state.newHistory[0].content.includes(summary),
    'summary text should be embedded in the continuation prompt',
  );
  assert.strictEqual(state.newHistory[1].role, 'assistant');
  assert.strictEqual(state.warning, null, 'no warning when summary is present');
});

// Test I — Continue-summary failure fallback.
// When the summary call failed (empty/null summaryText), the client must
// NOT silently swallow the failure. It must surface a warning to the user
// so they know context was lost — and not inject a malformed continuation.
test('I: buildContinuationState — empty summary produces fresh start + warning', () => {
  const state = buildContinuationState({ summaryText: '' });

  assert.strictEqual(
    state.newHistory.length,
    0,
    'no continuation injection when summary is empty',
  );
  assert.ok(
    state.warning !== null && state.warning.length > 0,
    'must surface a warning to the user',
  );
});

test('I2: buildContinuationState — null summary treated same as empty', () => {
  const state = buildContinuationState({ summaryText: null });

  assert.strictEqual(state.newHistory.length, 0);
  assert.ok(state.warning !== null);
});

// Test I3 — Whitespace-only summary treated as empty.
// Bug found during pre-debugging walkthrough 2026-04-22: `!summaryText` was
// true only for null/'', so a summary like '  \n  ' would inject a blank
// [CONTINUATION prefix into the conversation and Claude would re-introduce
// itself despite the instructions. Fix: also reject !summaryText.trim().
test('I3: buildContinuationState — whitespace-only summary treated as empty', () => {
  const state = buildContinuationState({ summaryText: '   \n  ' });

  assert.strictEqual(state.newHistory.length, 0);
  assert.ok(state.warning !== null && state.warning.length > 0);
});

// Test J — Boundary off-by-one check.
// Chars are an approximation of tokens; we want to fire EARLY, not late.
// The comparison is >= (at the cap = trigger), not > (past the cap = trigger).
test('J: boundary — at cap exactly, shouldAutoContinue returns true (>= comparison)', () => {
  const cap = 600000;
  const conversationHistory = [{ role: 'user', content: 'a'.repeat(cap) }];

  const result = shouldAutoContinue({
    conversationHistory,
    newUserMessage: '',
    serverSideContextChars: 0,
    serverCapChars: cap,
    maxResponseChars: 0,
  });

  assert.strictEqual(
    result,
    true,
    'at cap exactly: should auto-continue (>= comparison, not >)',
  );
});

test('J2: boundary — at cap-1 with no other charges, shouldAutoContinue returns false', () => {
  const cap = 600000;
  const conversationHistory = [{ role: 'user', content: 'a'.repeat(cap - 1) }];

  const result = shouldAutoContinue({
    conversationHistory,
    newUserMessage: '',
    serverSideContextChars: 0,
    serverCapChars: cap,
    maxResponseChars: 0,
  });

  assert.strictEqual(result, false);
});
