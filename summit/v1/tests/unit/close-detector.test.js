// @covers S2 (seeded from risk_register.md — claim not yet confirmed by a human)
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
  MIN_LOOP_TURNS_FOR_CLOSE,
  countLoopTurns,
  computeLoopDepth,
  isContinuationSession,
} = require('../../lib/close-detector.js');

// Loop depth deep enough that gate 0a is satisfied — every pre-existing test
// below is about gates 1-3, so it passes this and varies only its own gate.
// (None of their turn fixtures carry a principle marker, so gate 0b abstains.)
const DEEP = { loopTurns: MIN_LOOP_TURNS_FOR_CLOSE };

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
  assert.equal(shouldArmClose(v, CLOSE_TURN, DEEP), true);
});

test('shouldArmClose: NOT close → never arms (gate 1)', () => {
  const v = { isClose: false, confidence: 'high', applicationProblem: POSED_PROBLEM };
  assert.equal(shouldArmClose(v, CLOSE_TURN, DEEP), false);
});

test('shouldArmClose: medium/low confidence → never arms (gate 2)', () => {
  for (const c of ['medium', 'low', undefined]) {
    const v = { isClose: true, confidence: c, applicationProblem: POSED_PROBLEM };
    assert.equal(shouldArmClose(v, CLOSE_TURN, DEEP), false, `confidence=${c}`);
  }
  // Counter-example: lowering gate 2 to accept 'medium' would flip the first case.
});

test('shouldArmClose: hallucinated problem not in the turn → never arms (gate 3)', () => {
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'Compute the eigenvalues of the covariance matrix.', // never posed
  };
  assert.equal(shouldArmClose(v, CLOSE_TURN, DEEP), false);
  // This is the hallucination guard: the classifier claimed a close but the
  // "problem" it quoted does not appear in A3's visible turn.
});

test('shouldArmClose: too-short "problem" → never arms (gate 3 length floor)', () => {
  const shortTurn = 'And? Go.';
  const v = { isClose: true, confidence: 'high', applicationProblem: 'Go.' };
  assert.equal(shouldArmClose(v, shortTurn, DEEP), false);
});

test('shouldArmClose: containment tolerates whitespace reflow + case', () => {
  const turn = 'Line one.\n\n  Tell me   EXACTLY which numbers you would pull.\nLine three.';
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'tell me exactly which numbers you would pull.',
  };
  assert.equal(shouldArmClose(v, turn, DEEP), true);
});

test('shouldArmClose: markdown-reformatted quote (dropped **/*) still arms (gate 3 relaxed)', () => {
  const turn = "That's the session. **It's 2008.** You're the *chief economist* at a regional bank — walk me through the call you'd make.";
  const v = {
    isClose: true,
    confidence: 'high',
    // same words, but the model dropped the ** and * when quoting
    applicationProblem: "It's 2008. You're the chief economist at a regional bank — walk me through the call you'd make.",
  };
  assert.equal(shouldArmClose(v, turn, DEEP), true);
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
  assert.equal(shouldArmClose(v, turn, DEEP), true);
});

