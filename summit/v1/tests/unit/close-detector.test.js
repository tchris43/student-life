// Unit tests for the close-detector safety-net (todo #121 W6).
//
// The load-bearing boundary here is FALSE-POSITIVE PREVENTION: arming a close
// on a non-close turn ends a live tutoring session, which is worse than the bug
// being fixed. shouldArmClose is the deterministic 3-gate that guards it, and
// detectClose must fail CLOSED on every error / wrong shape. Both are pinned
// below with explicit counter-examples.
//
// Run: node --test tests/unit/close-detector.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  detectClose,
  shouldArmClose,
  extractToolInput,
  normalizeForContainment,
  contentWordOverlap,
  CLOSE_DETECTOR_TOOL,
  MIN_PROBLEM_CHARS,
} = require('../../lib/close-detector.js');

// A realistic closing transfer problem (> MIN_PROBLEM_CHARS).
const CLOSE_TURN =
  "Here's your test: your Jamba Juice's new smoothie line is the best seller but you're making less money than last month. Tell me exactly which numbers you'd pull to prove whether it's actually profitable.";
const POSED_PROBLEM =
  "Tell me exactly which numbers you'd pull to prove whether it's actually profitable.";

// Build an Anthropic-shaped tool_use response for a given verdict input.
function toolResponse(input) {
  return {
    content: [{ type: 'tool_use', name: CLOSE_DETECTOR_TOOL.name, input }],
    stop_reason: 'tool_use',
  };
}

// =====================================================================
// detectClose — must FAIL CLOSED (ran:false) on every non-happy path
// =====================================================================

test('detectClose: yes/high verdict is parsed through', async () => {
  const fake = async () => toolResponse({
    is_closing_transfer_problem: true,
    application_problem: POSED_PROBLEM,
    confidence: 'high',
  });
  const v = await detectClose({ callModelWithTool: fake, turnText: CLOSE_TURN });
  assert.equal(v.ran, true);
  assert.equal(v.isClose, true);
  assert.equal(v.confidence, 'high');
  assert.equal(v.applicationProblem, POSED_PROBLEM);
  // Counter-example: if detectClose ignored is_closing_transfer_problem and
  // hardcoded true/false, one of these fields would be wrong.
});

test('detectClose: empty turn text does not call the model (ran:false)', async () => {
  let called = false;
  const fake = async () => { called = true; return toolResponse({}); };
  const v = await detectClose({ callModelWithTool: fake, turnText: '   ' });
  assert.equal(v.ran, false);
  assert.equal(called, false);
  // Counter-example: dropping the empty-turnText guard would set called=true.
});

test('detectClose: a thrown model error fails closed (ran:false), never throws', async () => {
  const fake = async () => { throw new Error('anthropic 529 overloaded'); };
  const v = await detectClose({ callModelWithTool: fake, turnText: CLOSE_TURN });
  assert.equal(v.ran, false);
  assert.equal(v.isClose, false);
  // Counter-example: a missing try/catch would reject the promise instead.
});

test('detectClose: wrong tool shape (e.g. gameplan mock) fails closed', async () => {
  // Simulates the TEST_MOCK gameplan fallback: same tool name, gameplan input.
  const fake = async () => toolResponse({ schema_version: '2.2.0', topic: 'x' });
  const v = await detectClose({ callModelWithTool: fake, turnText: CLOSE_TURN });
  assert.equal(v.ran, true); // it ran, but the verdict is a safe "no"
  assert.equal(v.isClose, false);
  // Counter-example: reading input.is_closing_transfer_problem loosely (truthy
  // coercion of a missing field) must not flip this to true.
});

test('detectClose: missing callModelWithTool dep fails closed', async () => {
  const v = await detectClose({ turnText: CLOSE_TURN });
  assert.equal(v.ran, false);
});

// =====================================================================
// shouldArmClose — the 3 gates (yes + high + contained real problem)
// =====================================================================

test('shouldArmClose: yes + high + problem contained → arms', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  assert.equal(shouldArmClose(v, CLOSE_TURN), true);
});

