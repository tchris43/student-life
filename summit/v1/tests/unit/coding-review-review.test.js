// Coding review — writing the move-by-move review (batch 2026-11-27 item 4/4b, built 2026-12-01).
// @covers L50
//
// The model labels the moves and writes the "why"; code owns every fact. These tests use a
// FAKE model (no paid call) and the made-up roster recording that starts from a starter file.
// Rules under test come from docs/handoff/coding-review-prompt-draft.md "What code does
// with the output" (Taylor approved the prompt wording 2026-11-27 18:26 / 18:30).
// Each test names the change that would make it fail.
// Run: node --test tests/unit/coding-review-review.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { readRecording, candidateCodeMoves } = require('../../lib/coding-review/index.js');
const { writeReview, CODE_KINDS, EMIT_CODE_REVIEW_TOOL } = require('../../lib/coding-review/review.js');

const FIX = path.join(__dirname, '..', 'fixtures', 'code-recording', 'roster');
const recording = readRecording(fs.readFileSync(path.join(FIX, 'roster.recording.jsonl.gz')));
const moves = candidateCodeMoves(recording, 'roster.py');
const PROBLEM = 'Write a team roster app. Jersey numbers are 0 to 99. A blank name is refused.';
const PROMPT = fs.readFileSync(path.join(__dirname, '..', '..', 'prompts', 'agent_code_review.md'), 'utf8');

// A fake model: returns each answer in turn and records what it was sent.
function fakeModel(...answers) {
  const calls = [];
  const fn = async (system, messages, tool, opts) => {
    calls.push({ system, messages, tool, opts });
    const input = answers[Math.min(calls.length - 1, answers.length - 1)];
    return { content: [{ type: 'tool_use', name: tool.name, input }] };
  };
  fn.calls = calls;
  return fn;
}
const good = () => ({
  moves: moves.map((m, i) => ({ id: m.id, kind: i === 0 ? 'outlined' : 'built_up', what: `step ${i}`, why: '', matters: i === 1 })),
  went_well: [{ text: 'Each function was filled in one at a time.', moves: [moves[0].id] }],
  do_better: [{ text: 'Try writing the range rule before the body next time.', moves: [moves[moves.length - 1].id] }],
  not_handled: [],
});
const run = (model) => writeReview({ problem: PROBLEM, recording, fileName: 'roster.py', moves, sessionId: 's1' }, { callModelWithTool: model });

test('the fixture gives several moves to review', () => {
  assert.ok(moves.length >= 5, String(moves.length));
});

// Counter-example: rewrite the approved prompt in code, or send the problem/code as instructions.
test('the model gets the approved prompt word for word, the problem and moves as tagged data, and the eight kinds', async () => {
  const model = fakeModel(good());
  await run(model);
  assert.strictEqual(model.calls.length, 1);
  const { system, messages, tool } = model.calls[0];
  assert.strictEqual(system, PROMPT);
  const user = messages[0].content;
  assert.match(user, /<problem>\n[\s\S]*Jersey numbers are 0 to 99[\s\S]*\n<\/problem>/);
  assert.match(user, /<moves>[\s\S]*<\/moves>/);
  for (const m of moves) assert.ok(user.includes(`id="${m.id}"`) && user.includes(`moment="${m.at}"`), m.id);
  assert.deepStrictEqual(Object.keys(CODE_KINDS), ['outlined', 'built_up', 'chose_structure', 'rewrote', 'revised', 'edge_case', 'checked', 'tidied']);
  for (const k of Object.keys(CODE_KINDS)) assert.ok(user.includes(k), k);
  assert.strictEqual(tool, EMIT_CODE_REVIEW_TOOL);
  assert.deepStrictEqual(tool.input_schema.properties.moves.items.properties.kind.enum, Object.keys(CODE_KINDS));
});

// Counter-example: take the model's code or moment, or let it drop or add moves.
test('every move keeps its real code and moment; an invented id is dropped; an unlabeled move gets the plain default', async () => {
  const out = good();
  out.moves = out.moves.slice(1); // m1 left unlabeled
  out.moves.push({ id: 'm99', kind: 'rewrote', what: 'made up', why: '', matters: false });
  out.moves[0].before = 'FAKE CODE';
  const review = await run(fakeModel(out));
  assert.deepStrictEqual(review.moves.map((m) => m.id), moves.map((m) => m.id));
  assert.strictEqual(review.moves[0].kind, 'built_up', 'the unlabeled move gets the neutral default');
  assert.strictEqual(review.moves[0].what, '');
  review.moves.forEach((m, i) => {
    assert.strictEqual(m.before, moves[i].before);
    assert.strictEqual(m.after, moves[i].after);
    assert.strictEqual(m.at, moves[i].at);
  });
});

// Counter-example: keep Scott's weights → a "standing" number reaches the student.
test('no numbers for the student: no standing, score or forecast anywhere in the review', async () => {
  const review = await run(fakeModel(good()));
  const json = JSON.stringify(review);
  for (const k of ['standing', 'score', 'forecast', 'percent']) assert.ok(!json.includes(`"${k}"`), k);
});

