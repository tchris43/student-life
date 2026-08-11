// Tests for the speed-round runtime handlers (Spec C, the glue). In-process,
// mock deps.db + fake req/res. Pins: the head gates, the anti-cheat (build
// strips the target), and the submit scoring/recording path.
//
// Run: node --test tests/unit/fluency-speed-runtime.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { handleSpeedRoundBuild, handleSpeedRoundSubmit } = require('../../lib/fluency-speed-runtime.js');

const FLAG = 'FLUENCY_ENCODING_ENABLED';
let saved;
test.beforeEach(() => { saved = process.env[FLAG]; process.env[FLAG] = '1'; });
test.afterEach(() => { if (saved === undefined) delete process.env[FLAG]; else process.env[FLAG] = saved; });

function fakeRes() {
  return {
    statusCode: null, jsonBody: null,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.jsonBody = o; return this; },
  };
}

// A node that lands in the NOT-automatic bucket: one rep just now (retention ≈ 1),
// no speed items (automaticity UNKNOWN), one cued sharp link.
function mockDb({ appendThrows = false } = {}) {
  const now = Date.now();
  const calls = [];
  return {
    calls,
    async getProject(userId, pid) { return userId === 'u' ? { id: pid } : null; }, // 'u' owns
    async getSessionMeta() { return { userId: 'u' }; },
    async listFluencyNodes() { return [{ id: 'n1', nodeKey: 'p1', type: 'leaf' }]; },
    async getFluencyRepsByNodeIds() { return [{ node_id: 'n1', assistance_level: 'none', outcome: 'pass', created_at: now }]; },
    async getFluencySpeedItemsByNodeIds() { return []; },
    async getSharpSentences() { return [{ linkKey: 'L1', sharpSentence: 'the hut still stands', cue: 'q1' }]; },
    async appendFluencySpeedItem(arg) {
      if (appendThrows) throw new Error('db down');
      calls.push({ name: 'appendFluencySpeedItem', arg });
      return { itemId: 'x' };
    },
  };
}

const P = { projectId: 'proj-1' };

// ---------- build ----------

test('build: no user → 401; bad scope → 400; un-entitled → 402', async () => {
  let r = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: P } }, r, { db: mockDb() });
  assert.equal(r.statusCode, 401);

  r = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: { projectId: 'a', sessionId: 'b' } }, user_id: 'u' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 400);

  delete process.env[FLAG];
  r = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: P }, user_id: 'u' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 402);
});

// CE (anti-cheat): if build returned the target, the client could echo it back.
test('build: returns items with the cue but NOT the target', async () => {
  const r = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: P }, user_id: 'u' }, r, { db: mockDb() });
  assert.deepEqual(r.jsonBody.items, [{ node_key: 'p1', link_key: 'L1', cue: 'q1', prev_best_ms: null }]);
  const it = r.jsonBody.items[0];
  assert.ok(!('target' in it) && !('sharpSentence' in it), 'target must not leak to the client');
});

// CE: taking last/any latency instead of fastest-correct → wrong "time to beat".
test('build: prev_best_ms = fastest CORRECT latency (ignores wrong items)', async () => {
  const now = Date.now();
  const db = {
    async getProject(u, p) { return { id: p }; },
    async getSessionMeta() { return { userId: 'u' }; },
    async listFluencyNodes() { return [{ id: 'n1', nodeKey: 'p1', type: 'leaf' }]; },
    async getFluencyRepsByNodeIds() { return [{ node_id: 'n1', assistance_level: 'none', outcome: 'pass', created_at: now }]; },
    async getFluencySpeedItemsByNodeIds() {
      return [
        { node_id: 'n1', correct: true, latency_ms: 5000, created_at: now - 20 * 86400000 },
        { node_id: 'n1', correct: true, latency_ms: 3200, created_at: now - 25 * 86400000 },
        { node_id: 'n1', correct: false, latency_ms: 900, created_at: now - 86400000 }, // wrong → ignored
      ];
    },
    async getSharpSentences() { return [{ linkKey: 'L1', sharpSentence: 'x', cue: 'q1' }]; },
  };
  const r = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: P }, user_id: 'u' }, r, { db });
  assert.equal(r.jsonBody.items[0].prev_best_ms, 3200);
});

// CE (IDOR): without the ownership gate an intruder could read another user's cues.
test('build: caller does not own the scope → 403', async () => {
  const r = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: P }, user_id: 'intruder' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 403);
});

// ---------- submit ----------

test('submit: close variant → correct:true recorded, bare ack (no correctness leaked)', async () => {
  const db = mockDb();
  const r = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: 'p1', link_key: 'L1', production: 'The hut is still standing', latency_ms: 800 }, user_id: 'u' },
    r, { db },
  );
  assert.deepEqual(r.jsonBody, { recorded: true }); // no correct/incorrect in the response (D4)
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].arg.nodeId, 'n1');
  assert.equal(db.calls[0].arg.correct, true);
  assert.equal(db.calls[0].arg.latencyMs, 800);
});

// CE: an embedding would accept this paraphrase; the lexical checker rejects it.
test('submit: loose paraphrase → correct:false recorded', async () => {
  const db = mockDb();
  const r = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: 'p1', link_key: 'L1', production: 'Zion is isolated like a shelter', latency_ms: 900 }, user_id: 'u' },
    r, { db },
  );
  assert.equal(db.calls[0].arg.correct, false);
});