test('shouldArmClose: NOT close → never arms (gate 1)', () => {
  const v = { isClose: false, confidence: 'high', applicationProblem: POSED_PROBLEM };
  assert.equal(shouldArmClose(v, CLOSE_TURN), false);
});

test('shouldArmClose: medium/low confidence → never arms (gate 2)', () => {
  for (const c of ['medium', 'low', undefined]) {
    const v = { isClose: true, confidence: c, applicationProblem: POSED_PROBLEM };
    assert.equal(shouldArmClose(v, CLOSE_TURN), false, `confidence=${c}`);
  }
  // Counter-example: lowering gate 2 to accept 'medium' would flip the first case.
});

test('shouldArmClose: hallucinated problem not in the turn → never arms (gate 3)', () => {
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'Compute the eigenvalues of the covariance matrix.', // never posed
  };
  assert.equal(shouldArmClose(v, CLOSE_TURN), false);
  // This is the hallucination guard: the classifier claimed a close but the
  // "problem" it quoted does not appear in A3's visible turn.
});

test('shouldArmClose: too-short "problem" → never arms (gate 3 length floor)', () => {
  const shortTurn = 'And? Go.';
  const v = { isClose: true, confidence: 'high', applicationProblem: 'Go.' };
  assert.equal(shouldArmClose(v, shortTurn), false);
});

test('shouldArmClose: containment tolerates whitespace reflow + case', () => {
  const turn = 'Line one.\n\n  Tell me   EXACTLY which numbers you would pull.\nLine three.';
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'tell me exactly which numbers you would pull.',
  };
  assert.equal(shouldArmClose(v, turn), true);
});

test('shouldArmClose: markdown-reformatted quote (dropped **/*) still arms (gate 3 relaxed)', () => {
  const turn = "That's the session. **It's 2008.** You're the *chief economist* at a regional bank — walk me through the call you'd make.";
  const v = {
    isClose: true,
    confidence: 'high',
    // same words, but the model dropped the ** and * when quoting
    applicationProblem: "It's 2008. You're the chief economist at a regional bank — walk me through the call you'd make.",
  };
  assert.equal(shouldArmClose(v, turn), true);
  // Counter-example: the old exact-substring gate 3 returned false here (the **
  // broke the match) — that was the ~4/32 recall loss the relaxation fixes.
});

test('shouldArmClose: reworded quote with same content words arms via overlap', () => {
  const turn = 'Here is your finish line. Tell me which numbers you would pull to prove the smoothie line is actually profitable this month.';
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'which numbers would you pull to prove the smoothie line is profitable this month',
  };
  assert.equal(shouldArmClose(v, turn), true);
});

test('shouldArmClose: low content-word overlap (hallucination) STILL blocked', () => {
  const turn = 'Here is your finish line. Tell me which numbers prove the smoothie line is profitable.';
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'Derive the Schwarzschild radius from the Einstein field equations for a rotating black hole.',
  };
  assert.equal(shouldArmClose(v, turn), false);
  // The relaxation must NOT open a hole: a problem about different subject matter
  // shares almost no content words with the turn, so overlap stays well below 0.8.
});

test('contentWordOverlap: full overlap ~1, disjoint 0', () => {
  assert.ok(contentWordOverlap('alpha beta gamma delta', 'alpha beta gamma') >= 0.99);
  assert.equal(contentWordOverlap('alpha beta gamma', 'zzzz yyyy xxxx'), 0);
});

// =====================================================================
// helpers
// =====================================================================

test('normalizeForContainment collapses whitespace + lowercases', () => {
  assert.equal(normalizeForContainment('  A\n\tB   c '), 'a b c');
  assert.equal(normalizeForContainment(null), '');
});

test('extractToolInput returns null for a text-only response', () => {
  assert.equal(extractToolInput({ content: [{ type: 'text', text: 'hi' }] }, CLOSE_DETECTOR_TOOL.name), null);
  assert.equal(extractToolInput(null, CLOSE_DETECTOR_TOOL.name), null);
});

test('MIN_PROBLEM_CHARS is a sane floor', () => {
  assert.ok(MIN_PROBLEM_CHARS >= 10);
});
