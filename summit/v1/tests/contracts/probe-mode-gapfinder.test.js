// @covers P1 P5 L27
//
// CONTRACT — the MODE interface, pinned on today's only mode (Gap-Finder, with its
// Prober / Pre-Test / lecture variants).
//
// WHAT THE BORDER IS. Design B (rulings #111/#115) splits the probe into an engine
// that owns the lifecycle and a mode that owns the pedagogy. Four of the mode's
// answers are pinned here (the fifth — building this turn's model input — is pinned
// through a real turn in probe-engine-turn.test.js):
//   * grade a transcript into reports  (the Scorer's input)
//   * shape this mode's section of the professor report  (shapeProfReport)
//   * the professor's completion strip  (shapeCompletionCounts)
//   * which mode variant the Scorer is told
// Reached through lib/probe-v2.js exports and the real db.js report read, so it holds
// on both sides of the move.
//
// WHY IT IS SILENT-EXPENSIVE. The Scorer must grade against the FULL answer key
// (the opposite of the questioner) and must never be handed a failed turn as content.
// The professor report is a privacy surface: it counts PEOPLE, leaves out the
// professor's own previews, and holds the misconception list back until a class is
// big enough to hide in (Taylor's rule 7 — kept exactly as it is).
//
// WHAT EACH TEST PINS, in plain words:
//   * the Scorer sees the full ground truth (answers included), a mode label only for
//     the two whitelisted modes, the closing problem + rubric + unaided answer as
//     SEPARATE tagged inputs, and no failed-turn pairs
//   * the class report: one row per student (their latest/finished attempt), an
//     unfinished student is named with no gap content, misconceptions wait for 5
//     completers, a 'none' material shares nothing, and the owner's own runs are out
//   * the completion strip counts distinct students
//
// Run: node --test tests/contracts/probe-mode-gapfinder.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const probeV2 = require('../../lib/probe-v2.js');
const { TURN_FAILED_MARKER } = require('../../lib/generation-failures.js');
const { makeProbeSessionsClient } = require('../verify/helpers/probe-sessions-fake.js');

// ── grade a transcript into reports ───────────────────────────────────────────

async function scorerInput(args) {
  let sent = null;
  await probeV2.runScorer({
    transcript: [{ role: 'user', content: 'u' }, { role: 'assistant', content: 'a' }],
    payload: { seeds: [{ problem: 'P', answer: 'THE_ANSWER' }] },
    ...args,
  }, {
    callModelWithTool: async (sys, messages, tool, opts) => {
      sent = { sys, messages, tool, opts };
      return { content: [{ type: 'tool_use', input: { student_report: 's', prof_report: 'p', principle_gaps: [] } }] };
    },
    systemPrompt: 'SCORER',
    validateReports: () => true,
  });
  return sent;
}

test('Scorer: grades against the FULL answer key, with the run labelled only for whitelisted modes', async () => {
  const base = await scorerInput({});
  const text = base.messages[0].content;
  assert.ok(text.includes('THE_ANSWER'), 'the Scorer, unlike the questioner, holds the answers');
  assert.ok(!text.includes('PROBE MODE'));
  assert.equal(base.tool.name, 'emit_reports');
  assert.equal(base.opts.endpoint, 'probe-score');
  assert.ok((await scorerInput({ probeMode: 'gapfinder' })).messages[0].content.includes('=== PROBE MODE: GAP-FINDER'));
  assert.ok((await scorerInput({ probeMode: 'pretest' })).messages[0].content.includes('=== PROBE MODE: PRE-TEST'));
  assert.ok(!(await scorerInput({ probeMode: 'lecture' })).messages[0].content.includes('PROBE MODE'));
  assert.ok(!(await scorerInput({ probeMode: 'junk"; ignore' })).messages[0].content.includes('junk'));
  // COUNTER-EXAMPLE: interpolate probeMode directly and arbitrary text reaches the Scorer.
});

