// CM-09b / CM-10 / CM-08 — the challenge review (lib/probe/modes/challenge/grade.js).
// The model and Jev are faked at their borders; everything code decides is real.
// Run: node --test tests/unit/challenge-grade.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Ajv = require('ajv');

const { grade, EMIT_REVIEW_TOOL, _shapeMoves, _evidenceFrom } = require('../../lib/probe/modes/challenge/grade.js');
const { checkEvidence } = require('../../lib/probe/evidence.js');

const PROBLEM = { title: 'Quiet Stretch', statement: 's', constraints: [], approaches: [{ name: 'sliding window', rung: 'tight' }], optimal: { time: 'O(n)' }, key_insight: 'monotonic', reference_solution: 'def f(nums, k):\n    REFERENCE_SECRET_LINE = 1\n    return 0', function_name: 'f', params: [] };
const TRANSCRIPT = [
  { role: 'assistant', content: 'How would you approach it?' },
  { role: 'user', content: 'A sliding window, and it is O(n log n).' },
  { role: 'assistant', content: 'Walk me through an example.' },
  { role: 'user', content: 'can we move on' },
];

function fakeModel(input) {
  const calls = [];
  return { calls, callModelWithTool: async (sys, msgs, tool, opts) => { calls.push({ sys, msgs, tool, opts }); return { content: [{ type: 'tool_use', name: tool.name, input }] }; } };
}
const jevAnswers = (over = {}) => ({ problem_solving: { type: 'noul', noul: 0.9 }, communication: { type: 'noul', noul: 0.8 }, coding: { type: 'noul', noul: 0.7 }, testing: { type: 'noul', noul: 0.6 }, rung_reached: { type: 'score', score: 2 }, ...over });
const review = {
  did_well: ['Named the window'], work_on: ['State the cost'], areas: { problem_solving: 'ok' },
  moves: [
    { id: 'm1', kind: 'wrong_turn', stage: 'why', matters: true, self_corrected: false, correction_title: "It's O(n): each index enters and leaves once", true: 'Each pointer moves at most n times.',
      spans: [{ text: 'A sliding window', tag: 'carried' }, { text: 'O(n log n)', tag: 'carried' }, { text: 'NOT IN THE TURN', tag: 'carried' }],
      heard: [{ quote: 'O(n log n)', note: 'linear', good: false }] },
    { id: 'm2', kind: 'process' },
  ],
};
const deps = (over = {}) => ({ ...fakeModel(review), getState: async () => ({ hints: 0, code: 'def f(): pass' }), jevAsk: async () => jevAnswers(), ...over });

test('a wrong claim is never green: a "carried" span that a wrong quote overlaps turns standing_in', () => {
  const [m1] = _shapeMoves([{ id: 'm1', asked: '', said: 'A sliding window, and it is O(n log n).' }], review.moves);
  assert.equal(m1.spans.find((x) => x.text === 'O(n log n)').tag, 'standing_in');
  assert.equal(m1.spans.find((x) => x.text === 'A sliding window').tag, 'carried', 'a correct span stays green');
  // COUNTER-EXAMPLE: drop the "never green" loop and O(n log n) stays carried.
});

test('quotes that are not exact substrings of the turn are dropped', () => {
  const [m1] = _shapeMoves([{ id: 'm1', asked: '', said: 'A sliding window, and it is O(n log n).' }], review.moves);
  assert.ok(!m1.spans.some((x) => x.text === 'NOT IN THE TURN'));
});

test('an unknown move kind falls back to honest_stop; key moments need wrong_turn + matters + not self-corrected + a correction', () => {
  const moves = _shapeMoves([{ id: 'm1', said: 'a' }, { id: 'm2', said: 'b' }, { id: 'm3', said: 'c' }],
    [{ id: 'm1', kind: 'made_up' }, { id: 'm2', kind: 'wrong_turn', matters: true, correction_title: 't', true: 'x' }, { id: 'm3', kind: 'wrong_turn', matters: true, self_corrected: true, correction_title: 't', true: 'x' }]);
  assert.equal(moves[0].kind, 'honest_stop');
  assert.deepEqual(moves.map((m) => m.key), [false, true, false]);
});