test('shouldArmClose: low content-word overlap (hallucination) STILL blocked', () => {
  const turn = 'Here is your finish line. Tell me which numbers prove the smoothie line is profitable.';
  const v = {
    isClose: true,
    confidence: 'high',
    applicationProblem: 'Derive the Schwarzschild radius from the Einstein field equations for a rotating black hole.',
  };
  assert.equal(shouldArmClose(v, turn, DEEP), false);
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

// =====================================================================
// gate 0a — SESSION DEPTH  /  gate 0b — FINAL PRINCIPLE  (2026-09-03, e2bf08a8)
// =====================================================================
// THE INCIDENT THESE PIN: the net armed on A3's SECOND loop turn of a live Econ
// 380 session. The turn was a mid-lesson "Apply" drill posing three broken
// consumers; the classifier read it as the session-ending transfer problem at
// HIGH confidence and its quoted problem WAS genuinely in the turn — so gates 1,
// 2 and 3 all passed. The learner's next message went to A4 and the session
// closed seven minutes in. Nothing downstream of the classifier could have caught
// it, because every other gate is the same model grading its own judgment.
//
// COUNTER-EXAMPLES (what makes these real):
//   gate 0a — delete the `loopTurns` line from shouldArmClose and the depth tests
//             below fail. That deletion is exactly the pre-fix code.
//   gate 0b — delete the `marker.index < marker.total` line and the marker tests
//             below fail.
//   countLoopTurns — count `role === 'user'` instead of marker-bearing assistant
//             turns (the first cut of this fix) and the intake test fails.

// A3's real turn shape: hidden principle marker, then the identifier tag.
const withMarker = (n, total, body) => `⟦${n}/${total}⟧\n[Agent 3 — Core Loop]\n\n${body}`;

test('shouldArmClose: turn-2 session never arms, even on a perfect close (gate 0a)', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  // The e2bf08a8 shape: all three classifier-side gates pass, A3 is 2 turns in.
  assert.equal(shouldArmClose(v, CLOSE_TURN, { loopTurns: 2 }), false);
});

test('shouldArmClose: arms at the floor, refuses one below it (gate 0a boundary)', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  assert.equal(
    shouldArmClose(v, CLOSE_TURN, { loopTurns: MIN_LOOP_TURNS_FOR_CLOSE }), true,
    'at the floor it must still arm — this is a floor, not a new veto on real closes',
  );
  assert.equal(
    shouldArmClose(v, CLOSE_TURN, { loopTurns: MIN_LOOP_TURNS_FOR_CLOSE - 1 }), false,
    'one below the floor must not arm',
  );
});

test('shouldArmClose: missing / malformed depth FAILS CLOSED (gate 0a)', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  assert.equal(shouldArmClose(v, CLOSE_TURN), false, 'no opts — the pre-fix signature');
  for (const bad of [undefined, null, NaN, Infinity, '12', 10.5, -1]) {
    assert.equal(
      shouldArmClose(v, CLOSE_TURN, { loopTurns: bad }), false,
      `loopTurns=${String(bad)} must fail closed`,
    );
  }
});

test('shouldArmClose: a mid-course marker vetoes, even deep in the session (gate 0b)', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  // Scott's exact marker: principle 1 of 6. Depth is well past the floor here, so
  // ONLY gate 0b can be what refuses.
  assert.equal(shouldArmClose(v, withMarker(1, 6, CLOSE_TURN), { loopTurns: 40 }), false);
  assert.equal(shouldArmClose(v, withMarker(5, 6, CLOSE_TURN), { loopTurns: 40 }), false);
});

test('shouldArmClose: the FINAL principle still arms (gate 0b is a veto, not a wall)', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  for (const [n, total] of [[6, 6], [1, 1], [8, 8]]) {
    assert.equal(
      shouldArmClose(v, withMarker(n, total, CLOSE_TURN), { loopTurns: 40 }), true,
      `principle ${n} of ${total} is the final one and must still arm`,
    );
  }
});

test('shouldArmClose: NO marker abstains — it must not block (gate 0b fails OPEN)', () => {
  const v = { isClose: true, confidence: 'high', applicationProblem: POSED_PROBLEM };
  // 57 older / salvaged closing turns carry no marker. Vetoing on absence would
  // switch the net off for all of them — the opposite of gate 0a's posture, and
  // deliberate: absence is "no information", not "not the final principle".
  assert.equal(shouldArmClose(v, CLOSE_TURN, { loopTurns: 40 }), true);
});

// =====================================================================
// countLoopTurns — A3 loop depth, immune to intake inflation
// =====================================================================

