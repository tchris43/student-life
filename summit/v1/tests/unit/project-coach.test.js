// Project coach on Jev (#397, WATCH ONLY): Jev decides, code counts and picks the move.
// Cases are Scott's three element states (engaged x linked), his single-reply close, the
// gate (G2 + read-back + fallback), and the watch shell's promise never to throw.
//
// Run: node --test tests/unit/project-coach.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const coach = require('../../lib/coach/project-coach.js');
const { observeTurn, sliceByPrinciple } = require('../../lib/coach/project-coach-watch.js');

const bank = coach.loadBank();
const rules = coach.loadRules();
const normal = coach.paceRules(rules, 'normal');

// Made-up principle (Scott's closing-the-books example from #380, three links).
const books = {
  unit_id: 'u1',
  canonical_branch: { reasoning: 'Closing carries this year into next: income closes into RE, ending RE opens next year, ending cash lands on the balance sheet.' },
  scoring_path: [
    { kind: 'input', step_key: 'u1_s0', prompt: 'vocab' },
    { kind: 'derivable', step_key: 's1', element: 'net income at year end', canonical: 'Net income closes into retained earnings.' },
    { kind: 'derivable', step_key: 's2', element: "this year's ending retained earnings", canonical: "Ending RE is next year's opening RE." },
    { kind: 'derivable', step_key: 's3', element: 'ending cash', canonical: 'Ending cash lands on the balance sheet.' },
  ],
};
const noul = (v) => ({ type: 'noul', noul: v });

function readsFor(pstate, answers, reply = 'reply') {
  return coach.applyReader({ node: books, pstate, rules, answers, turn: 1, learnerReply: reply });
}

test('given a first reply, when the principle starts, then only the first element is in play', () => {
  const s = coach.initPrincipleState(books, normal);
  assert.deepStrictEqual(s.in_play, ['s1']);
  assert.strictEqual(s.resolution, 'open');
});

test('given engaged but not linked, when code decides, then it challenges that element', () => {
  const s = coach.initPrincipleState(books, normal);
  const r = readsFor(s, { engaged__s1: noul(0.9), linked__s1: noul(0.2) });
  const d = coach.decide({ node: books, pstate: r.pstate, reads: r.reads, rules, pace: normal });
  assert.strictEqual(d.move.kind, 'challenge');
  assert.strictEqual(d.move.step_key, 's1');
  assert.strictEqual(d.move.counts.linked, 0);
});

test('given not engaged, when code decides, then it adds (re-presents) that element', () => {
  const s = coach.initPrincipleState(books, normal);
  const r = readsFor(s, { engaged__s1: noul(0.1), linked__s1: noul(0.1) });
  const d = coach.decide({ node: books, pstate: r.pstate, reads: r.reads, rules, pace: normal });
  assert.strictEqual(d.move.kind, 'add');
  assert.strictEqual(d.move.step_key, 's1');
});

test('given engaged and linked, when code decides, then the link is baked in and the next element is added', () => {
  const s = coach.initPrincipleState(books, normal);
  const r = readsFor(s, { engaged__s1: noul(0.9), linked__s1: noul(0.9) }, 'income goes into RE');
  assert.deepStrictEqual(r.newlyLinked, ['s1']);
  const d = coach.decide({ node: books, pstate: r.pstate, reads: r.reads, rules, pace: normal });
  assert.strictEqual(d.move.kind, 'add_next');
  assert.strictEqual(d.move.step_key, 's2');
  assert.deepStrictEqual(d.pstate.in_play, ['s1', 's2']);
  assert.deepStrictEqual(d.pstate.built_so_far, [{ step_key: 's1', words: 'income goes into RE' }]);
});

test('given a produced link, when a later reply scores it low, then it stays produced', () => {
  const s = coach.initPrincipleState(books, normal);
  const first = readsFor(s, { linked__s1: noul(0.9) });
  const later = readsFor(first.pstate, { linked__s2: noul(0.1) });
  assert.ok(later.pstate.linked.s1);
  assert.ok(!('linked__s1' in coach.readerRequests({ node: books, pstate: first.pstate, rules, bank, learnerReply: 'x', learnerSaid: ['x'] })[0].questions));
});

test('given a reply that states a later link early, when read, then it counts and joins play', () => {
  const s = coach.initPrincipleState(books, normal);
  const r = readsFor(s, { linked__s3: noul(0.8) });
  assert.deepStrictEqual(r.newlyLinked, ['s3']);
  assert.ok(r.pstate.in_play.includes('s3'));
});

test('given every link produced, when the close reply lists them without tying together, then combine, not close', () => {
  let s = coach.initPrincipleState(books, normal);
  s = readsFor(s, { linked__s1: noul(0.9), linked__s2: noul(0.9), linked__s3: noul(0.9) }).pstate;
  const reqs = coach.readerRequests({ node: books, pstate: s, rules, bank, learnerReply: 'all three', learnerSaid: ['a', 'all three'] });
  assert.deepStrictEqual(reqs.map((r) => r.name), ['reader', 'close']);
  const listOnly = { close: noul(0.56), linked__s1: noul(0.9), linked__s2: noul(0.9), linked__s3: noul(0.9) };
  const d = coach.decide({ node: books, pstate: s, reads: {}, rules, pace: normal, closeAnswers: listOnly });
  assert.strictEqual(d.move.kind, 'combine');
  assert.strictEqual(d.pstate.resolution, 'open');
});

