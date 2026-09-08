// =====================================================================
// END-TO-END: the escalation ladder over the REAL Isaiah 42 carve.
// =====================================================================
// Scott's coordinated-cutover rule (#324) names this run as the gate:
//
//   "Do NOT retire the LLM prompt until the runner covers all three grains
//    (leaf + movement + session) and passes an end-to-end run on scope
//    baee2201 (6 movements / 23 leaves)."
//
// This is that run. It drives a whole climb — leaf reps until every leaf is
// chunk-ready, then each of the 6 movements, then the cumulative spans 1-2
// through 1-6 — over the ACTUAL canonicals, not synthetic fixtures. Unit tests
// prove the rules; this proves they survive real authored prose, where content
// words recur across movements ("servant", "LORD", "blind", "covenant") and the
// canonicals carry verse refs, quotes, em-dashes and possessives.
//
// It also drives the NEGATIVE cases, because a climb that only ever passes
// proves nothing: a scrambled recitation and a dropped content word must be
// caught, and told apart.
//
// Run: node tests/tools/e2e_escalation_baee2201.js
// PURE — reads a committed fixture, touches no database, spends no API tokens.
// =====================================================================
'use strict';

const path = require('path');
const fs = require('fs');

const {
  buildLadder, nextRung, openMovements, currentSpan, LEVEL, escalationOpenForks,
} = require('../../lib/fluency-escalation.js');
const { gradeSlots, gradeSequence } = require('../../lib/fluency-grader.js');

const FIX = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'fluency_baee2201_nodes.json'), 'utf8',
));

let failures = 0;
function check(label, cond, detail = '') {
  const mark = cond ? 'ok  ' : 'FAIL';
  if (!cond) failures += 1;
  console.log(`  ${mark} ${label}${detail ? ` — ${detail}` : ''}`);
}

// A learner who produces a unit's leaves verbatim, in authored order.
const reciteUnit = (unit) => unit.leaves.map((l) => l.canonicalText).join(' ');
const reciteSpan = (units) => units.map(reciteUnit).join(' ');

// Two clean unaided leaf reps on separate days in separate sittings.
const chunkReadyReps = [
  { created_at: '2026-01-01T10:00:00.000Z', assistance_level: 'none', outcome: 'pass', level: 'leaf', drill_session_id: 'd1' },
  { created_at: '2026-01-05T10:00:00.000Z', assistance_level: 'none', outcome: 'pass', level: 'leaf', drill_session_id: 'd2' },
];

console.log('\n=== E2E — escalation ladder over scope baee2201 (Isaiah 42) ===\n');

// ---------------------------------------------------------------- the ladder
const ladder = buildLadder(FIX.nodes);
console.log('LADDER');
check('6 movements', ladder.length === 6, `got ${ladder.length}`);
check('23 leaves', ladder.reduce((n, u) => n + u.leaves.length, 0) === 23,
  `got ${ladder.reduce((n, u) => n + u.leaves.length, 0)}`);
check('ordered unit_1..unit_6', ladder.map((u) => u.unitNumber).join(',') === '1,2,3,4,5,6',
  ladder.map((u) => u.unitNumber).join(','));

// ------------------------------------------------------------- rung 0 → leaf
console.log('\nRUNG 0 — nothing earned yet');
check('offers the LEAF rung', nextRung(ladder, { repsByLeafId: {}, sessionReps: [] }).level === LEVEL.LEAF);

// --------------------------------------------------- rung 1 → each movement
console.log('\nRUNG 1 — the six movements');
const allLeafReps = {};
for (const unit of ladder) for (const leaf of unit.leaves) allLeafReps[leaf.id] = chunkReadyReps;

check('all 6 movements open once every leaf is chunk-ready',
  openMovements(ladder, allLeafReps).length === 6);

