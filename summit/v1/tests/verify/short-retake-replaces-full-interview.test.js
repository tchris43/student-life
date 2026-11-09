// @covers L30
//
// RULING #173 (Taylor 2026-11-09, following #172): a challenge interview graded from
// ONE message counts toward the professor's 5-student floor, but it never replaces a
// FULLER earlier interview in what the professor sees.
//
// THE BUG: the professor's pooled challenge view (verdict counts, area averages) keeps
// each student's LATEST finished attempt (lib/probe/modes/challenge/report.js). Since
// #172 a one-message retake is a finished, graded attempt, so a student who did a full
// interview and then poked at it once more replaces their real evidence with a
// one-message grade.
//
// "Fuller" = more transcript messages (sessions.message_count); a tie goes to the
// latest, as before.
//
// Counter-examples:
//   - keep "latest wins": the fuller-attempt test goes red (the 'No hire' retake is
//     counted instead of the earlier 'Strong hire').
//   - drop one-message attempts from completers: the floor test goes red (4, not 5).
//
// Run: node --test tests/verify/short-retake-replaces-full-interview.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { shapeReportSection } = require('../../lib/probe/modes/challenge/report.js');

const attempt = (student, verdict, { createdAt, messageCount }) => ({
  sessionId: `probe-v2-${student}-${createdAt}`, studentKey: student, completion: 'complete', phase: 'probe_v2_report',
  createdAt, messageCount,
  profReport: { verdict, overall: 70, areas: [{ id: 'coding', label: 'Coding', p: verdict === 'Strong hire' ? 1 : 0.1 }] },
});
const others = ['st1', 'st2', 'st3', 'st4'].map((s) => attempt(s, 'Hire', { createdAt: '2026-11-01', messageCount: 18 }));

test("a one-message retake does not replace a student's fuller interview", () => {
  const full = attempt('st0', 'Strong hire', { createdAt: '2026-11-02', messageCount: 18 });
  const poke = attempt('st0', 'No hire', { createdAt: '2026-11-05', messageCount: 2 });
  const r = shapeReportSection({ reportMode: 'aggregate_gaps', sessions: [...others, full, poke] });
  assert.equal(r.counts.completed, 5, 'one student, counted once');
  assert.equal(r.verdictCounts['Strong hire'], 1, 'the full interview is what the professor sees');
  assert.equal(r.verdictCounts['No hire'], 0, 'the one-message retake is not');
});

test('a student whose only attempt is one message still counts toward the 5-student floor', () => {
  const onlyPoke = attempt('st0', 'No hire', { createdAt: '2026-11-05', messageCount: 2 });
  const r = shapeReportSection({ reportMode: 'aggregate_gaps', sessions: [...others, onlyPoke] });
  assert.equal(r.counts.completed, 5);
  assert.equal(r.aggregateWithheld, undefined, 'the pooled view opens at 5');
});

test('two equally full attempts: the latest still wins, as before', () => {
  const first = attempt('st0', 'Hire', { createdAt: '2026-11-02', messageCount: 18 });
  const second = attempt('st0', 'Strong hire', { createdAt: '2026-11-05', messageCount: 18 });
  const r = shapeReportSection({ reportMode: 'aggregate_gaps', sessions: [...others, first, second] });
  assert.equal(r.verdictCounts['Strong hire'], 1);
  assert.equal(r.verdictCounts.Hire, 4);
});