test('given a combining reply that ties all links and passes C2, when decided, then the principle closes', () => {
  let s = coach.initPrincipleState(books, normal);
  s = readsFor(s, { linked__s1: noul(0.9), linked__s2: noul(0.9), linked__s3: noul(0.9) }).pstate;
  const full = { close: noul(0.92), linked__s1: noul(0.9), linked__s2: noul(0.8), linked__s3: noul(0.9) };
  const d = coach.decide({ node: books, pstate: s, reads: {}, rules, pace: normal, closeAnswers: full });
  assert.strictEqual(d.move.kind, 'close_principle');
  assert.strictEqual(d.pstate.resolution, 'closed');
  // ...and a link missing from that same reply blocks the close even with C2 high.
  const missing = { ...full, linked__s2: noul(0.3) };
  assert.strictEqual(coach.decide({ node: books, pstate: s, reads: {}, rules, pace: normal, closeAnswers: missing }).move.kind, 'combine');
});

test('given an engaged score in the noise band, when the band mode changes, then the route follows the config', () => {
  const s = coach.initPrincipleState(books, normal);
  const ans = { engaged__s1: noul(0.56), linked__s1: noul(0.1) };
  const half = readsFor(s, ans);
  assert.strictEqual(half.reads.s1.engaged_weight, 0.5);
  assert.strictEqual(coach.decide({ node: books, pstate: half.pstate, reads: half.reads, rules, pace: normal }).move.kind, 'challenge');
  const ignore = { ...rules, engaged_band: { low: 0.52, mode: 'ignore' } };
  const r2 = coach.applyReader({ node: books, pstate: s, rules: ignore, answers: ans, turn: 1, learnerReply: 'x' });
  assert.strictEqual(coach.decide({ node: books, pstate: r2.pstate, reads: r2.reads, rules: ignore, pace: normal }).move.kind, 'add');
});

test('given the fast pace, when challenges run out, then code moves on sooner and adds two elements', () => {
  const fast = coach.paceRules(rules, 'fast');
  let s = coach.initPrincipleState(books, fast);
  assert.deepStrictEqual(s.in_play, ['s1', 's2']);
  const ans = { engaged__s1: noul(0.9), linked__s1: noul(0.2), engaged__s2: noul(0.9), linked__s2: noul(0.2) };
  let r = readsFor(s, ans);
  let d = coach.decide({ node: books, pstate: r.pstate, reads: r.reads, rules, pace: fast });
  assert.strictEqual(d.move.kind, 'challenge');
  d = coach.decide({ node: books, pstate: d.pstate, reads: r.reads, rules, pace: fast });
  assert.strictEqual(d.move.kind, 'challenge');
  assert.strictEqual(d.move.step_key, 's2');
  d = coach.decide({ node: books, pstate: d.pstate, reads: r.reads, rules, pace: fast });
  assert.strictEqual(d.move.kind, 'add_next');
  assert.strictEqual(coach.paceRules(rules, 'nonsense').level, 'normal');
});

test('given any Jev request, when built, then learner words and drafts stay out of the question text', () => {
  const secret = 'MY-OWN-WORDS-123';
  let s = coach.initPrincipleState(books, normal);
  s = readsFor(s, { linked__s1: noul(0.9) }, secret).pstate;
  const all = [
    ...coach.readerRequests({ node: books, pstate: s, rules, bank, learnerReply: secret, learnerSaid: [secret] }),
    coach.tiedRequest({ node: books, newlyLinked: ['s1'], bank, learnerReply: secret }),
    coach.gateRequest({ bank, rules, node: books, pstate: s, draft: secret }),
  ];
  for (const r of all) {
    assert.ok(r.problem.includes(secret), `${r.name} carries the words in problem`);
    for (const q of Object.values(r.questions)) assert.ok(!q.instructions.includes(secret), `${r.name} question text`);
  }
});

test('given Scott\'s Q1 wording, when filled, then <element> is replaced by the element and the text is otherwise his', () => {
  const s = coach.initPrincipleState(books, normal);
  const q = coach.readerRequests({ node: books, pstate: s, rules, bank, learnerReply: 'x', learnerSaid: ['x'] })[0].questions.engaged__s1;
  assert.ok(q.instructions.startsWith('Does learner_reply engage net income at year end — work with it'));
  assert.ok(!q.instructions.includes('<element>'));
});

test('given nothing built yet, when the gate is built, then there is no G2 question; with links built, a low G2 fails', () => {
  const s = coach.initPrincipleState(books, normal);
  assert.strictEqual(coach.gateRequest({ bank, rules, node: books, pstate: s, draft: 'd' }), null);
  const built = readsFor(s, { linked__s1: noul(0.9) }).pstate;
  assert.ok(coach.gateRequest({ bank, rules, node: books, pstate: built, draft: 'd' }).questions.integration);
  assert.deepStrictEqual(coach.gateFailures({ rules, answers: { integration: noul(0.26) } }), ['not_integrating']);
  assert.deepStrictEqual(coach.gateFailures({ rules, answers: { integration: noul(0.96) } }), []);
});

