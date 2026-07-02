// Unit tests for shapeProfReport — the PURE core of the prof-facing report: the
// disclosure ladder (min rule), the firewall (no student attached to a score below
// named mode), the aggregate math (per-principle MEAN score, batch 3), and the
// failure/edge cases. No DB, no server.
//
// Run: node --test tests/unit/probe-v2-prof-report.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeProfReport, REPORT_MODE_ORDER } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Elasticity', p2: 'Revenue direction', p3: 'Pigouvian tax' };

// A completed session helper. principleGaps now carries per-principle SCORES 0-100.
function sess(over = {}) {
  return {
    sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report',
    disclosedMode: 'named_gaps',
    principleGaps: [{ principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 40 }],
    profReport: 'Alex stalled at the revenue link.',
    ...over,
  };
}

test('REPORT_MODE_ORDER is the 0..3 ladder', () => {
  assert.deepEqual(REPORT_MODE_ORDER, { none: 0, completion: 1, aggregate_gaps: 2, named_gaps: 3 });
});

// ── F3: mode none ─────────────────────────────────────────────────────
test('mode none → reportsDisabled, nothing else', () => {
  const r = shapeProfReport({ reportMode: 'none', sessions: [sess()], principleLabels: LABELS });
  assert.deepEqual(r, { mode: 'none', reportsDisabled: true });
});

// ── A3: completion only ───────────────────────────────────────────────
test('completion mode → roster only, no aggregate/students', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ disclosedMode: 'completion' })], principleLabels: LABELS });
  assert.equal(r.mode, 'completion');
  assert.deepEqual(r.roster, [{ sessionId: 's1', name: 'Alex', status: 'completed' }]);
  assert.ok(!('aggregate' in r), 'no aggregate at completion');
  assert.ok(!('students' in r), 'no per-student scores at completion');
});

// ── A4: aggregate (anonymous MEAN score) ──────────────────────────────
test('aggregate_gaps → roster + per-principle MEAN score, NEVER per-student (firewall)', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [
      sess({ disclosedMode: 'aggregate_gaps' }), // p1=80, p2=40
      sess({ sessionId: 's2', name: 'Bo', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p2', score: 20 }, { principle_id: 'p1', score: 60 }] }),
    ],
    principleLabels: LABELS,
  });
  assert.equal(r.mode, 'aggregate_gaps');
  assert.equal(r.roster.length, 2);
  assert.ok(!('students' in r), 'FIREWALL: no per-student scores in anonymous mode');
  const byId = Object.fromEntries(r.aggregate.map((a) => [a.principleId, a]));
  assert.equal(byId.p1.meanScore, 70, 'p1 mean = (80+60)/2');
  assert.equal(byId.p2.meanScore, 30, 'p2 mean = (40+20)/2');
  assert.equal(byId.p3.meanScore, null, 'a principle nobody was scored on → null (still shown)');
  assert.equal(byId.p1.n, 2, 'n = completers scored on this principle');
  assert.equal(byId.p3.n, 0);
  assert.equal(byId.p1.completerCount, 2, 'completerCount = total completers');
});

// ── A5: named scores ──────────────────────────────────────────────────
test('named_gaps → roster + aggregate + per-student scores', () => {
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [sess()], principleLabels: LABELS });
  assert.equal(r.mode, 'named_gaps');
  assert.ok(r.aggregate, 'named mode still has the class map');
  assert.equal(r.students.length, 1);
  assert.equal(r.students[0].name, 'Alex');
  assert.equal(r.students[0].gaps, 'Alex stalled at the revenue link.');
  assert.deepEqual(r.students[0].principleGaps, [
    { principleId: 'p1', label: 'Elasticity', score: 80 },
    { principleId: 'p2', label: 'Revenue direction', score: 40 },
  ]);
});

// ── A6: the min rule — each session capped at its DISCLOSED level ──────
test('A6: material named_gaps, but a session disclosed at completion → in roster, NOT in scores/aggregate', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [
      sess({ sessionId: 'full', name: 'Full', disclosedMode: 'named_gaps' }),
      sess({ sessionId: 'comp', name: 'Comp', disclosedMode: 'completion', principleGaps: [{ principle_id: 'p1', score: 30 }] }),
    ],
    principleLabels: LABELS,
  });
  assert.deepEqual(r.roster.map((x) => x.name).sort(), ['Comp', 'Full']);
  assert.deepEqual(r.students.map((x) => x.name), ['Full']);
  // the completion-disclosed student's scores do NOT feed the aggregate (eff<2)
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'only the named-disclosed completer counts toward the aggregate');
  assert.equal(p1.meanScore, 80, "Comp's score excluded → mean = Full's 80");
});

test('min rule other direction: material completion, session disclosed named → only completion shown (no leak from over-disclosure)', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ disclosedMode: 'named_gaps' })], principleLabels: LABELS });
  assert.ok(!('students' in r) && !('aggregate' in r), 'viewing at completion shows only completion');
  assert.equal(r.roster[0].status, 'completed');
});