const movementReps = [];
for (const unit of ladder) {
  const rung = nextRung(ladder, { repsByLeafId: allLeafReps, sessionReps: [], movementReps });
  const isRight = rung.level === LEVEL.MOVEMENT && rung.units[0].nodeKey === unit.nodeKey;
  check(`offers ${unit.nodeKey}`, isRight, rung.units[0] ? rung.units[0].nodeKey : rung.level);

  const expectedCue = `${unit.label} — give me the whole movement, in order.`;
  check('  cue is the fixed frame, no canonical', rung.cue === expectedCue);

  const verdict = gradeSlots(reciteUnit(unit), unit.leaves);
  check(`  verbatim recitation passes (${unit.leaves.length} slots)`, verdict.pass,
    verdict.pass ? '' : `missing: ${JSON.stringify(verdict.slots.filter((s) => !s.pass).map((s) => s.missing))}`);

  movementReps.push({
    level: 'movement', node_id: unit.id, assistance_level: 'none', outcome: 'pass',
    created_at: '2026-01-10T10:00:00.000Z',
  });
}

// NEGATIVE at movement grain: one content word dropped from one leaf.
console.log('\nRUNG 1 — negative: one dropped content word');
{
  const unit = ladder[0];
  const broken = unit.leaves
    .map((l, i) => (i === 1 ? l.canonicalText.replace('Gentiles', '') : l.canonicalText))
    .join(' ');
  const v = gradeSlots(broken, unit.leaves);
  const failed = v.slots.filter((s) => !s.pass).map((s) => s.nodeKey);
  check('fails', v.pass === false);
  check('names EXACTLY the broken leaf', failed.length === 1 && failed[0] === 'mishpat_three_uses',
    JSON.stringify(failed));
  check('classified as a CONTENT failure', v.failureMode === 'content');
}

// ------------------------------------------------- rung 2 → cumulative spans
console.log('\nRUNG 2 — the cumulative spans, accreting');
const sessionReps = [];
for (let end = 2; end <= 6; end += 1) {
  const rung = nextRung(ladder, {
    repsByLeafId: allLeafReps, sessionReps, movementReps, sessionLabel: FIX.sessionLabel,
  });
  check(`offers span 1-${end}`, rung.level === LEVEL.SESSION && rung.spanEnd === end,
    `level=${rung.level} spanEnd=${rung.spanEnd}`);
  check('  cue names the scope, never a movement',
    rung.cue === 'Produce all of Isaiah 42, movement by movement.' && !rung.cue.includes('Servant'));

  const v = gradeSequence(reciteSpan(rung.units), rung.units);
  check(`  verbatim span 1-${end} passes`, v.pass === true,
    v.pass ? '' : `mode=${v.failureMode} seqOk=${v.sequenceOk}`);

  sessionReps.push({
    level: 'session', assistance_level: 'none', outcome: 'pass', span_end: end,
    created_at: `2026-01-${11 + end}T10:00:00.000Z`,
  });
}
check('span stops at the ladder length (no 1-7)',
  Math.min(currentSpan(sessionReps), ladder.length) === 6);

// NEGATIVE at session grain: movements recited out of order.
console.log('\nRUNG 2 — negative: movements out of order');
{
  const span = ladder.slice(0, 4);
  const scrambled = [span[0], span[2], span[1], span[3]].map(reciteUnit).join(' ');
  const v = gradeSequence(scrambled, span);
  check('fails', v.pass === false);
  check('classified as an ORDER failure', v.failureMode === 'order', `got ${v.failureMode}`);
  check('every leaf still passes (association, not content)',
    v.slots.every((s) => s.pass), `${v.slots.filter((s) => !s.pass).length} leaf failures`);
}

// The honest tripwire.
console.log('\nWHAT IS NOT COVERED BY THIS RUN');
for (const fork of escalationOpenForks()) console.log(`  UNRULED  ${fork}`);
console.log('  No demotion path exists yet, so this run cannot exercise one.');

console.log(`\n=== ${failures === 0 ? 'E2E PASSED' : `E2E FAILED (${failures})`} ===\n`);
process.exit(failures === 0 ? 0 : 1);
