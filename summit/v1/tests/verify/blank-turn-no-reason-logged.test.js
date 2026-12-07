// @covers L10
// Symptom: a coach-driven tutor turn came back blank (tool signal only) and the learner saw "we hit a snag"
// on every resend (2026-12-07). Nothing recorded what the tutor was told or what it said it was doing,
// so the cause could not be diagnosed. This checks the forensics the blank-turn row now carries.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
// server.js cannot be required in the cloud (Sentry), so lift the two pure functions out of the source.
const start = src.indexOf('function clipForensic(');
const end = src.indexOf('// Pure + exported so the boundary is unit-tested', start);
assert.ok(start > 0 && end > start, 'emptyTurnForensics not found in server.js');
const ctx = {};
vm.runInNewContext(src.slice(start, end) + '\nthis.emptyTurnForensics = emptyTurnForensics;', ctx);
const f = ctx.emptyTurnForensics;

test('records the tutor end_loop payload and the coach move + block it was given', () => {
  const r = f({
    endLoopInput: { close_type: 'incomplete_session', brief_summary: 'built u2 s1 s2', tier: 3 },
    coachPlan: { block: '## COACH MOVE\nBring X', plan: { move: { kind: 'add_next', step_key: 'u2_s3', element: 'less output', counts: { n: 5 } } } },
    messageCount: 27,
  });
  assert.strictEqual(r.endLoop.close_type, 'incomplete_session');
  assert.strictEqual(r.endLoop.brief_summary, 'built u2 s1 s2');
  assert.strictEqual(r.coach.driven, true);
  assert.strictEqual(r.coach.move_kind, 'add_next');
  assert.match(r.coach.block, /Bring X/);
  assert.strictEqual(r.messageCount, 27);
});

test('an undriven turn and missing payload are recorded as such, and never throw', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(f({ endLoopInput: null, coachPlan: null }).coach)), { driven: false });
  assert.strictEqual(f({}).endLoop, null);
  assert.doesNotThrow(() => f({ endLoopInput: { brief_summary: 5 }, coachPlan: { block: 7 } }));
});

test('both empty-turn rows attach the forensics', () => {
  const n = (src.match(/\.\.\.emptyTurnForensics\(/g) || []).length;
  assert.strictEqual(n, 2, 'salvaged and rejected empty-turn rows must both carry forensics');
});