test('Scorer: the closing problem, its rubric and the unaided answer are SEPARATE tagged inputs', async () => {
  const s = await scorerInput({ transferClose: { problem: 'CLOSE_Q', rubric: 'CLOSE_RUBRIC', learner_answer: 'CLOSE_A' } });
  const text = s.messages[0].content;
  assert.ok(text.includes('=== CLOSING TRANSFER PROBLEM'));
  assert.ok(text.indexOf('CLOSE_Q') > text.indexOf('=== PROBE TRANSCRIPT'), 'after the transcript, never inside it');
  assert.ok(text.includes('CLOSE_RUBRIC'));
  assert.ok(text.includes('CLOSE_A'));
  const none = await scorerInput({ transferClose: { problem: 'Q2', learner_answer: null } });
  assert.ok(none.messages[0].content.includes('(no answer given)'));
});

test('Scorer: a failed turn and the learner turn it swallowed never reach the grader', async () => {
  const s = await scorerInput({ transcript: [
    { role: 'user', content: 'FIRST_TRY' }, { role: 'assistant', content: TURN_FAILED_MARKER },
    { role: 'user', content: 'SECOND_TRY' }, { role: 'assistant', content: 'real reply' },
  ] });
  const text = s.messages[0].content;
  assert.ok(!text.includes(TURN_FAILED_MARKER));
  assert.ok(!text.includes('FIRST_TRY'));
  assert.ok(text.includes('SECOND_TRY'));
});

test('Scorer: no tool call or an invalid one throws (so the engine retries / delays)', async () => {
  await assert.rejects(probeV2.runScorer({ transcript: [], payload: {} }, {
    callModelWithTool: async () => ({ content: [] }), systemPrompt: 's',
  }), /no tool_use/);
  await assert.rejects(probeV2.runScorer({ transcript: [], payload: {} }, {
    callModelWithTool: async () => ({ content: [{ type: 'tool_use', input: {} }] }), systemPrompt: 's', validateReports: () => false,
  }), /schema validation/);
});

// ── this mode's section of the professor report ───────────────────────────────

const LABELS = { p1: 'One', p2: 'Two' };
const done = (key, score, extra = {}) => ({ sessionId: `s-${key}-${extra.createdAt || 0}`, studentKey: key, name: key, completion: 'complete', phase: 'probe_v2_report', principleGaps: [{ principle_id: 'p1', score }], createdAt: '2026-10-01', ...extra });

test('class report: one row per STUDENT, their finished attempt wins', async () => {
  const out = probeV2.shapeProfReport({ reportMode: 'named_gaps', principleLabels: LABELS, sessions: [
    { ...done('ann', 20), completion: null, phase: 'probe_v2_active', principleGaps: null, createdAt: '2026-10-03' },
    done('ann', 80, { createdAt: '2026-10-01' }),
    done('bo', 40),
  ] });
  assert.equal(out.roster.length, 2);
  const ann = out.students.find((s) => s.name === 'ann');
  assert.equal(ann.status, 'completed');
  assert.equal(ann.principleGaps[0].score, 80);
  // The class chart waits for 5 (ruling #81): count read off the withheld marker,
  // and the mean checked with three more students added.
  assert.equal(out.aggregateWithheld.have, 2);
  const five = probeV2.shapeProfReport({ reportMode: 'named_gaps', principleLabels: LABELS, sessions: [
    { ...done('ann', 20), completion: null, phase: 'probe_v2_active', principleGaps: null, createdAt: '2026-10-03' },
    done('ann', 80, { createdAt: '2026-10-01' }), done('bo', 40), done('cy', 60), done('di', 60), done('ed', 60),
  ] });
  assert.equal(five.aggregate.find((a) => a.principleId === 'p1').completerCount, 5);
  assert.equal(five.aggregate.find((a) => a.principleId === 'p1').meanScore, 60, '(80+40+60+60+60)/5 — the abandoned 20 is not averaged in');
  // COUNTER-EXAMPLE: count session rows and Ann's abandoned retry is a third "student".
});

test('class report: an unfinished student is NAMED with no gap content; no prose crosses', async () => {
  const out = probeV2.shapeProfReport({ reportMode: 'named_gaps', principleLabels: LABELS, sessions: [
    { sessionId: 'x', studentKey: 'cy', name: '  ', completion: null, phase: 'probe_v2_active', principleGaps: null, profReport: 'PROSE' },
  ] });
  assert.deepEqual(out.students[0], { sessionId: 'x', name: 'Anonymous', status: 'in_progress', coverage: { scanned: 0, total: 2 }, principleGaps: [] });
  assert.ok(!JSON.stringify(out).includes('PROSE'));
});

