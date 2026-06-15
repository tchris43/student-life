// Unit tests for shapeProfReport — the PURE core of the prof-facing report: the
// disclosure ladder (min rule), the firewall (no student attached to a gap below
// named mode), the aggregate math, and the failure/edge cases. No DB, no server.
//
// Run: node --test tests/unit/probe-v2-prof-report.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeProfReport, REPORT_MODE_ORDER } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Elasticity', p2: 'Revenue direction', p3: 'Pigouvian tax' };

// A completed session helper.
function sess(over = {}) {
  return {
    sessionId: 's1', name: 'Alex', completion: 'complete', phase: 'probe_v2_report',
    disclosedMode: 'named_gaps',
    principleGaps: [{ principle_id: 'p1', status: 'solid' }, { principle_id: 'p2', status: 'gap' }],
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
  assert.ok(!('students' in r), 'no per-student gaps at completion');
});

// ── A4: aggregate gaps (anonymous) ────────────────────────────────────
test('aggregate_gaps → roster + aggregate, NEVER per-student (firewall)', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [sess({ disclosedMode: 'aggregate_gaps' }), sess({ sessionId: 's2', name: 'Bo', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p2', status: 'gap' }, { principle_id: 'p1', status: 'gap' }] })],
    principleLabels: LABELS,
  });
  assert.equal(r.mode, 'aggregate_gaps');
  assert.equal(r.roster.length, 2);
  assert.ok(!('students' in r), 'FIREWALL: no per-student gaps in anonymous mode');
  // p2 gapped by both (100%), p1 gapped by one of two (50%), p3 absent → 0%. n=2.
  const byId = Object.fromEntries(r.aggregate.map((a) => [a.principleId, a]));
  assert.equal(byId.p2.gapPct, 100);
  assert.equal(byId.p1.gapPct, 50);
  assert.equal(byId.p3.gapPct, 0, 'a 0-gap principle still appears');
  assert.equal(byId.p2.n, 2, 'denominator = completers in aggregate');
  // ownership (solidPct): s1 has p1 solid; s2 has p1 gap → p1 solid in 1 of 2 = 50%.
  assert.equal(byId.p1.solidPct, 50);
  assert.equal(byId.p2.solidPct, 0, 'p2 gapped by both → 0% own it');
});

// ── A5: named gaps ────────────────────────────────────────────────────
test('named_gaps → roster + aggregate + per-student gaps', () => {
  const r = shapeProfReport({ reportMode: 'named_gaps', sessions: [sess()], principleLabels: LABELS });
  assert.equal(r.mode, 'named_gaps');
  assert.ok(r.aggregate, 'named mode still has the class map');
  assert.equal(r.students.length, 1);
  assert.equal(r.students[0].name, 'Alex');
  assert.equal(r.students[0].gaps, 'Alex stalled at the revenue link.');
  assert.deepEqual(r.students[0].principleGaps, [
    { principleId: 'p1', label: 'Elasticity', status: 'solid' },
    { principleId: 'p2', label: 'Revenue direction', status: 'gap' },
  ]);
});

// ── A6: the min rule — each session capped at its DISCLOSED level ──────
test('A6: material named_gaps, but a session disclosed at completion → in roster, NOT in gaps/aggregate', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [
      sess({ sessionId: 'full', name: 'Full', disclosedMode: 'named_gaps' }),
      sess({ sessionId: 'comp', name: 'Comp', disclosedMode: 'completion', principleGaps: [{ principle_id: 'p1', status: 'gap' }] }),
    ],
    principleLabels: LABELS,
  });
  // both in roster
  assert.deepEqual(r.roster.map((x) => x.name).sort(), ['Comp', 'Full']);
  // only the named-disclosed student appears in per-student gaps
  assert.deepEqual(r.students.map((x) => x.name), ['Full']);
  // the completion-disclosed student's gaps do NOT feed the aggregate (eff<2)
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'only the named-disclosed completer counts toward the aggregate');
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
test('F2: no sessions → empty roster; aggregate all-zero with n=0', () => {
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions: [], principleLabels: LABELS });
  assert.deepEqual(r.roster, []);
  assert.ok(r.aggregate.every((a) => a.gapPct === 0 && a.n === 0));
});

// ── completers-only denominator ───────────────────────────────────────
test('aggregate denominator = completers only — an incomplete session contributes no gaps', () => {
  const r = shapeProfReport({
    reportMode: 'aggregate_gaps',
    sessions: [
      sess({ sessionId: 'done', disclosedMode: 'aggregate_gaps', completion: 'complete', principleGaps: [{ principle_id: 'p1', status: 'gap' }] }),
      sess({ sessionId: 'inc', disclosedMode: 'aggregate_gaps', completion: 'incomplete', phase: 'probe_v2_incomplete', principleGaps: [{ principle_id: 'p1', status: 'gap' }] }),
    ],
    principleLabels: LABELS,
  });
  const p1 = r.aggregate.find((a) => a.principleId === 'p1');
  assert.equal(p1.n, 1, 'only the 1 completer is the denominator');
  assert.equal(p1.gapPct, 100);
});

// ── solidPct is reported separately (the not_probed third state) ──────
// Counter-example: a UI that does own% = 100 - gapPct OVERSTATES ownership when
// some completers were 'not_probed' on a concept. solidPct must be its own number.
test('aggregate reports solidPct independently — not_probed means solid% != 100 - gap%', () => {
  const sessions = [
    sess({ sessionId: 'a', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', status: 'solid' }, { principle_id: 'p2', status: 'not_probed' }] }),
    sess({ sessionId: 'b', disclosedMode: 'aggregate_gaps', principleGaps: [{ principle_id: 'p1', status: 'gap' }, { principle_id: 'p2', status: 'not_probed' }] }),
  ];
  const r = shapeProfReport({ reportMode: 'aggregate_gaps', sessions, principleLabels: LABELS });
  const p2 = r.aggregate.find((a) => a.principleId === 'p2');
  assert.equal(p2.gapPct, 0, 'nobody gapped p2');
  assert.equal(p2.solidPct, 0, 'but nobody OWNS p2 either (both not_probed) — 100-0 would be wrong');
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
test('F9: a gap on an unknown principle id is ignored (no phantom concept)', () => {
  const r = shapeProfReport({
    reportMode: 'named_gaps',
    sessions: [sess({ principleGaps: [{ principle_id: 'p1', status: 'gap' }, { principle_id: 'GHOST', status: 'gap' }] })],
    principleLabels: LABELS,
  });
  // aggregate has only known principles
  assert.ok(!r.aggregate.some((a) => a.principleId === 'GHOST'));
  // named drill-down dropped the ghost too
  assert.ok(!r.students[0].principleGaps.some((g) => g.principleId === 'GHOST'));
  assert.equal(r.students[0].principleGaps.length, 1);
});

// ── name fallback ─────────────────────────────────────────────────────
test('null name falls back to Anonymous', () => {
  const r = shapeProfReport({ reportMode: 'completion', sessions: [sess({ name: null, disclosedMode: 'completion' })], principleLabels: LABELS });
  assert.equal(r.roster[0].name, 'Anonymous');
});