test('submit: unknown node → 400 unknown_node; unknown link → 400 unknown_link', async () => {
  let r = fakeRes();
  await handleSpeedRoundSubmit({ body: { scope: P, node_key: 'ghost', link_key: 'L1', production: 'x' }, user_id: 'u' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 400);
  assert.equal(r.jsonBody.error, 'unknown_node');

  r = fakeRes();
  await handleSpeedRoundSubmit({ body: { scope: P, node_key: 'p1', link_key: 'L9', production: 'x' }, user_id: 'u' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 400);
  assert.equal(r.jsonBody.error, 'unknown_link');
});

test('submit: missing node_key/link_key → 400', async () => {
  const r = fakeRes();
  await handleSpeedRoundSubmit({ body: { scope: P, production: 'x' }, user_id: 'u' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 400);
});

// ---------- #251: the canonical round-trip ----------
//
// The round is STATELESS — submit re-resolves the target from (node_key, link_key)
// — so build and submit must source a canonical item the SAME way or every
// canonical item 400s at submit and the round silently records nothing.

// A v7.0-shaped node: built, not-yet-automatic, EMPTY sharp bank (`sharpen` retired).
function canonicalDb({ canonicalText = 'Babylon dominant, Cyrus rising' } = {}) {
  const db = mockDb();
  db.listFluencyNodes = async () => [{
    id: 'n1', nodeKey: 'p1', type: 'leaf', label: 'Exile context', canonicalText,
  }];
  db.getSharpSentences = async () => [];
  return db;
}

test('build → submit: a canonical item round-trips under the reserved link key', async () => {
  const db = canonicalDb();
  const rb = fakeRes();
  await handleSpeedRoundBuild({ body: { scope: P }, user_id: 'u' }, rb, { db });
  const item = rb.jsonBody.items[0];
  assert.equal(item.link_key, '__canonical__');
  assert.equal(item.cue, 'Exile context', 'the label is the question');
  assert.ok(!('target' in item), 'the canonical answer must not leak to the client either');

  const rs = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: item.node_key, link_key: item.link_key, production: 'Babylon dominant, Cyrus rising', latency_ms: 700 }, user_id: 'u' },
    rs, { db },
  );
  assert.deepEqual(rs.jsonBody, { recorded: true });
  assert.equal(db.calls[0].arg.correct, true);
  // CE: fails if submit only ever looks in the sharp bank (the pre-#251 behavior) —
  // every canonical item would 400 unknown_link and the round would record nothing
  // while the UI showed the learner a normal, working timed round.
});

// #265 (Scott 2026-08-11): the canonical path is graded NEAR-EXACT, not by coverage —
// it is now the STRICTER of the two, not the looser one. The previous version of this
// test asserted the opposite and is replaced, not repaired.
test('#265: submit grades a canonical item near-exact and a sharp item by coverage', async () => {
  const canon = 'Deportations 605–597, Jerusalem destroyed 586, Babylon dominant, Cyrus rising — exiled Judah is the audience';
  const partial = 'deportations 605 597, jerusalem destroyed 586, babylon dominant and cyrus rising';

  // Drops the whole back half of the sentence → WRONG on the near-exact bar.
  const cdb = canonicalDb({ canonicalText: canon });
  const r1 = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: 'p1', link_key: '__canonical__', production: partial, latency_ms: 900 }, user_id: 'u' },
    r1, { db: cdb },
  );
  assert.equal(cdb.calls[0].arg.correct, false, 'a canonical target is written from memory, near-exact');

  // Reproduced exactly (bar the punctuation and casing Scott allows) → CORRECT.
  const cdb2 = canonicalDb({ canonicalText: canon });
  const r2 = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: 'p1', link_key: '__canonical__', production: canon.toLowerCase().replace(/[—,–]/g, ' '), latency_ms: 900 }, user_id: 'u' },
    r2, { db: cdb2 },
  );
  assert.equal(cdb2.calls[0].arg.correct, true, 'punctuation + casing variance is not a miss');

  // Same partial text through the SHARP bank — still Scott's strict every-content-word
  // coverage rule (#94 B), which this fix must not disturb.
  const sdb = mockDb();
  sdb.listFluencyNodes = async () => [{ id: 'n1', nodeKey: 'p1', type: 'leaf', label: 'Exile context' }];
  sdb.getSharpSentences = async () => [{ linkKey: 'L1', sharpSentence: canon, cue: 'q1' }];
  const r3 = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: 'p1', link_key: 'L1', production: partial, latency_ms: 900 }, user_id: 'u' },
    r3, { db: sdb },
  );
  assert.equal(sdb.calls[0].arg.correct, false, "a sharp target keeps Scott's strict bar");
  // CE: fails if submit hardcodes one source for both paths. Hardcoding 'canonical'
  // puts every existing learner's sharp items on a grader built for authored prose;
  // hardcoding 'sharp' puts canonical items back on coverage, which #265 retired.
  // Both failures are invisible in the UI.
});

test('submit: a canonical key on a node with no canonical_text → 400, never a free pass', async () => {
  const r = fakeRes();
  await handleSpeedRoundSubmit(
    { body: { scope: P, node_key: 'p1', link_key: '__canonical__', production: 'anything' }, user_id: 'u' },
    r, { db: canonicalDb({ canonicalText: null }) },
  );
  assert.equal(r.statusCode, 400);
  assert.equal(r.jsonBody.error, 'unknown_link');
  // CE: fails if the null target is passed to checkSpeedItem — an empty target has
  // no content tokens, so targetCoverage returns 1 and ANY production would be
  // recorded correct, quietly inflating automaticity toward "already fluent".
});

// CE (IDOR): without the ownership gate an intruder could write against another user's node.
test('submit: caller does not own the scope → 403', async () => {
  const r = fakeRes();
  await handleSpeedRoundSubmit({ body: { scope: P, node_key: 'p1', link_key: 'L1', production: 'x' }, user_id: 'intruder' }, r, { db: mockDb() });
  assert.equal(r.statusCode, 403);
});