// Counter-example: trust "matters" on every move → more than three key moments.
test('at most three key moments, and an unknown kind falls back to the default', async () => {
  const out = good();
  out.moves.forEach((m) => { m.matters = true; });
  out.moves[2].kind = 'genius_move';
  const review = await run(fakeModel(out));
  assert.strictEqual(review.keyMoments.length, Math.min(3, moves.length));
  assert.strictEqual(review.moves[2].kind, 'built_up');
});

// Counter-example: point at a move that does not exist.
test('went well / do better keep only real move ids; not handled is cut to three', async () => {
  const out = good();
  out.went_well[0].moves = [moves[0].id, 'm42'];
  out.not_handled = ['a', 'b', 'c', 'd'];
  const review = await run(fakeModel(out));
  assert.deepStrictEqual(review.went_well[0].moves, [moves[0].id]);
  assert.strictEqual(review.not_handled.length, 3);
});

// Counter-example: show a made-up moment (Taylor: rejected, never clamped).
test('a made-up [moment m:ss] is retried once; a real one is kept with its code', async () => {
  const bad = good(); bad.moves[1].why = 'maybe this came from [moment 59:00]?';
  const fixed = good(); fixed.moves[1].why = 'compare it with [moment 0:30] — does it look that way to you?';
  const model = fakeModel(bad, fixed);
  const review = await run(model);
  assert.strictEqual(model.calls.length, 2);
  const parts = review.moves[1].whyParts;
  assert.ok(parts.some((p) => p.kind === 'snapshot' && p.moment === '0:30' && typeof p.code === 'string'));
});

test('a made-up moment twice in a row fails loudly instead of showing it', async () => {
  const bad = good(); bad.moves[1].why = 'see [moment 59:00]';
  await assert.rejects(run(fakeModel(bad, bad)), /moment/);
});

// Counter-example: let "that's correct" or "this has a bug" through (Taylor: never says whether it works).
test('saying whether the code works is retried once, then fails loudly; the text is never edited', async () => {
  const bad = good(); bad.do_better[0].text = 'The range check has a bug.';
  const model = fakeModel(bad, good());
  const review = await run(model);
  assert.strictEqual(model.calls.length, 2);
  assert.ok(!JSON.stringify(review).toLowerCase().includes('bug'));
  const worse = good(); worse.went_well[0].text = 'This version is correct.';
  await assert.rejects(run(fakeModel(worse, worse)), /whether the code works/);
});

// Counter-example: no tool call → store an empty review.
test('no review in the model answer throws', async () => {
  const model = async () => ({ content: [{ type: 'text', text: 'hi' }] });
  await assert.rejects(writeReview({ problem: PROBLEM, recording, fileName: 'roster.py', moves, sessionId: 's1' }, { callModelWithTool: model }), /no review/);
});

// Counter-example: match bare "pass" → every review of a starter full of `pass` lines retries and fails.
test('naming Python\'s pass placeholder is not saying whether the code works', async () => {
  const out = good(); out.moves[0].what = 'Replaced the pass placeholder in add_player.';
  const model = fakeModel(out);
  await run(model);
  assert.strictEqual(model.calls.length, 1);
});

// 2026-12-01 staging walk: the review failed on the word "correct" and the failure note did not
// say WHERE, so nobody could tell a real verdict from a harmless use. Counter-example: keep the
// bare word in the error.
test('a refusal names the sentence that said it, so a harmless use can be told from a verdict', async () => {
  const bad = good(); bad.went_well[0].text = 'You wrote the plan in the correct order before the body.';
  await assert.rejects(run(fakeModel(bad, bad)), /You wrote the plan in the correct order/);
});

// Taylor 2026-12-01 (staging walk): the review wrote that a 2-minute pause was "probably reading
// the test output". His rule: pauses are facts with times, nothing more. Code check, no prompt change.
// Counter-example: ban "probably"/"maybe" outright → every approved suggestion ("maybe the first
// version was hard to extend") is refused; or skip the check → the guess about the student ships.
test('a guess about what the student was doing during a pause is retried once, then fails loudly', async () => {
  const bad = good(); bad.moves[4].why = 'After the 2-minute pause, probably reading the test output.';
  const model = fakeModel(bad, good());
  const review = await run(model);
  assert.strictEqual(model.calls.length, 2);
  assert.ok(!JSON.stringify(review).includes('probably reading'));
  await assert.rejects(run(fakeModel(bad, bad)), /what the student was doing/);
});

test('words about the student\'s state are refused too: stuck, distracted, rushed, confused', async () => {
  for (const w of ['stuck', 'distracted', 'rushed', 'confused', 'frustrated']) {
    const bad = good(); bad.do_better[0].text = `The student seemed ${w} at move 3.`;
    await assert.rejects(run(fakeModel(bad, bad)), /what the student was doing/, w);
  }
});

test('an approved-style suggestion about the CODE, with "maybe", is not refused', async () => {
  const ok = good(); ok.moves[1].why = 'The loop was rewritten from scratch — maybe the first version was hard to extend; does the code before it look that way to you?';
  const model = fakeModel(ok);
  await run(model);
  assert.strictEqual(model.calls.length, 1);
});
