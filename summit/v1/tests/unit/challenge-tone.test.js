// CM-15c — the interviewer's tone rules, enforced in code (lib/probe/modes/challenge/tone.js),
// and CM-15b — the writer rewrites a failing line once and holds it until then.
//
// Run: node --test tests/unit/challenge-tone.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { lineProblem, REPEAT_LOOKBACK } = require('../../lib/probe/modes/challenge/tone.js');
const { writeLine, actionInstruction } = require('../../lib/probe/modes/challenge/writer.js');
const { STAGES } = require('../../lib/probe/modes/challenge/policy.js');

const probe = { type: 'probe' };

// ── the tone check ──────────────────────────────────────────────────────────

test('given a line with a grading word mid-interview, then it is flagged', () => {
  assert.match(lineProblem([], probe, 'Great, so what happens when the sum goes over k?'), /grades the candidate/);
  assert.equal(lineProblem([], probe, 'So what happens when the sum goes over k?'), '');
  // COUNTER-EXAMPLE: drop `great` from PRAISE and the first line passes.
});

test('given a grading word inside a slip correction or the closing line, then it is not flagged', () => {
  assert.equal(lineProblem([], { type: 'correct' }, "Small thing: the correct cost is O(n). Carry on."), '');
  assert.equal(lineProblem([], { type: 'advance', correctSlip: true }, "Small thing: that's correct as O(n). How would you test it?"), '');
  assert.equal(lineProblem([], { type: 'close' }, 'Great work today, thanks for talking it through.'), '');
  // COUNTER-EXAMPLE: check PRAISE before the slip/close exemptions and these are flagged.
});

test('given two questions in one line, then it is flagged', () => {
  assert.match(lineProblem([], probe, 'What does the window hold? And when does it shrink?'), /more than one question/);
  // COUNTER-EXAMPLE: change `> 1` to `> 2` and this passes.
});

test('given a sentence repeated from a recent interviewer turn, then it is flagged; from further back, it is not', () => {
  const line = 'Walk me through what the window holds at each step.';
  assert.match(lineProblem([line], probe, line), /repeats/);
  assert.match(lineProblem(['Walk me through what the sum does next.'], probe, 'Walk me through what the left pointer does.'), /repeats/, 'the same first five words count');
  const old = [line, 'a', 'b', 'c', 'd'];  // the repeat is 5 turns back
  assert.equal(REPEAT_LOOKBACK, 4);
  assert.equal(lineProblem(old, probe, line), '', 'only the last 4 interviewer turns are read');
  // COUNTER-EXAMPLE: read the whole history instead of the last 4 and the last case is flagged.
});

// ── the writer: one rewrite, held until it passes ────────────────────────────

function fakeModel(lines) {
  const calls = [];
  const streamModel = async (system, messages) => {
    calls.push(messages[0].content);
    const text = lines[Math.min(calls.length - 1, lines.length - 1)];
    let sent = false;
    return { read: async () => { if (sent) return null; sent = true; return { type: 'text', text }; } };
  };
  return { streamModel, calls };
}
const iv = { stage: 1, hints: 0 };
const problem = { title: 'Quiet Stretch', statement: 's', hints: ['first hint', 'second hint'] };

test('given a draft that fails the tone check, then it is rewritten once with the reason, and the rewrite is what is sent', async () => {
  const m = fakeModel(['Great, what does the window hold?', 'What does the window hold?']);
  const out = await writeLine(m.streamModel, { iv, action: probe, problem, history: [] });
  assert.equal(m.calls.length, 2);
  assert.match(m.calls[1], /FIX: Your previous draft was: "Great, what does the window hold\?"/);
  assert.equal(out.text, 'What does the window hold?');
  assert.match(out.rewritten, /grades the candidate/);
});

test('given the rewrite also fails, then the rewrite is sent anyway and the miss is recorded', async () => {
  const m = fakeModel(['Great, what now?', 'Nice, what now?']);
  const out = await writeLine(m.streamModel, { iv, action: probe, problem, history: [] });
  assert.equal(m.calls.length, 2, 'never a second rewrite');
  assert.equal(out.text, 'Nice, what now?');
  assert.ok(out.rewritten);
});

test('given a clean first draft, then it is sent as is with no rewrite', async () => {
  const m = fakeModel(['What does the window hold?']);
  const out = await writeLine(m.streamModel, { iv, action: probe, problem, history: [] });
  assert.equal(m.calls.length, 1);
  assert.equal(out.rewritten, null);
});

// ── the writer's instructions (CM-15b test names, suggested on the 1a sheet) ──

test('given correctSlip, then the instruction states the fix before the chosen move (#137, #140)', () => {
  const s = actionInstruction({ stage: 2, hints: 0 }, { type: 'advance', correctSlip: true }, problem);
  assert.ok(s.startsWith('First correct their small slip'), s);
  assert.match(s, new RegExp(STAGES[2].ask.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('given advance with answerQuestion, then the instruction answers first, then moves on (#138)', () => {
  const s = actionInstruction({ stage: 2, hints: 0 }, { type: 'advance', by: 'candidate', answerQuestion: true }, problem);
  assert.ok(s.startsWith('First answer the question they asked'), s);
  assert.match(s, /They asked to move on/);
});

test('given every action type the policy can return, then each has its own instruction', () => {
  for (const type of ['open', 'clarify', 'listen', 'probe', 'advance', 'hint', 'think_first', 'decline', 'correct', 'close']) {
    assert.notEqual(actionInstruction({ stage: 1, hints: 1 }, { type }, problem), 'Reply briefly.', type);
  }
});

test('given the first hint, then the problem\'s FIRST hint is used', () => {
  assert.match(actionInstruction({ stage: 1, hints: 1 }, { type: 'hint' }, problem), /"first hint"/);
  assert.match(actionInstruction({ stage: 1, hints: 2 }, { type: 'hint' }, problem), /"second hint"/);
  // COUNTER-EXAMPLE: index hints by iv.hints (the prototype's way) and the first hint is skipped.
});

test('the writer is never sent the candidate\'s name', async () => {
  const m = fakeModel(['What does the window hold?']);
  await writeLine(m.streamModel, { iv: { ...iv, name: 'Priya' }, action: { type: 'open' }, problem, history: [] });
  assert.ok(!/NAME|Priya/.test(m.calls[0]));
  assert.ok(!/by name/.test(actionInstruction(iv, { type: 'open' }, problem)));
});
