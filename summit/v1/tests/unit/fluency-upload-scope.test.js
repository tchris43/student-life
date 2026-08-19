// CONTRACT TESTS for the two shared surfaces the flashcard-upload feature changed
// (2026-08-19, shared-todo #261). These are not tests of the upload parser — that
// is fluency-upload.test.js. These pin invariants that OTHER code depends on, so a
// future edit by someone who never re-runs the blast-radius grep breaks loudly.
//
// SURFACE 1 — the scope vocabulary (lib/fluency-scope.js). Four consumers now share
// one definition: the drill, card mode, the speed round, and /api/fluency/node/ignore.
// SURFACE 2 — the drill's built-gate (lib/fluency-drill.js buildDrillContext). One
// scope kind is now exempt, and #124 depends on the exemption reaching no other kind.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { ownsScope, validScope, scopeIdOf } = require('../../lib/fluency-scope.js');
const { buildDrillContext } = require('../../lib/fluency-drill.js');
const { newUploadScopeId, DECK_TRUNK_KEY } = require('../../lib/fluency-upload.js');

// =============================================================================
// SURFACE 1 — exactly one of projectId / sessionId / uploadId
// =============================================================================

test('validScope accepts each of the three kinds alone', () => {
  assert.ok(validScope({ projectId: 'p' }));
  assert.ok(validScope({ sessionId: 's' }));
  assert.ok(validScope({ uploadId: 'fu_1' }));
});

test('validScope REFUSES a request naming two scopes', () => {
  // THE REGRESSION THIS EXISTS FOR. The old per-module check was
  // `hasProject !== hasSession`, a two-way XOR. With a third kind added, that
  // expression waves {projectId, uploadId} through — both are set, so it is
  // "not equal" — and the handler would then silently drill whichever one its
  // own `a || b || c` happened to resolve first. Counter-example: reverting
  // validScope to a two-way XOR makes all three of these pass.
  assert.ok(!validScope({ projectId: 'p', sessionId: 's' }));
  assert.ok(!validScope({ projectId: 'p', uploadId: 'fu_1' }));
  assert.ok(!validScope({ sessionId: 's', uploadId: 'fu_1' }));
  assert.ok(!validScope({ projectId: 'p', sessionId: 's', uploadId: 'fu_1' }));
});

test('validScope refuses an empty or absent scope', () => {
  assert.ok(!validScope({}));
  assert.ok(!validScope(null));
  assert.ok(!validScope(undefined));
});

test('scopeIdOf returns the one id, and null when the scope is invalid', () => {
  // Counter-example: `scope.projectId || scope.sessionId || scope.uploadId`
  // without the validity check — an invalid two-key scope would resolve to the
  // first key instead of refusing, which is exactly the silent-wrong-deck bug.
  assert.strictEqual(scopeIdOf({ projectId: 'p' }), 'p');
  assert.strictEqual(scopeIdOf({ sessionId: 's' }), 's');
  assert.strictEqual(scopeIdOf({ uploadId: 'fu_1' }), 'fu_1');
  assert.strictEqual(scopeIdOf({ projectId: 'p', uploadId: 'fu_1' }), null);
  assert.strictEqual(scopeIdOf({}), null);
});

// --- ownsScope: the IDOR boundary for the new kind ---------------------------

test('ownsScope grants an upload only to the user on its row', () => {
  const db = { getFluencyUpload: async () => ({ scopeId: 'fu_1', userId: 'owner' }) };
  return ownsScope({ db }, 'owner', { uploadId: 'fu_1' })
    .then((ok) => assert.strictEqual(ok, true));
});

test('ownsScope DENIES another user the same upload', async () => {
  // Counter-example: returning `!!upload` instead of comparing user_id — any
  // signed-in learner who guessed an fu_ id could drill someone else's deck.
  const db = { getFluencyUpload: async () => ({ scopeId: 'fu_1', userId: 'owner' }) };
  assert.strictEqual(await ownsScope({ db }, 'intruder', { uploadId: 'fu_1' }), false);
});

test('ownsScope denies when the upload row is missing or the read errored', async () => {
  // getFluencyUpload returns null for BOTH cases by design. Denying on a read
  // error is the safe direction — the alternative grants access on a DB blip.
  const db = { getFluencyUpload: async () => null };
  assert.strictEqual(await ownsScope({ db }, 'owner', { uploadId: 'fu_nope' }), false);
});

// =============================================================================
// SURFACE 2 — the built-gate, and the #124 invariant it must keep
// =============================================================================

