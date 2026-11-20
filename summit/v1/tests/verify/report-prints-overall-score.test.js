// @covers L26
//
// SYMPTOM: a student's probe report prints a score number ("**Overall: 59/100**").
// Seen on prod, wandyw, probe-v2-2e39e2bd (audit 2026-11-20). Batch C1 already hides the
// score NUMBERS the page draws itself; this one came from inside the Scorer's prose.
//
// Fix (batch 2026-11-20 A2): a rule in the report prompt AND a deterministic filter on
// student_report before it is saved. The prompt can be ignored; the filter cannot.
// Text only (ruling #184): no score field is touched. The professor's report is never
// filtered (ruling #185).
//
// Counter-example: make runScorer return block.input.student_report unfiltered, or
// make stripScoreNumbers return its input, and the score tests go red.
const test = require('node:test');
const assert = require('node:assert/strict');
const { stripScoreNumbers } = require('../../lib/probe/strip-score-numbers.js');
const { runScorer } = require('../../lib/probe-v2.js');

const REPORT = [
  '**Overall: 59/100**',
  '',
  '**P1 — Tree sums**',
  'You produced total(elm) = 37 cleanly.',
  '',
  'Score: 72 / 100',
  '**P2 — Regex**',
  'Your pattern accepted strings of length 3.',
].join('\n');

test('given "**Overall: 59/100**", when the filter runs, then that line is gone', () => {
  const { text, removed } = stripScoreNumbers(REPORT);
  assert.doesNotMatch(text, /59\s*\/\s*100|Overall/);
  assert.ok(removed.some((l) => l.includes('59/100')), 'the removed line is reported for logging');
});

test('given "Score: 72 / 100", when the filter runs, then that line is gone', () => {
  const { text } = stripScoreNumbers(REPORT);
  assert.doesNotMatch(text, /72\s*\/\s*100/);
});

test('given ordinary numbers ("total(elm) = 37", "length 3"), when the filter runs, then they stay', () => {
  const { text } = stripScoreNumbers(REPORT);
  assert.match(text, /total\(elm\) = 37/);
  assert.match(text, /length 3/);
  assert.match(text, /\*\*P1 — Tree sums\*\*/);
  assert.match(text, /\*\*P2 — Regex\*\*/);
});

test('given a percentage used as a score, when the filter runs, then it is gone; a plain percentage stays', () => {
  const { text } = stripScoreNumbers('Your overall score: 85%\nAbout 50% of the list is sorted after one pass.');
  assert.doesNotMatch(text, /85%/);
  assert.match(text, /50% of the list/);
});

test('given a score-like string inside a code block, when the filter runs, then the code is untouched', () => {
  const md = 'Look at this:\n```python\nratio = 59/100\n```';
  assert.equal(stripScoreNumbers(md).text, md);
});

test('given a report with no score, when the filter runs, then it is returned byte-identical', () => {
  const md = '**P1 — Base case**\nYou produced it clearly.\n\nAdvice: trace it by hand.';
  const out = stripScoreNumbers(md);
  assert.equal(out.text, md);
  assert.deepEqual(out.removed, []);
});

test('given the Scorer writes a score line, when runScorer returns, then student_report has no score and prof_report and scores are untouched', async () => {
  const input = {
    student_report: REPORT,
    prof_report: 'Overall: 59/100 (professor view keeps it)',
    principle_gaps: [{ principle_id: 'P1', score: 59 }],
    gap_classes: null,
    lecture_score: 59,
  };
  const out = await runScorer({ transcript: [], payload: {} }, {
    systemPrompt: 'x',
    validateReports: null,
    callModelWithTool: async () => ({ content: [{ type: 'tool_use', input }] }),
  });
  assert.doesNotMatch(out.student_report, /59\s*\/\s*100|72\s*\/\s*100/);
  assert.match(out.student_report, /total\(elm\) = 37/);
  assert.equal(out.prof_report, input.prof_report, 'ruling #185: the professor view is never filtered');
  assert.deepEqual(out.principle_gaps, input.principle_gaps, 'ruling #184: scores never change');
  assert.equal(out.lecture_score, 59);
});
