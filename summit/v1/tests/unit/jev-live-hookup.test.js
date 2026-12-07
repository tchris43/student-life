// Jev live hookup (Taylor 2026-12-04): the move block for the tutor, drive fail-soft, and the
// background scorer's store + privacy floor. Fake Jev throughout; the real one is only reachable
// from a machine with the TypeSafe key.
const test = require('node:test');
const assert = require('node:assert');
const { moveBlock, planDrive } = require('../../lib/coach/project-coach-drive.js');
const { scoreAndStore } = require('../../lib/probe/jev-score-live.js');

test('a challenge move names the element and keeps the canonical link private', () => {
  const b = moveBlock({ kind: 'challenge', element: 'the loop', canonical: 'it repeats until done' });
  assert.match(b, /Challenge them on "the loop"/);
  assert.match(b, /never say it/);
  assert.match(b, /reading back|read back|reading/i);
});

test('every move kind the coach can pick has wording; an unknown kind has none', () => {
  for (const k of ['challenge', 'add', 'add_next', 'combine', 'close_principle', 'bridge_forward']) {
    assert.ok(moveBlock({ kind: k, element: 'x', canonical: 'y' }), k);
  }
  assert.strictEqual(moveBlock({ kind: 'nope' }), null);
  assert.strictEqual(moveBlock(null), null);
});

test('drive fails soft: a Jev failure gives no block, never a throw', async () => {
  const deps = { jevAsk: async () => { throw new Error('boom'); }, db: { getLatestProjectCoachTurn: async () => null, insertProjectCoachTurn: async () => true } };
  const out = await planDrive({ sessionId: 's', messages: [{ role: 'user', content: 'hi' }], master: null, sessionIndex: 1 }, deps);
  assert.strictEqual(out, null);
});

test('drive can be switched off', async () => {
  process.env.PROJECT_COACH_DRIVE = '0';
  try {
    assert.strictEqual(await planDrive({}, {}), null);
  } finally { delete process.env.PROJECT_COACH_DRIVE; }
});

test('scoring sends nothing to Jev when the learner names cannot be read', async () => {
  let asked = false;
  const out = await scoreAndStore({ sessionId: 's', transcript: [], payload: {} }, {
    jevAsk: async () => { asked = true; return {}; },
    db: { getLearnerNamesForSession: async () => null, upsertStepVerdicts: async () => true },
  });
  assert.strictEqual(out.skipped, 'names_unavailable');
  assert.strictEqual(asked, false);
});

test('scoring can be switched off', async () => {
  process.env.JEV_SCORING = '0';
  try {
    assert.deepStrictEqual(await scoreAndStore({}, {}), { skipped: 'off' });
  } finally { delete process.env.JEV_SCORING; }
});

test('an old-shape payload with no scoring path stores nothing', async () => {
  let stored = false;
  const out = await scoreAndStore({ sessionId: 's', transcript: [], payload: { decomposition: [] } }, {
    jevAsk: async () => ({}),
    db: { getLearnerNamesForSession: async () => ['Sam'], upsertStepVerdicts: async () => { stored = true; return true; } },
  });
  assert.strictEqual(out.skipped, 'no_scoring_path');
  assert.strictEqual(stored, false);
});

const { settleReply } = require('../../lib/coach/project-coach-watch.js');
const coachLib = require('../../lib/coach/project-coach.js');

function fakePlan() {
  const bank = coachLib.loadBank();
  const rules = coachLib.loadRules();
  const pstate = { built_so_far: [{ step_key: 'a', words: 'the loop repeats' }], linked: {}, in_play: [] };
  return {
    session_id: 's', turn_no: 2, unit_id: 'u1', pace: 'normal', jev_model: 'm', move: { kind: 'add', element: 'the base case' },
    _ctx: { bank, rules, node: { unit_id: 'u1', scoring_path: [] }, pstate, learnerTurns: [{ content: 'the loop repeats' }] },
  };
}
const failing = async (qs) => Object.fromEntries(Object.keys(qs).map((k) => [k, { noul: 0.1 }]));
const passing = async (qs) => Object.fromEntries(Object.keys(qs).map((k) => [k, { noul: 0.95 }]));

test('a draft that fails twice is replaced by the bank template, after max_regen rewrites', async () => {
  const logged = [];
  let regens = 0;
  const plan = fakePlan();
  const r = await settleReply({ plan, draft: '⟦1/2⟧ draft one', regenerate: async () => { regens += 1; return 'another draft'; } },
    { jevAsk: failing, db: { insertProjectCoachTurn: async (row) => logged.push(row) } });
  assert.strictEqual(r.outcome, 'fallback_template');
  assert.strictEqual(regens, plan._ctx.rules.max_regen);
  assert.match(r.text, /^⟦1\/2⟧ /);
  assert.match(r.text, /the base case/);
  assert.strictEqual(logged.length, 1);
  assert.strictEqual(logged[0].state, null);
});

test('a draft that passes is sent as written with no rewrite', async () => {
  let regens = 0;
  const r = await settleReply({ plan: fakePlan(), draft: 'good draft', regenerate: async () => { regens += 1; return 'x'; } },
    { jevAsk: passing, db: { insertProjectCoachTurn: async () => true } });
  assert.strictEqual(r.text, 'good draft');
  assert.strictEqual(r.outcome, 'passed');
  assert.strictEqual(regens, 0);
});

test('a rewrite that passes replaces the draft', async () => {
  let n = 0;
  const jev = async (qs) => (n++ === 0 ? failing(qs) : passing(qs));
  const r = await settleReply({ plan: fakePlan(), draft: 'bad', regenerate: async () => 'better' },
    { jevAsk: jev, db: { insertProjectCoachTurn: async () => true } });
  assert.strictEqual(r.text, 'better');
  assert.strictEqual(r.outcome, 'passed_after_regen');
});

test('a Jev outage lets the original draft through, never blocks the student', async () => {
  const r = await settleReply({ plan: fakePlan(), draft: 'as written', regenerate: async () => 'x' },
    { jevAsk: async () => { throw new Error('down'); }, db: { insertProjectCoachTurn: async () => true } });
  assert.strictEqual(r.text, 'as written');
});

test('a quote the learner never wrote fails the read-back check even when Jev passes', async () => {
  let regens = 0;
  const r = await settleReply({ plan: fakePlan(), draft: 'You said "the moon is a cheese wheel" earlier.', regenerate: async () => { regens += 1; return 'You said "the loop repeats".'; } },
    { jevAsk: passing, db: { insertProjectCoachTurn: async () => true } });
  assert.strictEqual(r.outcome, 'passed_after_regen');
  assert.strictEqual(regens, 1);
});

test('the logged row says where the wait went: plan, draft, each check, each rewrite, settle', async () => {
  const logged = [];
  await settleReply({ plan: fakePlan(), draft: 'bad', timing: { plan_ms: 120, draft_ms: 30000, thinking_chars: 900 }, regenerate: async () => 'better' },
    { jevAsk: (() => { let n = 0; return async (qs) => (n++ === 0 ? failing(qs) : passing(qs)); })(), db: { insertProjectCoachTurn: async (row) => logged.push(row) } });
  const t = logged[0].gate.timing;
  assert.strictEqual(t.plan_ms, 120);
  assert.strictEqual(t.draft_ms, 30000);
  assert.strictEqual(typeof t.settle_ms, 'number');
  assert.strictEqual(typeof logged[0].gate.attempts[0].check_ms, 'number');
  assert.strictEqual(typeof logged[0].gate.attempts[0].regen_ms, 'number');
});