test('countLoopTurns: counts ONLY marker-bearing assistant turns', () => {
  const history = [
    // Intake: real user turns, no marker. The first cut of this gate counted
    // these, which is what let a full-intake session clear a floor of 10 while
    // still on A3's second loop turn.
    { role: 'user', content: 'I want to learn Econ 380' },
    { role: 'assistant', content: 'What is your source material?' },
    { role: 'user', content: 'the textbook chapter' },
    { role: 'assistant', content: '[Design intake submitted via form]' },
    { role: 'user', content: 'Begin.' },
    // A3 loop turns: marked.
    { role: 'assistant', content: withMarker(1, 6, 'first principle') },
    { role: 'user', content: 'my answer' },
    { role: 'assistant', content: withMarker(1, 6, 'still first principle') },
  ];
  assert.equal(countLoopTurns(history), 2, 'two A3 turns, four intake turns ignored');
  // The live call site adds 1 for the turn being classified → depth 3, still far
  // below the floor of 9. The pre-fix user-message count would have been 4.
  assert.equal(countLoopTurns(history) + 1, 3);
});

test('countLoopTurns: a user message quoting a marker does not inflate the count', () => {
  const history = [
    { role: 'user', content: withMarker(6, 6, 'why does this say 6/6?') },
    { role: 'assistant', content: 'no marker on this one' },
  ];
  assert.equal(countLoopTurns(history), 0, 'role must be assistant');
});

test('countLoopTurns: garbage in → 0, never throws (fail-closed direction)', () => {
  for (const bad of [undefined, null, 'nope', 42, {}]) {
    assert.equal(countLoopTurns(bad), 0, String(bad));
  }
  assert.equal(countLoopTurns([null, undefined, {}, { role: 'assistant' }]), 0);
});

// =====================================================================
// computeLoopDepth — the auto-continue reset (2026-09-03)
// =====================================================================
// THE HOLE THIS CLOSES: on a context overflow the client mints a BRAND NEW
// session id and reseeds conversationHistory with two messages
// (public/index.html: `conversationHistory = []` then the continuation seed), and
// sends the server no link to the parent session. So loop depth restarted at 1 on
// exactly the longest sessions — the ones most likely to reach a close — and a
// real close in the next several turns was silently blocked by gate 0a.
//
// Taylor ruled option A (credit the marker) over carrying real depth across in the
// schema, accepting that this hands gate 0a's job to gate 0b for that window.
//
// COUNTER-EXAMPLE: make computeLoopDepth return `countLoopTurns(messages) + 1`
// unconditionally — the pre-fix behaviour, and still what the non-continuation
// tests expect — and the continuation tests below fail.

// Byte-for-byte the token public/auto-continue.js emits (CONTINUATION_PREFIX).
// If that string is ever renamed, this test is what catches the silent break.
const CONTINUATION_SEED =
  '[CONTINUATION — this session is a seamless continuation of a previous one. ' +
  'Here is the structured context from where we left off. Resume from exactly this ' +
  "point. Do NOT re-introduce yourself or re-ask what the learner is studying.]\n\n" +
  'We had built the first two principles…';

test('computeLoopDepth: a continuation is credited to the floor, not left at 1', () => {
  // Exactly the two-message state index.html builds after an overflow.
  const seeded = [
    { role: 'user', content: CONTINUATION_SEED },
    { role: 'assistant', content: "I'm with you — let's pick up right where we were. Go ahead." },
  ];
  assert.equal(countLoopTurns(seeded), 0, 'the seed carries no ⟦n/N⟧ marker at all');
  assert.equal(
    computeLoopDepth(seeded), MIN_LOOP_TURNS_FOR_CLOSE,
    'without the credit this is 1, and gate 0a would block a close for 8 more turns',
  );
});

test('computeLoopDepth: the credit is a FLOOR, never a cap', () => {
  const deep = [{ role: 'user', content: CONTINUATION_SEED }];
  for (let i = 0; i < 40; i++) {
    deep.push({ role: 'assistant', content: withMarker(3, 4, 'turn ' + i) });
    deep.push({ role: 'user', content: 'answer ' + i });
  }
  assert.equal(
    computeLoopDepth(deep), 41,
    'a long continuation keeps its real depth (40 marked turns + the current one)',
  );
});