test('disclosed none → session invisible entirely (not even in roster)', () => {
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [sess({ disclosedMode: 'none' })], principleLabels: LABELS });
  assert.equal(r.roster.length, 0);
});

// ── statuses (F4 + in-progress + incomplete) ──────────────────────────
test('status mapping: completed / incomplete / pending / in_progress', () => {
  const sessions = [
    sess({ sessionId: 'a', name: 'A', completion: 'complete', phase: 'probe_v2_report' }),
    sess({ sessionId: 'b', name: 'B', completion: 'incomplete', phase: 'probe_v2_incomplete' }),
    sess({ sessionId: 'c', name: 'C', completion: null, phase: 'probe_v2_scoring' }),
    sess({ sessionId: 'd', name: 'D', completion: null, phase: 'probe_v2_active' }),
  ];
  const r = shapeProfReport({ reportMode: 'completion', sessions: sessions.map((s) => ({ ...s, disclosedMode: 'completion' })), principleLabels: LABELS });
  assert.deepEqual(Object.fromEntries(r.roster.map((x) => [x.name, x.status])), { A: 'completed', B: 'incomplete', C: 'pending', D: 'in_progress' });
});

// ── F2: empty ─────────────────────────────────────────────────────────
test('F2: no sessions → empty roster; aggregate all-null with n=0', () => {
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions: [], principleLabels: LABELS });
  assert.deepEqual(r.roster, []);
  assert.ok(r.aggregate.every((a) => a.meanScore === null && a.n === 0));
});

// ── completers-only denominator ───────────────────────────────────────
test('aggregate denominator = completers only — an incomplete session contributes no score', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [
      sess({ sessionId: 'done', disclosedMode: 'aggregate_gaps', completion: 'complete', principleGaps: [{ principle_id: 'p1', score: 55 }] }),
      sess({ sessionId: 'inc', disclosedMode: 'aggregate_gaps', completion: 'incomplete', phase: 'probe_v2_incomplete', principleGaps: [{ principle_id: 'p1', score: 10 }] }),
    ],
    principleLabels: LABELS,
  });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'only the 1 completer is counted');
  assert.equal(p1.meanScore, 55, "the incomplete session's score is excluded");
});

// ── unprobed principle → absent → null mean (not zero) ─────────────────
// The numeric model has no 'not_probed' entry: a principle a session wasn't scored
// on is simply omitted. Its mean is null over 0 entries, never a misleading 0.
test('a principle nobody was scored on → meanScore null, n 0 (never a false 0)', () => {
  const sessions = [
    sess({ sessionId: 'a', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 70 }] }),
    sess({ sessionId: 'b', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 50 }] }),
  ];
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions, principleLabels: LABELS });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  const p2 = r.aggregate.find((a) => a.principleId === 'p2');
  assert.equal(p1.meanScore, 60);
  assert.equal(p1.n, 2);
  assert.equal(p2.meanScore, null, 'nobody scored on p2 → null, not 0');
  assert.equal(p2.n, 0);
});

// ── transition-safety: mixed old {status} + new {score} rows ───────────
// Care item: pre-batch-3 rows hold {status} (no numeric score). The mean must skip
// them, never NaN. Counter-example: a mean that includes undefined → NaN meanScore.
test('transition-safe: old {status} rows are skipped; mean over numeric entries only', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [
      sess({ sessionId: 'old', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', status: 'gap' }] }),
      sess({ sessionId: 'new', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', score: 90 }] }),
    ],
    principleLabels: LABELS,
  });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.meanScore, 90, 'old {status} row skipped → mean over the one numeric entry');
  assert.equal(p1.n, 1, 'only the scored (new) completer counts');
});

// ── F8: no suppression ────────────────────────────────────────────────
test('F8: a 2-person class in named_gaps shows both students (no suppression)', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ sessionId: 'a', name: 'A' }), sess({ sessionId: 'b', name: 'B' })],
    principleLabels: LABELS,
  });
  assert.equal(r.students.length, 2);
});

// ── F9: unknown principle id ──────────────────────────────────────────
test('F9: a score on an unknown principle id is ignored (no phantom concept)', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [{ principle_id: 'p1', score: 65 }, { principle_id: 'GHOST', score: 10 }] })],
    principleLabels: LABELS,
  });
  assert.ok(!r.aggregate.some((a) => a.principleId === 'GHOST'));
  assert.ok(!r.students[0].principleGaps.some((g) => g.principleId === 'GHOST'));
  assert.equal(r.students[0].principleGaps.length, 1);
});

// ── name fallback ─────────────────────────────────────────────────────
test('null name falls back to Anonymous', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ name: null, disclosedMode: 'completion' })], principleLabels: LABELS });
  assert.equal(r.roster[0].name, 'Anonymous');
});
