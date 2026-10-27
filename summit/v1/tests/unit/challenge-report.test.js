// CM-17a / CM-17b — the challenge section of the professor's class report
// (lib/probe/modes/challenge/report.js) and the shared floors (lib/probe/class-floors.js).
// Ruling #164 item 15: verdict counts + area averages only, behind Gap-Finder's floors.
// Run: node --test tests/unit/challenge-report.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { shapeReportSection } = require('../../lib/probe/modes/challenge/report.js');

const session = (i, verdict, p, over = {}) => ({
  sessionId: `probe-v2-${i}`, studentKey: `st${i}`, name: `Student Name ${i}`, completion: 'complete', phase: 'probe_v2_report',
  profReport: { verdict, overall: 70, areas: [{ id: 'problem_solving', label: 'Problem solving', p }, { id: 'coding', label: 'Coding', p: 0.5 }] },
  ...over,
});
const five = [session(1, 'Hire', 0.8), session(2, 'Hire', 0.6), session(3, 'No hire', 0.2), session(4, 'Strong hire', 1), session(5, 'Lean no hire', 0.4)];

test('a material that shares nothing shows nothing', () => {
  assert.deepEqual(shapeReportSection({ reportMode: 'none', sessions: five }), { mode: 'none', reportsDisabled: true, pedagogy: 'challenge' });
});

test('fewer than 5 finished interviews: counts only, the pooled view is withheld', () => {
  const r = shapeReportSection({ reportMode: 'aggregate_gaps', sessions: five.slice(0, 4).concat([session(9, 'Hire', 0.9, { completion: null, phase: 'probe_v2_active' })]) });
  assert.deepEqual(r.counts, { completed: 4, started: 5 });
  assert.deepEqual(r.aggregateWithheld, { reason: 'cohort_too_small', need: 5, have: 4 });
  assert.equal(r.verdictCounts, undefined);
  // COUNTER-EXAMPLE: drop the floor and a class of two sees each student's verdict by elimination.
});

test('5 or more: how many got each verdict, and the average per area', () => {
  const r = shapeReportSection({ reportMode: 'aggregate_gaps', sessions: five });
  assert.deepEqual(r.verdictCounts, { 'No hire': 1, 'Lean no hire': 1, Hire: 2, 'Strong hire': 1 });
  assert.deepEqual(r.areaAverages.find((a) => a.id === 'problem_solving'), { id: 'problem_solving', label: 'Problem solving', average: 60, n: 5 });
});

test('nothing per student ever crosses: no names, keys, session ids, or anything outside verdict + area scores', () => {
  const leaky = five.map((s) => ({ ...s, profReport: { ...s.profReport, moves: [{ said: 'QUOTE' }], code: 'CODE' } }));
  const text = JSON.stringify(shapeReportSection({ reportMode: 'named_gaps', sessions: leaky }));
  for (const bad of ['Student Name', 'st1', 'probe-v2-1', 'QUOTE', 'CODE']) assert.ok(!text.includes(bad), `${bad} reached the professor`);
  // COUNTER-EXAMPLE: spread the session row or the profReport into the section and a
  // name or a quote reaches the professor, even with report mode named_gaps.
});

// ── CM-18: seeding a project from an interview (lib/seed-carry.js) ──────────
const { carryProbeIntoSeededProject, challengeFindingsText } = require('../../lib/seed-carry.js');

function seedDb(carry) {
  const memories = [];
  return {
    memories,
    getProbeCarryForSeed: async () => carry,
    listProjectMemories: async () => memories.map((m) => ({ memoryText: m.memoryText })),
    getProfile: async () => ({ consentResearch: false }),
    recordMemory: async (m) => { memories.push(m); },
    updateProjectName: async () => {}, getProject: async () => ({ name: 'x' }),
  };
}
const EVIDENCE = { mode: 'challenge', items: [
  { status: 'missed', lane: 'syllabus', kind: 'wrong_turn', label: 'Complexity of a DP', said: 'O(n)', extras: { true: 'States × work per state: O(n·m).' } },
  { status: 'shown_with_help', lane: 'syllabus', kind: 'slip', label: 'Off-by-one in the window', said: 'r - l' },
  { status: 'shown', lane: 'syllabus', kind: 'owned', label: 'SHOWN-ITEM', said: 'sliding window' },
] };

test('only missed and shown-with-help findings reach the project; what they showed unaided does not (#136)', () => {
  const t = challengeFindingsText(EVIDENCE);
  assert.match(t, /Complexity of a DP/);
  assert.match(t, /Off-by-one in the window \(got there with help\)/);
  assert.ok(!t.includes('SHOWN-ITEM'));
  assert.equal(challengeFindingsText({ items: [EVIDENCE.items[2]] }), null, 'nothing to carry = no memory');
});

test('seeding from an interview writes its findings once; seeding twice does nothing more', async () => {
  const db = seedDb({ userId: 'u1', pedagogy: 'challenge', evidence: EVIDENCE, studentReport: { verdict: 'Hire' } });
  const first = await carryProbeIntoSeededProject({ db, userId: 'u1', projectId: 'p1', probeSessionId: 's1', topic: 't' });
  const second = await carryProbeIntoSeededProject({ db, userId: 'u1', projectId: 'p1', probeSessionId: 's1', topic: 't' });
  assert.equal(first.memory, 'written');
  assert.equal(second.memory, 'already');
  assert.equal(db.memories.length, 1);
  assert.match(db.memories[0].memoryText, /Complexity of a DP/);
  // COUNTER-EXAMPLE: pass the review OBJECT to buildProbeMemoryText (the Gap-Finder path)
  // and nothing is carried — the project starts blind.
});

test('another student\'s interview carries nothing', async () => {
  const db = seedDb({ userId: 'someone-else', pedagogy: 'challenge', evidence: EVIDENCE });
  const r = await carryProbeIntoSeededProject({ db, userId: 'u1', projectId: 'p1', probeSessionId: 's1', topic: 't' });
  assert.equal(r.memory, 'none');
  assert.equal(db.memories.length, 0);
});
