// Contract test — the three continuity writes (#305).
//
// THE SURFACE: project memory, durable learner-style ops, and fluency-gap
// routing. Until now A4 drove all three. On the project track they move to A5,
// so this function gets two authors, and the invariant that matters is that BOTH
// produce identical writes from identical fields.
//
// WHY IT IS PINNED HERE. The failure mode is the quietest one in the system: if
// a guard drifts, continuity memory simply stops being written. No error, no
// failed test, nothing visible — until a session opens weeks later without the
// learner's history and nobody can say when it stopped.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { applyOutboundWrites } = require('../../lib/outbound-writes.js');

function makeDb(over = {}) {
  const calls = { recordMemory: [], applyStyleNodeOps: [], markFluencyNodesSharpenDue: [] };
  return {
    calls,
    async recordMemory(a) { calls.recordMemory.push(a); },
    async applyStyleNodeOps(a) { calls.applyStyleNodeOps.push(a); },
    async markFluencyNodesSharpenDue(a) { calls.markFluencyNodesSharpenDue.push(a); },
    ...over,
  };
}

const META = { projectId: 'p1', userId: 'u1', consent: true };
const FIELDS = {
  memory_summary: 'they reason backwards from the artifact',
  learner_style_ops: [{ op: 'add', node_key: 'k1', style_text: 'verse by verse' }],
  fluency_gaps: [{ term: 'invariant', class: 'term' }],
};

const base = (over = {}) => ({
  fields: FIELDS, meta: META, sessionId: 's1', persisted: true, ...over,
});

// --- the happy path ---------------------------------------------------------

test('all three writes fire on a persisted project close', () => {
  const db = makeDb();
  return applyOutboundWrites({ ...base(), db }).then((r) => {
    assert.deepStrictEqual(r, { memory: 'written', styleOps: 'written', fluencyGaps: 'written' });
    assert.strictEqual(db.calls.recordMemory.length, 1);
    assert.strictEqual(db.calls.applyStyleNodeOps.length, 1);
    assert.strictEqual(db.calls.markFluencyNodesSharpenDue.length, 1);
  });
});

test('the SAME fields from a different author produce the SAME writes', async () => {
  // THE assertion this file exists for. A4 (standalone) and A5 (project) are two
  // authors of one contract. Counter-example: copying the write blocks into the
  // A5 path instead of sharing this one — the next change to a consent rule or a
  // cap lands in one copy, and half of all learners silently keep the old rule.
  const a4 = makeDb();
  const a5 = makeDb();
  const fromA4 = await applyOutboundWrites({ ...base(), db: a4, label: 'score' });
  const fromA5 = await applyOutboundWrites({ ...base(), db: a5, label: 'a5' });
  assert.deepStrictEqual(fromA4, fromA5);
  assert.deepStrictEqual(a4.calls, a5.calls);
});

// --- the guards, each one load-bearing --------------------------------------

test('nothing is written when the score did not persist', () => {
  // A memory attached to a score that never landed would outlive a session the
  // learner has no record of.
  const db = makeDb();
  return applyOutboundWrites({ ...base({ persisted: false }), db }).then((r) => {
    assert.deepStrictEqual(r, { memory: 'skipped', styleOps: 'skipped', fluencyGaps: 'skipped' });
    assert.deepStrictEqual(db.calls.recordMemory, []);
  });
});

test('memory and fluency need a project; style ops do NOT', async () => {
  // Deliberate asymmetry carried over from the original blocks: style is
  // user-global (bug #91), so it fires on a standalone close too, while a
  // project's fluency scope_id IS the projectId (migration 036).
  // Counter-example: "tidying" all three to share one projectId guard — durable
  // learner style would stop being captured on every standalone session.
  const db = makeDb();
  const r = await applyOutboundWrites({
    ...base({ meta: { userId: 'u1', consent: false } }), db,
  });
  assert.strictEqual(r.memory, 'skipped');
  assert.strictEqual(r.fluencyGaps, 'skipped');
  assert.strictEqual(r.styleOps, 'written');
});

test('a whitespace-only memory summary is not written', () => {
  const db = makeDb();
  return applyOutboundWrites({
    ...base({ fields: { memory_summary: '   ' } }), db,
  }).then((r) => {
    assert.strictEqual(r.memory, 'skipped');
    assert.deepStrictEqual(db.calls.recordMemory, []);
  });
});

test('empty or absent lists are a no-op, not an empty write', () => {
  // These fields are dormant until Scott's prompts emit them. Counter-example:
  // dropping the `.length > 0` check — every close would call applyStyleNodeOps
  // with [] and markFluencyNodesSharpenDue with [], turning a dormant feature
  // into constant no-op DB traffic on the close path.
  const db = makeDb();
  return applyOutboundWrites({
    ...base({ fields: { learner_style_ops: [], fluency_gaps: [] } }), db,
  }).then(() => {
    assert.deepStrictEqual(db.calls.applyStyleNodeOps, []);
    assert.deepStrictEqual(db.calls.markFluencyNodesSharpenDue, []);
  });
});

test('consent is passed through as a real boolean, not the raw value', async () => {
  const db = makeDb();
  await applyOutboundWrites({ ...base({ meta: { ...META, consent: undefined } }), db });
  assert.strictEqual(db.calls.recordMemory[0].consent, false);
  assert.strictEqual(db.calls.applyStyleNodeOps[0].consent, false);
});

// --- fail-soft: the score must survive any write failure --------------------

test('one failing write does not stop the other two, and nothing throws', async () => {
  // The score is the canonical learner artifact. Counter-example: a single
  // try/catch around all three — a memory failure would swallow the style and
  // fluency writes with it, silently, on every affected close.
  const db = makeDb({
    async recordMemory() { throw new Error('memory table down'); },
  });
  const r = await applyOutboundWrites({ ...base(), db });
  assert.strictEqual(r.memory, 'failed');
  assert.strictEqual(r.styleOps, 'written');
  assert.strictEqual(r.fluencyGaps, 'written');
});

test('every write failing still resolves rather than rejecting', async () => {
  const boom = async () => { throw new Error('everything is down'); };
  const db = makeDb({
    recordMemory: boom, applyStyleNodeOps: boom, markFluencyNodesSharpenDue: boom,
  });
  const r = await applyOutboundWrites({ ...base(), db });
  assert.deepStrictEqual(r, { memory: 'failed', styleOps: 'failed', fluencyGaps: 'failed' });
});

test('missing db or missing arguments never throw', async () => {
  await assert.doesNotReject(() => applyOutboundWrites({ ...base(), db: null }));
  await assert.doesNotReject(() => applyOutboundWrites({}));
  await assert.doesNotReject(() => applyOutboundWrites());
  await assert.doesNotReject(() => applyOutboundWrites({
    ...base({ fields: null, meta: null }), db: makeDb(),
  }));
});