// A minimal db double. Nodes in, nothing built (no traces) — the state that makes
// the built-gate the deciding factor.
function dbWithNodes(nodes, tracesByNodeId = {}) {
  return {
    listFluencyNodes: async () => nodes,
    getFluencyRepsByNodeIds: async () => [],
    getFluencySpeedItemsByNodeIds: async () => [],
    getFluencyTracesByNodeIds: async () => tracesByNodeId,
    getSharpSentences: async () => [],
  };
}

const deckNodes = [
  {
    id: 1, nodeKey: DECK_TRUNK_KEY, parentNodeKey: null, type: 'trunk', label: 'Bio 101', canonicalText: null, kind: null,
  },
  {
    id: 2, nodeKey: 'q1_aaaaaa', parentNodeKey: DECK_TRUNK_KEY, type: 'leaf', label: 'q1', canonicalText: 'a1', kind: 'recall',
  },
  {
    id: 3, nodeKey: 'q2_bbbbbb', parentNodeKey: DECK_TRUNK_KEY, type: 'leaf', label: 'q2', canonicalText: 'a2', kind: 'recall',
  },
];

test('an uploaded deck is drillable with NOTHING built', async () => {
  // The feature's reason to exist. Counter-example: removing the isUploadScope
  // branch from isDrillable — the deck returns drillableCount 0 and the handler
  // 409s empty_scope, so an upload could never be drilled at all.
  const scope = { uploadId: newUploadScopeId() };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes) }, { scope });
  assert.strictEqual(ctx.drillableCount, 2);          // the two cards
  assert.ok(ctx.nodeIndex.has('q1_aaaaaa'));
});

test('the deck TRUNK never enters the queue', async () => {
  // Counter-example: giving the trunk a canonical_text in cardsToNodes. The
  // learner would be asked to recite the deck's title as if it were a card.
  const scope = { uploadId: newUploadScopeId() };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes) }, { scope });
  assert.ok(!ctx.nodeIndex.has(DECK_TRUNK_KEY));
});

test('THE #124 INVARIANT: a project scope with nothing built stays refused', async () => {
  // The load-bearing negative. The upload relaxation must be reachable ONLY
  // through an 'fu_' scope id. Counter-example: making isUploadScope always true,
  // or keying the relaxation off something other than the scope prefix — this
  // project (identical nodes, no traces) would become drillable, which is the
  // generation→exposure inversion the built-gate was written to prevent.
  const scope = { projectId: '550e8400-e29b-41d4-a716-446655440000' };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes) }, { scope });
  assert.strictEqual(ctx.drillableCount, 0);
  assert.strictEqual(ctx.emptyReason, 'nothing_built');
});

test('a session scope with nothing built also stays refused', async () => {
  const scope = { sessionId: 'sess-123' };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes) }, { scope });
  assert.strictEqual(ctx.drillableCount, 0);
});

test('the NEVER-BUILT marker reaches the rendered queue for an unbuilt card', async () => {
  // Scott's #261 code contract: the node must arrive carrying its kind AND a
  // never-built marker so the drill prompt can branch on first contact.
  // Counter-example: computing isNeverBuilt but not rendering it — the mark
  // would be inert, the exact failure #266's `input` flag already had.
  const scope = { uploadId: newUploadScopeId() };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes) }, { scope });
  assert.match(ctx.contextText, /NEVER BUILT/);
  assert.match(ctx.contextText, /kind: recall/);
});

test('a card the learner HAS produced loses the never-built marker', async () => {
  // Derived, not stored — so it self-corrects once a trace attaches. Counter-example:
  // hard-coding the marker for every node in an upload scope; a learner who had
  // since built the card would keep being treated as a cold first contact forever.
  const traces = { 2: { verbatimSnippet: 'my own words for q1' } };
  const scope = { uploadId: newUploadScopeId() };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes, traces) }, { scope });
  const q1Line = ctx.contextText.split('\n').find((l) => l.includes('q1_aaaaaa'));
  const q2Line = ctx.contextText.split('\n').find((l) => l.includes('q2_bbbbbb'));
  assert.ok(!q1Line.includes('NEVER BUILT'), q1Line);
  assert.ok(q2Line.includes('NEVER BUILT'), q2Line);
});

test('a project queue renders byte-identically — no marker text leaks in', async () => {
  // The additive-only promise. Counter-example: rendering the first-contact clause
  // unconditionally — every existing drill's prompt context would change, which is
  // a silent prompt edit to a live agent.
  const built = { 2: { verbatimSnippet: 'built it' }, 3: { verbatimSnippet: 'built it too' } };
  const scope = { projectId: '550e8400-e29b-41d4-a716-446655440000' };
  const ctx = await buildDrillContext({ db: dbWithNodes(deckNodes, built) }, { scope });
  assert.strictEqual(ctx.drillableCount, 2);
  assert.ok(!ctx.contextText.includes('NEVER BUILT'));
  assert.ok(!ctx.contextText.includes('first contact'));
});