test('given a quoted read-back, when the words are not the learner\'s, then code flags it', () => {
  const learner = ['I think net income just goes into retained earnings at the end'];
  assert.ok(coach.readBackCheck('You said "net income just goes into retained earnings". Now...', learner).ok);
  const bad = coach.readBackCheck('You said "income closes into equity forever". Now...', learner);
  assert.deepStrictEqual(bad.unmatched, ['income closes into equity forever']);
});

test('given the gate failed, when code writes the fallback, then it reads back only learner words and names the element', () => {
  const s = readsFor(coach.initPrincipleState(books, normal), { linked__s1: noul(0.9) }, 'income goes into RE').pstate;
  const t = coach.fallbackTurn({ bank, pstate: s, element: 'ending cash' });
  assert.strictEqual(t, 'You\'ve said "income goes into RE". Now look at ending cash. How does that relate to what you\'ve built?');
});

// ---- the watch shell ----

const master = { curriculum: [{ session_index: 1, units: ['u1'] }], decomposition: [books] };
function fakeDb() {
  const rows = [];
  return {
    rows,
    getLatestProjectCoachTurn: async () => [...rows].reverse().find((r) => r.state) || null,
    insertProjectCoachTurn: async (r) => { rows.push(r); return true; },
  };
}

test('given tutor markers, when learner turns are sliced, then each belongs to the principle it answered', () => {
  const s = sliceByPrinciple([
    { role: 'assistant', content: '⟦1/2⟧ open' }, { role: 'user', content: 'a' },
    { role: 'assistant', content: '⟦2/2⟧ next' }, { role: 'user', content: 'b' },
  ]);
  assert.deepStrictEqual(s, [{ idx: 1, content: 'a' }, { idx: 2, content: 'b' }]);
});

test('given Jev is down, when the watcher runs, then it writes an error row and never throws', async () => {
  const db = fakeDb();
  const jevAsk = async () => { const e = new Error('x'); e.reason = 'timeout'; throw e; };
  const out = await observeTurn({ sessionId: 's', messages: [{ role: 'assistant', content: '⟦1/1⟧ hi' }, { role: 'user', content: 'r' }], reply: 'next', master, sessionIndex: 1 }, { jevAsk, db });
  assert.strictEqual(out.error, 'timeout');
  assert.strictEqual(db.rows.length, 1);
});

test('given two turns, when the watcher runs, then the count carries over from the stored state', async () => {
  const db = fakeDb();
  let calls = 0;
  const jevAsk = async (qs) => (calls++, Object.fromEntries(Object.keys(qs).map((k) => [k, noul(k === 'linked__s1' || k === 'engaged__s1' || k.startsWith('tied') || k === 'integration' ? 0.9 : 0.1)])));
  const t1 = [{ role: 'assistant', content: '⟦1/1⟧ open' }, { role: 'user', content: 'income closes into RE' }];
  const a = await observeTurn({ sessionId: 's', messages: t1, reply: 'Good. Now ending RE?', master, sessionIndex: 1 }, { jevAsk, db });
  assert.strictEqual(a.move.kind, 'add_next');
  assert.strictEqual(calls, 3, 'reader, tied, gate');
  const t2 = [...t1, { role: 'assistant', content: 'Good. Now ending RE?' }, { role: 'user', content: 'no idea' }];
  const b = await observeTurn({ sessionId: 's', messages: t2, reply: 'ok', master, sessionIndex: 1 }, { jevAsk, db });
  assert.strictEqual(b.state.principles.u1.linked.s1.turn, 1);
  assert.strictEqual(b.move.counts.linked, 1);
});

test('given a principle with no scoring_path, when the watcher runs, then it skips without calling Jev', async () => {
  const db = fakeDb();
  let called = 0;
  const bare = { curriculum: [{ session_index: 1, units: ['u9'] }], decomposition: [{ unit_id: 'u9' }] };
  const out = await observeTurn({ sessionId: 's', messages: [{ role: 'user', content: 'r' }], reply: 'x', master: bare, sessionIndex: 1 }, { jevAsk: async () => { called++; return {}; }, db });
  assert.strictEqual(out.skipped, 'no_scoring_path');
  assert.strictEqual(called, 0);
});

test('given a quote inside the tutor\'s own example, when read-back is checked, then it is not a read-back', () => {
  const learner = ['I think the pieces keep shrinking'];
  const ex = 'Picture the office manager asking around, and the intern says "I don\'t know where it went". What would you check first?';
  assert.ok(coach.readBackCheck(ex, learner).ok);
  const bad = coach.readBackCheck('Earlier you described it as "pieces that never stop growing" which is different.', learner);
  assert.deepStrictEqual(bad.unmatched, ['pieces that never stop growing']);
  assert.ok(coach.readBackCheck('In your own words, "the pieces keep shrinking" — good.', learner).ok);
});
