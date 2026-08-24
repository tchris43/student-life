// Contract test for the report-completeness invariant (2026-08-24).
//
// THE INVARIANT: everything the learner's report RENDERS FROM must be persisted
// before the session flips to probe_v2_report — because that flip is what makes
// /result answer 'ready', the client polls, takes the first 'ready', and renders
// exactly once. Anything written after the flip is invisible to the learner
// unless they happen to reload.
//
// The bug this pins: probe_cards (misconception cards) and probe_transfer.read
// (the closing-answer read) were both written AFTER persistReports. On a real
// probe the card build is one serial model call per probed principle — a minute
// or more — so the client reliably rendered the no-cards prose fallback instead
// of the card report.
//
// COUNTER-EXAMPLE (what makes this a real test, not decoration): move the
// buildCards/persistCards block back below persistReports in lib/probe-v2.js and
// the first test here goes red on the ordering assertion.
//
// Run: node --test tests/unit/probe-v2-enrichment-order.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runScoringTrigger, _withTimeout } = require('../../lib/probe-v2.js');

const ARGS = { sessionId: 's1', userId: 'u1', endId: 'e1' };

// Records the ORDER of the persistence calls, which is the whole subject here.
function makeDeps(overrides = {}) {
  const order = [];
  const deps = Object.assign(
    {
      beginScoring: async () => true,
      countExchanges: async () => 8,
      getTranscript: async () => [{ role: 'user', content: 'a' }],
      getPayload: async () => ({ principle_hierarchy: [{ id: 'p1', label: 'P1' }] }),
      getTransfer: async () => ({ problem: 'a closing problem', rubric: ['r'], learner_answer: 'ans' }),
      runScorer: async () => ({
        student_report: 'prose', prof_report: 'prof', principle_gaps: [{ principle_id: 'p1', score: 40 }],
      }),
      persistReports: async () => { order.push('persistReports'); },
      setIncomplete: async () => {},
      markResultsDelayed: async () => {},
      touchScoringLease: async () => { order.push('touchScoringLease'); },
      buildCards: async () => [{ kind: 'misconception', principle_id: 'p1' }],
      persistCards: async () => { order.push('persistCards'); },
      buildClosingRead: async () => ({ items: [{ ok: true }] }),
      setTransfer: async () => { order.push('setTransfer'); },
    },
    overrides,
  );
  return { deps, order };
}

test('cards are persisted BEFORE the phase flip that makes /result say ready', async () => {
  const { deps, order } = makeDeps();
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.ok(order.includes('persistCards'), 'cards were never persisted');
  assert.ok(
    order.indexOf('persistCards') < order.indexOf('persistReports'),
    `cards must land before persistReports; got ${JSON.stringify(order)}`,
  );
});

test('the closing-answer read is persisted BEFORE the phase flip too', async () => {
  const { deps, order } = makeDeps();
  await runScoringTrigger(deps, ARGS);
  assert.ok(
    order.indexOf('setTransfer') < order.indexOf('persistReports'),
    `closing read must land before persistReports; got ${JSON.stringify(order)}`,
  );
});

// The fail-soft contract is what the old ordering was buying. Moving the blocks
// ahead of the flip must NOT make an optional enrichment able to cost the learner
// the report they already earned.
test('a card build that THROWS still persists the report', async () => {
  const { deps, order } = makeDeps({ buildCards: async () => { throw new Error('matcher down'); } });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.ok(order.includes('persistReports'), 'report was lost to a failed enrichment');
  assert.ok(!order.includes('persistCards'));
});

test('a closing read that THROWS still persists the report', async () => {
  const { deps, order } = makeDeps({ buildClosingRead: async () => { throw new Error('read down'); } });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.ok(order.includes('persistReports'));
});

test('no card deps injected (flag off) → report still persists, no cards', async () => {
  const { deps, order } = makeDeps({ buildCards: undefined, persistCards: undefined });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.deepEqual(order.filter((o) => o === 'persistCards'), []);
  assert.ok(order.includes('persistReports'));
});

// withTimeout is what keeps a HUNG enrichment (as opposed to a throwing one) from
// holding the learner on the scoring screen forever.
test('withTimeout rejects a hung promise and lets the caller move on', async () => {
  const never = new Promise(() => {});
  await assert.rejects(() => _withTimeout(never, 20, 'hung thing'), /hung thing timed out after 20ms/);
});

test('withTimeout passes a fast value through untouched', async () => {
  assert.equal(await _withTimeout(Promise.resolve('v'), 5000, 'fast thing'), 'v');
});

// ── The scoring LEASE (2026-08-24) ──────────────────────────────────────
//
// atomic_begin_scoring (migrations/028_probe_v2.sql) lets ANY caller re-claim a
// session that has sat in 'probe_v2_scoring' for over a minute, on the theory
// that the claimant died. Moving the enrichment inside that claim made a live
// score look abandoned partway through — a second finish-click would then buy a
// whole second Scorer + card build. The trigger re-stamps the lease to say
// "still alive".
//
// COUNTER-EXAMPLE: delete either `touchScoringLease` call in runScoringTrigger
// and the count assertion below goes red.

test('the scoring lease is re-stamped before EACH long enrichment block', async () => {
  const { deps, order } = makeDeps();
  await runScoringTrigger(deps, ARGS);
  const stamps = order.filter((o) => o === 'touchScoringLease');
  assert.equal(stamps.length, 2, `expected a re-stamp before the cards AND before the closing read; got ${JSON.stringify(order)}`);
  // Both must precede the flip — a stamp after it would be re-stamping a lease
  // that no longer exists (and the phase guard in db would no-op it anyway).
  assert.ok(order.lastIndexOf('touchScoringLease') < order.indexOf('persistReports'));
  // The first stamp must come before the card build's write, not after it.
  assert.ok(order.indexOf('touchScoringLease') < order.indexOf('persistCards'));
});

test('a lease re-stamp that THROWS still persists the report', async () => {
  const { deps, order } = makeDeps({ touchScoringLease: async () => { throw new Error('db down'); } });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.ok(order.includes('persistCards'), 'cards were lost to a failed lease refresh');
  assert.ok(order.includes('persistReports'), 'report was lost to a failed lease refresh');
});

test('no touchScoringLease dep injected → everything else is unchanged', async () => {
  const { deps, order } = makeDeps({ touchScoringLease: undefined });
  const r = await runScoringTrigger(deps, ARGS);
  assert.equal(r.scored, true);
  assert.deepEqual(order, ['persistCards', 'setTransfer', 'persistReports']);
});
