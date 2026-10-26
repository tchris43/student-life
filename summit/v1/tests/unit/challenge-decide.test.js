// Challenge mode's decide (lib/probe/modes/challenge/decide.js): it asks Jev the typed
// questions and hands back exactly the decision chooseAction reads (CM-15a).
// Every test uses a fake jevAsk, so none of them proves Jev judges a real message well;
// that needs an eval on recorded messages. The fixture test replays values recorded in
// the 2026-10-21 prototype run, which logged the MAPPED decision, not Jev's raw answers.
//
// Run: node --test tests/unit/challenge-decide.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { decide, INTENTS } = require('../../lib/probe/modes/challenge/decide.js');
const { STAGES } = require('../../lib/probe/modes/challenge/policy.js');
const { JevUnavailableError } = require('../../lib/jev.js');
const run = require('../../prototype/interview/runs/2026-10-21-jordan-test/interview.json');

const S = (id) => STAGES.findIndex((s) => s.id === id);
const iv = (stage) => ({ stage: S(stage), stageTurns: 0, stuckRun: 0, aloud: {}, bestRung: null });
const PROBLEM = { title: 'Pair sum', statement: 'Find a pair summing to k.', constraints: ['n <= 1e5'], approaches: ['nested loops', 'hash set'] };
const HISTORY = [{ role: 'interviewer', text: 'How would you start?' }, { role: 'student', text: 'Two nested loops, so that is O(n).' }];
const ctx = (extra = {}) => ({ history: HISTORY, problem: PROBLEM, code: '', ...extra });

// A fake Jev that answers every question it is asked (as the real door guarantees),
// using `given` where it names the question and a neutral answer otherwise.
function fakeJev(given = {}) {
  const calls = [];
  const jevAsk = async (questions, input) => {
    calls.push({ questions, input });
    const out = {};
    for (const [name, q] of Object.entries(questions)) {
      if (name in given) out[name] = given[name];
      else if (q.type === 'noul') out[name] = { type: 'noul', noul: 0.5 };
      else if (q.type === 'choice') out[name] = { type: 'choice', choice: 'other', probabilities: { other: 1 } };
      else out[name] = { type: 'score', score: 0 };
    }
    return out;
  };
  return { jevAsk, calls };
}
const noul = (p) => ({ type: 'noul', noul: p });

test("given Jev's answers, then they map onto chooseAction's input", async () => {
  const { jevAsk } = fakeJev({
    intent: { type: 'choice', choice: 'stage_answer', probabilities: { stage_answer: 0.8 } },
    asks_interviewer: noul(0.1), committed: noul(0.9), mid_thought: noul(0.2),
    stuck: noul(0.3), slip: noul(0.85), thinking_aloud: noul(0.7),
    rung: { type: 'score', score: 1.4 },
  });
  const d = await decide(iv('approach'), ctx(), jevAsk);
  assert.deepStrictEqual(d, { intent: 'stage_answer', question: 0.1, committed: 0.9, mid: 0.2, stuck: 0.3, slip: 0.85, aloud: 0.7, rung: 1.4 });
});

test('given an intent Jev returns that is not on the list, then it reads as other', async () => {
  const { jevAsk } = fakeJev({ intent: { type: 'choice', choice: 'flirting', probabilities: { flirting: 1 } } });
  const d = await decide(iv('approach'), ctx(), jevAsk);
  assert.strictEqual(d.intent, 'other');
});

for (const stage of ['clarify', 'tests', 'implement']) {
  test(`given the ${stage} stage, which does not ask about rung, then rung is null, not 0`, async () => {
    const { jevAsk, calls } = fakeJev();
    const d = await decide(iv(stage), ctx(), jevAsk);
    assert.strictEqual(calls.length, 1);
    assert.ok(!('rung' in calls[0].questions), 'rung was asked');
    assert.strictEqual(d.rung, null);
  });
}

for (const stage of ['approach', 'why', 'optimize']) {
  test(`given the ${stage} stage, then rung is asked and its score comes back`, async () => {
    const { jevAsk, calls } = fakeJev({ rung: { type: 'score', score: 2 } });
    const d = await decide(iv(stage), ctx(), jevAsk);
    assert.strictEqual(calls.length, 1, 'Jev was not asked');
    assert.strictEqual(calls[0].questions.rung.type, 'score');
    assert.strictEqual(d.rung, 2);
  });
}

test('given any stage, then every signal chooseAction reads has a typed question, slip included', async () => {
  const { jevAsk, calls } = fakeJev();
  await decide(iv('why'), ctx(), jevAsk);
  assert.strictEqual(calls.length, 1, 'Jev was not asked');
  const q = calls[0].questions;
  assert.strictEqual(q.intent.type, 'choice');
  for (const name of ['asks_interviewer', 'committed', 'mid_thought', 'stuck', 'slip', 'thinking_aloud']) {
    assert.strictEqual(q[name] && q[name].type, 'noul', name);
  }
});

test('given the interview, then Jev gets the current stage, recent history, problem and code', async () => {
  const long = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'student' : 'interviewer', text: 'turn ' + i }));
  const { jevAsk, calls } = fakeJev();
  await decide(iv('why'), ctx({ history: long, code: 'def f(): pass' }), jevAsk);
  assert.strictEqual(calls.length, 1, 'Jev was not asked');
  const input = calls[0].input;
  assert.strictEqual(input.stage.id, 'why');
  assert.deepStrictEqual(input.history, long.slice(-8));
  assert.strictEqual(input.problem.statement, PROBLEM.statement);
  assert.strictEqual(input.code, 'def f(): pass');
});

test('given Jev is unavailable, then decide throws and returns no default decision', async () => {
  const jevAsk = async () => { throw new JevUnavailableError('timeout'); };
  await assert.rejects(decide(iv('approach'), ctx(), jevAsk), JevUnavailableError);
});

// Decision fixtures from the exported prototype run (the ticket's "done when").
// The log keeps committed as `done` and mid-thought as `still`. The run predates the current
// intent list: its 6 `ready` intents are off-list now and read as other.
const recorded = run.log.filter((e) => e.engine === 'Jev (local server)');
test(`given the ${recorded.length} decisions recorded in the 2026-10-21 prototype run, then decide reproduces each`, async () => {
  assert.ok(recorded.length > 10, 'fixture run has too few Jev decisions');
  for (const e of recorded) {
    const { jevAsk } = fakeJev({
      intent: { type: 'choice', choice: e.intent, probabilities: { [e.intent]: 1 } },
      committed: noul(e.done), mid_thought: noul(e.still), stuck: noul(e.stuck), thinking_aloud: noul(e.aloud),
      ...(e.rung != null ? { rung: { type: 'score', score: e.rung } } : {}),
    });
    const d = await decide(iv(e.stage), ctx(), jevAsk);
    const where = `turn ${e.at} (${e.stage})`;
    assert.strictEqual(d.intent, Object.hasOwn(INTENTS, e.intent) ? e.intent : 'other', where);
    assert.strictEqual(d.committed, e.done, where);
    assert.strictEqual(d.mid, e.still, where);
    assert.strictEqual(d.stuck, e.stuck, where);
    assert.strictEqual(d.aloud, e.aloud, where);
    // Rung is only asked in approach / why / optimize; the run logged one elsewhere too.
    if (e.rung != null && ['approach', 'why', 'optimize'].includes(e.stage)) assert.strictEqual(d.rung, e.rung, where);
  }
});