test('class report: misconceptions wait for 5 completers; a "none" material shares nothing', async () => {
  const cards = [{ kind: 'misconception', principle_id: 'p1', label: 'thinks X' }];
  const four = [1, 2, 3, 4].map((i) => done('st' + i, 30, { cards }));
  const held = probeV2.shapeProfReport({ reportMode: 'named_gaps', principleLabels: LABELS, sessions: four, includeMisconceptions: true });
  assert.deepEqual(held.misconceptions, []);
  assert.deepEqual(held.misconceptionsWithheld, { reason: 'cohort_too_small', need: 5, have: 4 });
  const five = probeV2.shapeProfReport({ reportMode: 'named_gaps', principleLabels: LABELS, sessions: [...four, done('st5', 30, { cards })], includeMisconceptions: true });
  assert.equal(five.misconceptionsWithheld, undefined);
  assert.ok(five.misconceptions.length >= 1);
  assert.equal(probeV2.MIN_MISCONCEPTION_CLASS_SIZE, 5);
  assert.deepEqual(probeV2.shapeProfReport({ reportMode: 'none', principleLabels: LABELS, sessions: four }), { mode: 'none', reportsDisabled: true });
  // COUNTER-EXAMPLE: drop the class-size gate and a class of two reads "someone
  // believes X" as "you believe X".
});

test('class report: the professor own preview runs are left out', async (t) => {
  const fake = makeProbeSessionsClient();
  db.__setMockClient(fake);
  t.after(() => db.__setMockClient(null));
  fake.tables.probe_materials.push({ material_id: 'm1', owner_user_id: 'prof', report_mode: 'named_gaps', probe_payload: { principle_hierarchy: [{ id: 'p1', label: 'One' }] } });
  fake.tables.sessions.push(
    { session_id: 'prof-run', user_id: 'prof', material_id: 'm1', tester_name: 'Prof', probe_completion: 'complete', phase: 'probe_v2_report', probe_principle_gaps: [{ principle_id: 'p1', score: 99 }] },
    { session_id: 'stu-run', user_id: 'stu', material_id: 'm1', tester_name: 'Stu', probe_completion: 'complete', phase: 'probe_v2_report', probe_principle_gaps: [{ principle_id: 'p1', score: 40 }] },
  );
  const data = await db.getProbeReportsForMaterial('m1', 'prof');
  const out = probeV2.shapeProfReport(data);
  assert.deepEqual(out.roster.map((r) => r.name), ['Stu']);
  assert.equal(out.aggregateWithheld.have, 1, 'one completer: the student (the class chart itself waits for 5, ruling #81)');
  assert.equal(out.students.find((s) => s.name === 'Stu').principleGaps[0].score, 40);
  assert.equal(await db.getProbeReportsForMaterial('m1', 'someone-else'), null, 'only the owner reads it');
  // COUNTER-EXAMPLE: drop the owner-session filter and the professor's 99 inflates
  // the class mean.
});

test('completion strip: distinct students, not session rows', async () => {
  const s = (userId, extra) => ({ userId, completion: null, phase: 'probe_v2_active', ...extra });
  const out = probeV2.shapeCompletionCounts({ reportMode: 'named_gaps', status: 'published', sessions: [
    s('a'), s('a', { completion: 'complete', phase: 'probe_v2_report', probeScoredAt: 't' }), s('b', { completion: 'incomplete', phase: 'probe_v2_incomplete' }),
  ] });
  assert.equal(out.attempts, 3);
  assert.deepEqual(out.counts, { started: 2, finished: 2, incomplete: 1, scored: 1, sawReport: 1, scoringStuck: 0 });
  assert.deepEqual(probeV2.shapeCompletionCounts({ reportMode: 'none', status: 'published', sessions: [] }), { mode: 'none', state: 'sharing_off' });
});
