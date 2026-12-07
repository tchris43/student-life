// @covers L10
// Symptom: on a coach-driven project turn the tutor sent only a silent "end session" signal (zero words) while
// the coach said "bring in the next idea"; the learner saw "we hit a snag" on every resend (2026-12-07).
// Ruling (Taylor 2026-12-07): the tutor only words the question. It is NOT given the ability to end the session.
// The coach ends it, in code, when every principle planned for this session is closed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const coach = require('../../lib/coach/project-coach.js');

const closed = { resolution: 'closed' };
const open = { resolution: 'open' };

test('the coach says the session is done only when every principle planned for it is closed', () => {
  assert.strictEqual(typeof coach.sessionDone, 'function', 'coach.sessionDone does not exist yet');
  const units = ['u1', 'u2'];
  assert.strictEqual(coach.sessionDone({ units, state: { principles: { u1: closed, u2: closed } } }), true);
  assert.strictEqual(coach.sessionDone({ units, state: { principles: { u1: closed, u2: open } } }), false);
  assert.strictEqual(coach.sessionDone({ units, state: { principles: { u1: closed } } }), false, 'a principle never started is not closed');
  assert.strictEqual(coach.sessionDone({ units: [], state: { principles: {} } }), false, 'no plan is never "done"');
  assert.strictEqual(coach.sessionDone({ units, state: null }), false);
});

test('a coach-driven turn is not offered the end_loop tool', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const i = src.indexOf("callOptions.tools = [getEndLoopTool()]");
  assert.ok(i > 0, 'loop-phase tool assignment not found');
  const around = src.slice(Math.max(0, i - 200), i + 200);
  assert.match(around, /coachPlan/, 'the loop-phase tool list does not depend on the coach plan: a driven turn still gets end_loop');
});

// The coach closes when done: planDrive reports sessionDone and swaps the move block for the close block.
test('planDrive tells the tutor to pose the closing problem when every planned principle is closed', async () => {
  const watch = require('../../lib/coach/project-coach-watch.js');
  const drive = require('../../lib/coach/project-coach-drive.js');
  const ctxMod = require('../../lib/project-session-context.js');
  const master = { curriculum: [{ session_index: 1, units: ['u1'] }], decomposition: [{ unit_id: 'u1', scoring_path: [{ kind: 'derivable', step_key: 's1', element: 'e', canonical: 'c' }] }] };
  const units = ctxMod.buildProjectSessionContext({ master, sessionIndex: 1 }).context.curriculum_this_session.units;
  assert.deepStrictEqual(units, ['u1'], 'fixture: the session plan should be exactly u1');
  const real = watch.observeTurn;
  try {
    for (const [resolution, wantDone] of [['closed', true], ['open', false]]) {
      watch.observeTurn = async () => ({ state: { principles: { u1: { resolution } } }, move: { kind: 'add', element: 'x', counts: {} } });
      const plan = await drive.planDrive({ sessionId: 's', messages: [], master, sessionIndex: 1 }, {});
      assert.strictEqual(plan.sessionDone, wantDone, `resolution ${resolution}`);
      if (wantDone) {
        assert.match(plan.block, /closing application problem/);
        assert.match(plan.block, /cannot end the session/);
      } else {
        assert.doesNotMatch(plan.block, /closing application problem/);
      }
    }
  } finally { watch.observeTurn = real; }
});

test('the server arms the close itself, only from the coach saying done', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const i = src.indexOf("source: 'coach_close'");
  assert.ok(i > 0, 'server never arms a coach close');
  assert.match(src.slice(Math.max(0, i - 700), i), /coachPlan\.sessionDone === true/);
});

// Symptom (staging smoke test 2026-12-07): the closing message showed the typed word "end_loop", then
// "Wait, let me try that again.", then a canned line that dropped the problem. The tutor no longer has the tool
// but still types the word, and the quality check (skipped only when end_loop fired) judged the closing turn.
test('a typed end_loop never reaches the learner', () => {
  const { stripTypedEndSignal } = require('../../lib/coach/project-coach-drive.js');
  assert.strictEqual(typeof stripTypedEndSignal, 'function');
  assert.strictEqual(stripTypedEndSignal('Work out how many workers.\n\nend_loop'), 'Work out how many workers.');
  assert.strictEqual(stripTypedEndSignal('Work it out. `end_loop(transfer_problem)`'), 'Work it out.');
  assert.strictEqual(stripTypedEndSignal('No signal here.'), 'No signal here.');
});

test("the coach's closing turn is held and is not put through the teaching-turn check", () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.match(src, /coachPlan\.sessionDone === true\);\r?\n/, 'closing turn is not held');
  assert.match(src, /!endLoopDetected && coachPlan\.sessionDone !== true/, 'closing turn still goes through settleReply');
  assert.match(src, /projectDrive\.stripTypedEndSignal\(fullResponse\)/, 'typed end_loop is not stripped');
});

// Symptom (staging rerun 2026-12-07): on a teaching turn the typed "end_loop" flashed on screen and stayed in the
// saved message, because the retry path kept a copy of the draft from before the cleanup.
test('a streamed reply never shows end_loop, even split across chunks', () => {
  const { makeEndSignalFilter } = require('../../lib/coach/project-coach-drive.js');
  for (const chunks of [['Pose it. end_loop'], ['Pose it. end_', 'loop'], ['Pose it. `end', '_loop(transfer', '_problem)`'], ['Pose ', 'it.']]) {
    const f = makeEndSignalFilter();
    let out = '';
    for (const c of chunks) out += f.push(c);
    out += f.flush();
    assert.doesNotMatch(out, /end_?loop/i, JSON.stringify(chunks));
    assert.match(out.trim(), /^Pose it\.$/, JSON.stringify(chunks));
  }
  const f = makeEndSignalFilter();
  assert.strictEqual(f.push('the end') + f.flush(), 'the end', 'ordinary text ending like the word is not lost');
});

test('the draft copy kept for the retry path is cleaned before it is kept', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const i = src.indexOf('const draftShown = fullResponse;');
  assert.ok(i > 0);
  assert.match(src.slice(Math.max(0, i - 400), i), /stripTypedEndSignal\(fullResponse\)/, 'draftShown is copied before the strip');
  assert.match(src, /endSignalFilter\.push\(thinkingStripper\.push\(ev\.text\)\)/, 'streamed text is not filtered');
});

// Symptom (staging rerun 2026-12-07): on a "combine" turn the tutor posed the closing problem early, and the real
// closing turn then reused it. A teaching turn must tell the tutor the coach decides when the session ends.
test('a teaching-turn block forbids posing the closing problem early', () => {
  const { moveBlock } = require('../../lib/coach/project-coach-drive.js');
  for (const kind of ['challenge', 'add', 'add_next', 'combine', 'close_principle', 'bridge_forward']) {
    const b = moveBlock({ kind, element: 'x', counts: {} });
    assert.match(b, /Do not pose a closing or final problem this turn/, kind);
  }
});