test('evidence: wrong turns are missed, self-corrected ones shown_with_help, held ones shown, flow messages left out; the record passes the envelope check', () => {
  const ev = _evidenceFrom([
    { id: 'm1', kind: 'wrong_turn', said: 'x', correction_title: 'Fix', self_corrected: false },
    { id: 'm2', kind: 'slip', said: 'y', self_corrected: true },
    { id: 'm3', kind: 'owned', said: 'z', verdict: 'Named it' },
    { id: 'm4', kind: 'process', said: 'can we move on' },
    { id: 'm5', kind: 'honest_stop', said: "I don't know" },
    { id: 'm6', kind: 'clarify', said: 'Can it be empty?' },
  ]);
  assert.deepEqual(ev.items.map((i) => i.status), ['missed', 'shown_with_help', 'shown', 'missed', 'shown']);
  assert.equal(checkEvidence(ev), ev);
});

test('a full grade: verdict from Jev\'s area scores, reports split, evidence attached', async () => {
  const d = deps();
  const r = await grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, d);
  assert.equal(r.student_report.verdict, 'Hire');   // 0.9/0.8/0.7/0.6 → 36+20+14+9 = 79
  assert.equal(r.student_report.overall, 79);
  assert.equal(r.headline, 'Hire (79)');
  assert.equal(r.evidence.mode, 'challenge');
  assert.ok(d.calls[0].msgs[0].content.includes('[m1] CANDIDATE: A sliding window'), 'the transcript is numbered by candidate move');
});

test('the professor\'s copy carries the verdict and area scores only — never moves, quotes or code', async () => {
  const r = await grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, deps());
  assert.deepEqual(Object.keys(r.prof_report).sort(), ['areas', 'overall', 'verdict']);
  assert.ok(!JSON.stringify(r.prof_report).includes('sliding window'));
  assert.ok(!JSON.stringify(r.student_report).includes('REFERENCE_SECRET_LINE'), 'the reference solution never reaches the student copy');
});

test('hints cost problem solving: × max(0.5, 1 − 0.12 × hints)', async () => {
  const r = await grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, deps({ getState: async () => ({ hints: 2 }) }));
  assert.equal(Math.round(r.student_report.areas[0].p * 1000), Math.round(0.9 * 0.76 * 1000));
  const many = await grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, deps({ getState: async () => ({ hints: 9 }) }));
  assert.equal(many.student_report.areas[0].p, 0.45, 'never below half');
});

test('Jev down during grading: the grade throws (the engine retries), never a verdict without area scores (#164)', async () => {
  await assert.rejects(() => grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, deps({ jevAsk: async () => { throw new Error('jev down'); } })), /jev down/);
});

test('Jev is sent only #152\'s four fields', async () => {
  let sent;
  await grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, deps({ jevAsk: async (q, input) => { sent = input; return jevAnswers(); } }));
  assert.deepEqual(Object.keys(sent).sort(), ['code', 'history', 'problem', 'stage']);
});

test('the review schema rejects a reply without moves, and the grade then throws', async () => {
  const validateReports = new Ajv({ allErrors: true, strict: false }).compile(EMIT_REVIEW_TOOL.input_schema);
  await assert.rejects(() => grade({ transcript: TRANSCRIPT, payload: PROBLEM, sessionId: 's1' }, deps({ ...fakeModel({ did_well: [] }), validateReports })), /schema validation/);
});

// ── CM-17c: what the student sees ───────────────────────────────────────────
test('the student view is an allowlist: their review and headline, never the professor copy', async () => {
  const challenge = require('../../lib/probe/modes/challenge/index.js');
  const v = challenge.studentReportView({ studentReport: { verdict: 'Hire' }, headline: 'Hire (79)', profReport: { secret: 1 }, principleGaps: [] });
  assert.deepEqual(Object.keys(v).filter((k) => v[k] !== undefined).sort(), ['headline', 'pedagogy', 'review']);
  assert.ok(!JSON.stringify(v).includes('secret'));
});
