const test = require('node:test');
const assert = require('node:assert');
const { buildClosingRead } = require('../../lib/transfer-read');

const PROBLEM = 'Write uniquePaths(grid).';
const RUBRIC = '(1) base cases (2) recurrence (3) overlapping subproblems (4) memo key (5) complexity';
const ANSWER = 'check above and left, add them up. The better memoized way would store each computation once.';

function fakeModel(items, { throws = false } = {}) {
  const calls = [];
  const fn = async (system, messages, tool, opts) => {
    calls.push({ system, messages, opts });
    if (throws) throw new Error('boom');
    return { content: [{ type: 'tool_use', input: { items } }] };
  };
  fn.calls = calls;
  return fn;
}

test('walks the rubric and keeps every verdict', async () => {
  const model = fakeModel([
    { requirement: 'base cases', verdict: 'missing', note: 'You never seeded the start cell.' },
    { requirement: 'recurrence', verdict: 'met', note: 'You added the cell above and the cell left.' },
    { requirement: 'complexity', verdict: 'missing', note: 'No time or space complexity given.' },
  ]);
  const read = await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: ANSWER, callModelWithTool: model });
  assert.strictEqual(read.items.length, 3);
  assert.strictEqual(read.items[0].verdict, 'missing');
  assert.strictEqual(read.items[1].verdict, 'met');
  // The rubric and the answer both have to reach the model, or it is guessing.
  const sent = model.calls[0].messages[0].content;
  assert.ok(sent.includes(RUBRIC) && sent.includes(ANSWER));
});

// Counter-example: this fails if an unknown verdict is ever dropped instead of
// downgraded — losing a row would quietly shorten the checklist and make a thin
// answer look more complete than it was.
test('an unrecognised verdict degrades to partial, never disappears', async () => {
  const model = fakeModel([{ requirement: 'memo key', verdict: 'excellent', note: 'n/a' }]);
  const read = await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: ANSWER, callModelWithTool: model });
  assert.strictEqual(read.items.length, 1);
  assert.strictEqual(read.items[0].verdict, 'partial');
});

test('no rubric → null (it will not improvise a standard)', async () => {
  const model = fakeModel([{ requirement: 'x', verdict: 'met', note: 'y' }]);
  assert.strictEqual(await buildClosingRead({ problem: PROBLEM, rubric: null, answer: ANSWER, callModelWithTool: model }), null);
  assert.strictEqual(model.calls.length, 0);
});

test('a blank answer needs no model call', async () => {
  const model = fakeModel([]);
  const read = await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: '   ', callModelWithTool: model });
  assert.deepStrictEqual(read, { items: [], blank: true });
  assert.strictEqual(model.calls.length, 0);
});

test('a model failure returns null, never throws', async () => {
  const model = fakeModel(null, { throws: true });
  assert.strictEqual(await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: ANSWER, callModelWithTool: model }), null);
});

test('empty items → null rather than an empty checklist', async () => {
  const model = fakeModel([]);
  assert.strictEqual(await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: ANSWER, callModelWithTool: model }), null);
});

test('notes are capped and the list is bounded', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ requirement: `r${i}`, verdict: 'met', note: 'z'.repeat(900) }));
  const read = await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: ANSWER, callModelWithTool: fakeModel(many) });
  assert.ok(read.items.length <= 8);
  assert.ok(read.items.every((i) => i.note.length <= 240));
});

test('the prompt makes silence count as missing', async () => {
  const model = fakeModel([{ requirement: 'complexity', verdict: 'missing', note: 'not stated' }]);
  await buildClosingRead({ problem: PROBLEM, rubric: RUBRIC, answer: ANSWER, callModelWithTool: model });
  assert.match(model.calls[0].system, /SILENCE IS MISSING/);
  // And it must not hand over the answer the learner failed to give.
  assert.match(model.calls[0].system, /Do NOT supply the answer they failed to give/);
});