test('computeLoopDepth: a NORMAL session gets no credit (the incident stays blocked)', () => {
  // The e2bf08a8 shape. If the credit leaked to ordinary sessions, this would
  // read 9 and the original false positive would arm all over again.
  const turn2 = [
    { role: 'user', content: 'Begin.' },
    { role: 'assistant', content: withMarker(1, 6, 'the opener') },
    { role: 'user', content: 'my guess about the dials' },
  ];
  assert.equal(computeLoopDepth(turn2), 2);
});

test('isContinuationSession: only a leading user-role token counts', () => {
  assert.equal(isContinuationSession([{ role: 'user', content: CONTINUATION_SEED }]), true);
  // Not at index 0 — the seed always is, so a later one is not our shape.
  assert.equal(isContinuationSession([
    { role: 'user', content: 'Begin.' },
    { role: 'assistant', content: 'hi' },
    { role: 'user', content: CONTINUATION_SEED },
  ]), false, 'the seed is always first');
  // Role must be user: an assistant echoing the token must not self-credit.
  assert.equal(isContinuationSession([{ role: 'assistant', content: CONTINUATION_SEED }]), false);
  // Bare token is enough — the prose after it is free to change.
  assert.equal(isContinuationSession([{ role: 'user', content: '[CONTINUATION whatever]' }]), true);
  // A near-miss must not match.
  assert.equal(isContinuationSession([{ role: 'user', content: '[CONTINUE] go on' }]), false);
  assert.equal(isContinuationSession([{ role: 'user', content: 'a [CONTINUATION mid-sentence' }]), false);
});

test('isContinuationSession: garbage in → false, never throws', () => {
  for (const bad of [undefined, null, 'nope', 42, {}, [], [null], [{ role: 'user' }]]) {
    assert.equal(isContinuationSession(bad), false, String(bad));
  }
});

// =====================================================================
// CONTRACT — the continuation token is produced in one file and read in another
// =====================================================================
// THE COUPLING: public/auto-continue.js WRITES the seed; lib/close-detector.js
// READS it to decide whether to credit loop depth. Nothing links them but a
// literal string, and a rename on the writing side would silently stop the credit
// — the net would go back to blocking real closes after an overflow, with no
// error anywhere and every other test still green.
//
// So this test does not hardcode the token: it builds the seed with the REAL
// producer and asserts the REAL consumer recognises it. Rename CONTINUATION_PREFIX
// in auto-continue.js and this fails, which is the entire point.

const { buildContinuationState } = require('../../public/auto-continue.js');

test('CONTRACT: the real continuation seed is recognised by the real detector', () => {
  const { newHistory, warning } = buildContinuationState({
    summaryText: 'We had built the first two principles; the learner was mid-way through the third.',
  });
  assert.equal(warning, null, 'a non-empty summary must produce a real seed');
  assert.equal(
    isContinuationSession(newHistory), true,
    'auto-continue.js and close-detector.js have drifted — the continuation credit is dead',
  );
  assert.equal(
    computeLoopDepth(newHistory), MIN_LOOP_TURNS_FOR_CLOSE,
    'a real seed must clear gate 0a',
  );
});

test('CONTRACT: a FAILED continuation summary is not treated as a continuation', () => {
  // buildContinuationState returns an empty history + a warning when the summary
  // call failed. That session genuinely lost its context and is starting cold, so
  // it must NOT inherit depth it no longer has.
  const { newHistory, warning } = buildContinuationState({ summaryText: '   ' });
  assert.ok(warning, 'a blank summary must warn');
  assert.deepEqual(newHistory, []);
  assert.equal(isContinuationSession(newHistory), false);
  assert.equal(computeLoopDepth(newHistory), 1, 'cold start counts as turn 1');
});
