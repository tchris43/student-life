// Unit tests for the probe SESSION SPINE — the stepper rail's data shaping.
//
// WHY (2026-08-20): the session screen's only sense of length was
// public/probe-progress.js, which parses an "area 3 of 6" counter out of the
// Prober's own prose. Scott's prompt edit (shared-todo #220) never landed, so that
// parser has hit its null path on every real turn and the bar has rendered nothing
// in production since it shipped. The runtime already knows exactly where the
// learner is — principle_hierarchy for the concept list, sessions.probe_state for
// the current one — so the rail reads THAT instead of model prose.
//
// TWO INVARIANTS PINNED HERE:
//
//   1. THE PRIVACY ALLOWLIST. probe_payload is the answer key: it carries seed
//      answers, rubrics, and bridge_value (a hand-over premise sealed even from
//      some Prober modes — sealProberPayload, lib/probe-v2.js). shapeSessionSpine
//      feeds a BROWSER. It must pick {id, label} and drop everything else, so a
//      future Decomposer field cannot leak by default.
//      Counter-example: rewrite the mapper as `const {depends_on, ...rest} = p`
//      (a denylist) and the bridge_value test fails.
//
//   2. THE SLOT MATH. Progress counts slots RETIRED, not questions asked. A
//      concept closed in one question retires both of its slots, so the bar moves
//      faster for a learner who is solid, and still lands on exactly 100%.
//      Counter-example: score it as asked/total and the "closed in one" test drops
//      from 5/11 to 4/11.
//
// Spec: notes/specs/probe_session_redesign_spec.md
// Run: node --test tests/unit/probe-spine.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { shapeSessionSpine, mergeSeen, CAP } = require('../../lib/probe-spine');

// A payload shaped like the real one: principle_hierarchy items carry id, label,
// depends_on, kind, and sometimes bridge_value — plus seeds, which are the answers.
function payloadOf(hierarchy) {
  return {
    principle_hierarchy: hierarchy,
    seeds: [{ problem: 'p', answer: 'THE ANSWER', rubric: 'THE RUBRIC', extensions: [] }],
    depth_target: 3,
  };
}

const FIVE = payloadOf([
  { id: 'P1', label: 'Recursion tree', depends_on: [], kind: 'conceptual' },
  { id: 'P2', label: 'Choosing the memo key', depends_on: ['P1'], kind: 'conceptual' },
  { id: 'P3', label: 'Base cases', depends_on: ['P2'], kind: 'conceptual' },
  { id: 'P4', label: 'Top-down vs bottom-up', depends_on: ['P3'], kind: 'conceptual' },
  { id: 'P5', label: 'Complexity', depends_on: ['P4'], kind: 'recall' },
]);

// ── INVARIANT 1 — the allowlist ───────────────────────────────────────

test('concepts carry ONLY id and label', () => {
  const spine = shapeSessionSpine({ payload: FIVE, probeState: null });
  for (const c of spine.concepts) {
    assert.deepEqual(Object.keys(c).sort(), ['id', 'label']);
  }
});

test('bridge_value never reaches the client', () => {
  const p = payloadOf([
    { id: 'P1', label: 'A', depends_on: [], kind: 'conceptual', bridge_value: 'THE PREMISE' },
  ]);
  const json = JSON.stringify(shapeSessionSpine({ payload: p, probeState: null }));
  assert.ok(!json.includes('THE PREMISE'), 'bridge_value leaked into the spine');
});

test('seed answers and rubrics never reach the client', () => {
  const json = JSON.stringify(shapeSessionSpine({ payload: FIVE, probeState: null }));
  assert.ok(!json.includes('THE ANSWER'), 'a seed answer leaked into the spine');
  assert.ok(!json.includes('THE RUBRIC'), 'a seed rubric leaked into the spine');
});

test('an unlabelled or malformed principle is dropped, not rendered blank', () => {
  const p = payloadOf([
    { id: 'P1', label: 'Real', depends_on: [], kind: 'conceptual' },
    { id: 'P2', depends_on: [], kind: 'conceptual' },   // no label
    { label: 'No id', depends_on: [], kind: 'conceptual' },
    null,
  ]);
  const spine = shapeSessionSpine({ payload: p, probeState: null });
  assert.deepEqual(spine.concepts, [{ id: 'P1', label: 'Real' }]);
});

// ── INVARIANT 2 — the slot math ───────────────────────────────────────

test('the spec\'s worked example: 2 closed + 1 question in = 5 of 11', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P3', probes: 1, seen: ['P1', 'P2', 'P3'] },
  });
  assert.equal(spine.progress.total, 11);      // 5 concepts x 2 slots + 1 transfer
  assert.equal(spine.progress.retired, 5);     // 2 closed x 2, plus 1 spent on P3
  assert.equal(spine.progress.pct, 45);
  assert.equal(spine.closedCount, 2);
});

test('closing a concept in ONE question retires both of its slots', () => {
  const after = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P4', probes: 0, seen: ['P1', 'P2', 'P3', 'P4'] },
  });
  // P3 closed having spent one question; its spared slot retires too, so the jump
  // is 2 slots for 1 question asked.
  assert.equal(after.progress.retired, 6);
});

test('the transfer slot keeps the bar under 100 until the last step', () => {
  const allDone = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P5', probes: 2, seen: ['P1', 'P2', 'P3', 'P4', 'P5'] },
    onTransfer: false,
  });
  assert.ok(allDone.progress.pct < 100, 'bar hit 100% while the transfer problem remained');

  const onTransfer = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P5', probes: 2, seen: ['P1', 'P2', 'P3', 'P4', 'P5'] },
    onTransfer: true,
  });
  assert.equal(onTransfer.progress.pct, 100);
});

test('a concept that blew past the cap cannot overflow the bar', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P5', probes: 99, seen: ['P1', 'P2', 'P3', 'P4', 'P5'] },
    onTransfer: true,
  });
  assert.equal(spine.progress.pct, 100);
  assert.ok(spine.progress.retired <= spine.progress.total);
});

// ── degraded cases (spec § FAILURE / DEGRADED CASES) ──────────────────

test('no payload: an empty spine, never a fabricated one', () => {
  for (const bad of [null, undefined, {}, { principle_hierarchy: 'nope' }]) {
    const spine = shapeSessionSpine({ payload: bad, probeState: null });
    assert.deepEqual(spine.concepts, []);
    assert.equal(spine.currentId, null);
    assert.equal(spine.progress, null, 'progress was reported with no concepts to measure');
  }
});

test('started but no principle picked yet: list shown, nothing marked current', () => {
  const spine = shapeSessionSpine({ payload: FIVE, probeState: null });
  assert.equal(spine.concepts.length, 5);
  assert.equal(spine.currentId, null, 'guessed a current concept');
  assert.equal(spine.closedCount, 0);
  assert.equal(spine.progress.retired, 0);
});

test('a current id the decomposition does not know is ignored, not invented', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'GHOST', probes: 2, seen: ['GHOST'] },
  });
  assert.equal(spine.currentId, null);
  assert.equal(spine.closedCount, 0);
  assert.equal(spine.progress.retired, 0, 'an unknown principle earned progress');
});

test('a session from before `seen` existed reports no closed concepts', () => {
  // Old probe_state rows are {principle_id, probes, updated_at} with no seen list.
  // Position is NOT used to infer closure — that was the rejected option 1.
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P4', probes: 1, updated_at: 'x' },
  });
  assert.equal(spine.closedCount, 0);
  assert.equal(spine.currentId, 'P4');
  assert.equal(spine.progress.retired, 1, 'inferred closure from list position');
});

test('the current concept is never counted as closed', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P2', probes: 1, seen: ['P1', 'P2'] },
  });
  assert.deepEqual(spine.closedIds, ['P1']);
  assert.equal(spine.closedCount, 1);
});

test('concept order follows the decomposition, not visit order', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P2', probes: 1, seen: ['P4', 'P1', 'P2'] },
  });
  assert.deepEqual(spine.concepts.map((c) => c.id), ['P1', 'P2', 'P3', 'P4', 'P5']);
  // out-of-order probing still closes what was actually visited
  assert.deepEqual(spine.closedIds.sort(), ['P1', 'P4']);
});

// ── mergeSeen — the one-line change probe-v2's counter needs ──────────

test('mergeSeen appends a newly declared principle once', () => {
  assert.deepEqual(mergeSeen(null, 'P1', ['P1', 'P2']), ['P1']);
  assert.deepEqual(mergeSeen({ seen: ['P1'] }, 'P1', ['P1', 'P2']), ['P1']);
  assert.deepEqual(mergeSeen({ seen: ['P1'] }, 'P2', ['P1', 'P2']), ['P1', 'P2']);
});

test('mergeSeen refuses an id the decomposition does not know', () => {
  assert.deepEqual(mergeSeen({ seen: ['P1'] }, 'GHOST', ['P1', 'P2']), ['P1']);
  assert.deepEqual(mergeSeen({ seen: ['P1'] }, null, ['P1', 'P2']), ['P1']);
});

test('mergeSeen records a visit it cannot validate, rather than losing it', () => {
  // validIds empty = the payload was unreadable THIS turn. Two ways to fail:
  // drop the visit (a checkmark lost for the rest of the session) or record it
  // unvalidated. Recording wins because shapeSessionSpine filters `seen` against
  // the known ids at READ time anyway — so an id that turns out to be bogus is
  // inert, while a dropped one is gone for good.
  assert.deepEqual(mergeSeen({ seen: ['P1', 'P2'] }, 'P3', []), ['P1', 'P2', 'P3']);
  // and the read side is what makes that safe:
  assert.equal(
    shapeSessionSpine({
      payload: { principle_hierarchy: [{ id: 'P1', label: 'A' }] },
      probeState: { principle_id: 'P1', probes: 1, seen: ['P1', 'GHOST'] },
    }).closedCount,
    0,
    'an unvalidated id in `seen` reached the rail',
  );
});

test('CAP matches the runtime cap the Prober is held to', () => {
  assert.equal(CAP, 2);
});

// ── the endpoint handler: auth, ownership, and fail-soft ──────────────

const { handleProbeV2Spine } = require('../../lib/probe-spine');

function fakeRes() {
  return {
    code: null, body: null,
    status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
const OK_DEPS = {
  isValidSessionId: (id) => /^[a-z0-9-]{3,}$/i.test(id),
  getSessionMeta: async () => ({ userId: 'u1', materialId: 'm1' }),
  getProbePayload: async () => ({ payload: FIVE }),
  getProbeState: async () => ({ principle_id: 'P3', probes: 1, seen: ['P1', 'P2', 'P3'] }),
};

test('handler: unauthenticated is 401', async () => {
  const res = fakeRes();
  await handleProbeV2Spine({ params: { sessionId: 'abc123' } }, res, OK_DEPS);
  assert.equal(res.code, 401);
});

test('handler: a malformed session id is 400', async () => {
  const res = fakeRes();
  await handleProbeV2Spine({ user_id: 'u1', params: { sessionId: '!!' } }, res, OK_DEPS);
  assert.equal(res.code, 400);
});

test('handler: another user\'s session is 404, never 403', async () => {
  const res = fakeRes();
  await handleProbeV2Spine(
    { user_id: 'SOMEONE_ELSE', params: { sessionId: 'abc123' } }, res, OK_DEPS,
  );
  // 404 not 403: a 403 would confirm the id exists.
  assert.equal(res.code, 404);
  assert.equal(res.body.error, 'session_not_found');
});

test('handler: the happy path returns the shaped spine and no answer key', async () => {
  const res = fakeRes();
  await handleProbeV2Spine({ user_id: 'u1', params: { sessionId: 'abc123' } }, res, OK_DEPS);
  assert.equal(res.code, 200);
  assert.equal(res.body.progress.pct, 45);
  assert.equal(res.body.currentId, 'P3');
  const json = JSON.stringify(res.body);
  assert.ok(!json.includes('THE ANSWER') && !json.includes('THE RUBRIC'));
});

test('handler: a payload read failure degrades to an empty rail, not a 500', async () => {
  const res = fakeRes();
  await handleProbeV2Spine(
    { user_id: 'u1', params: { sessionId: 'abc123' } }, res,
    { ...OK_DEPS, getProbePayload: async () => { throw new Error('supabase down'); } },
  );
  assert.equal(res.code, 200, 'a rail failure took down the session screen');
  assert.deepEqual(res.body.concepts, []);
  assert.equal(res.body.progress, null);
});

test('handler: a probe_state read failure still returns the concept list', async () => {
  const res = fakeRes();
  await handleProbeV2Spine(
    { user_id: 'u1', params: { sessionId: 'abc123' } }, res,
    { ...OK_DEPS, getProbeState: async () => { throw new Error('nope'); } },
  );
  assert.equal(res.code, 200);
  assert.equal(res.body.concepts.length, 5);
  assert.equal(res.body.currentId, null);
});

test('handler: a session with no material returns an empty rail', async () => {
  const res = fakeRes();
  await handleProbeV2Spine(
    { user_id: 'u1', params: { sessionId: 'abc123' } }, res,
    { ...OK_DEPS, getSessionMeta: async () => ({ userId: 'u1', materialId: null }) },
  );
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.concepts, []);
});

test('handler: a posed-but-unanswered transfer claims the final slot', async () => {
  const res = fakeRes();
  await handleProbeV2Spine(
    { user_id: 'u1', params: { sessionId: 'abc123' } }, res,
    {
      ...OK_DEPS,
      getProbeState: async () => ({ principle_id: 'P5', probes: 2, seen: ['P1', 'P2', 'P3', 'P4', 'P5'] }),
      getProbeTransfer: async () => ({ problem: 'q', learner_answer: null }),
    },
  );
  assert.equal(res.body.progress.pct, 100);
});

test('handler: an ANSWERED transfer does not claim the slot twice', async () => {
  const res = fakeRes();
  await handleProbeV2Spine(
    { user_id: 'u1', params: { sessionId: 'abc123' } }, res,
    { ...OK_DEPS, getProbeTransfer: async () => ({ problem: 'q', learner_answer: 'done' }) },
  );
  assert.equal(res.body.progress.retired, 5);
});

// ── closedIn: how many questions each FINISHED concept took ───────────
// Restores the rail's "Closed in 1" label. probes is only tracked for the LIVE
// concept, so the count for a finished one has to be banked at the moment the scan
// moves off it — which is exactly when _mergeProbeState sees prev.probes.

const { mergeClosedIn } = require('../../lib/probe-spine');

test('mergeClosedIn banks the outgoing concept\'s count when the scan moves on', () => {
  const prev = { principle_id: 'P1', probes: 1, closedIn: {} };
  assert.deepEqual(mergeClosedIn(prev, 'P2'), { P1: 1 });
});

test('mergeClosedIn does nothing while the scan stays on one concept', () => {
  const prev = { principle_id: 'P1', probes: 1, closedIn: { P0: 2 } };
  assert.deepEqual(mergeClosedIn(prev, 'P1'), { P0: 2 });
  assert.deepEqual(mergeClosedIn(prev, null), { P0: 2 });
});

test('mergeClosedIn never overwrites a count already banked', () => {
  // Revisiting a concept must not relabel it with the second visit's count.
  const prev = { principle_id: 'P1', probes: 2, closedIn: { P1: 1 } };
  assert.deepEqual(mergeClosedIn(prev, 'P2'), { P1: 1 });
});

test('mergeClosedIn survives a first turn with no prior state', () => {
  assert.deepEqual(mergeClosedIn(null, 'P1'), {});
  assert.deepEqual(mergeClosedIn({ principle_id: 'P1' }, 'P2'), {});  // no probes recorded
});

test('the spine reports the count for each closed concept, clamped to the cap', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: {
      principle_id: 'P3', probes: 1,
      seen: ['P1', 'P2', 'P3'],
      closedIn: { P1: 1, P2: 2, P4: 99 },
    },
  });
  assert.equal(spine.closedIn.P1, 1, 'the "Closed in 1" case');
  assert.equal(spine.closedIn.P2, 2);
  assert.equal(spine.closedIn.P4, undefined, 'a concept that is not closed got a count');
});

test('a closed concept with no banked count simply has none', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P3', probes: 1, seen: ['P1', 'P2', 'P3'] },
  });
  assert.deepEqual(spine.closedIn, {});
});

// ── the scan is SMALLER than the material (the real shape) ────────────
// A Gap-Finder probes `gapfinder_target_areas` concepts — derived from the longest
// dependency chain, clamped 3..8 — NOT the whole hierarchy. Live data 2026-08-20:
// "Interview Prep" has 31 concepts and scans 5; "AI building" 24 and scans 8.
// Counting against the hierarchy made the rail read "1 of 31" all session and left
// the bar near 16% at the end. It counts against the SCAN.
//
// Which of the 31 the Prober picks is not known up front — it declares each one as
// it arrives — so named steps are the ones VISITED, in visit order, and the rest of
// the scan shows as unnamed placeholders.

const THIRTY_ONE = payloadOf(
  Array.from({ length: 31 }, (_, i) => ({
    id: 'P' + (i + 1), label: 'Concept ' + (i + 1), depends_on: [], kind: 'conceptual',
  })),
);

test('the denominator is the scan target, not the hierarchy length', () => {
  const spine = shapeSessionSpine({
    payload: THIRTY_ONE, scanTarget: 5,
    probeState: { principle_id: 'P9', probes: 1, seen: ['P4', 'P9'], closedIn: { P4: 1 } },
  });
  assert.equal(spine.progress.total, 11, '5 scanned concepts x 2 slots + 1 transfer');
  assert.equal(spine.scanTarget, 5);
});

test('named steps are the ones VISITED, in visit order, not hierarchy order', () => {
  const spine = shapeSessionSpine({
    payload: THIRTY_ONE, scanTarget: 5,
    probeState: { principle_id: 'P9', probes: 1, seen: ['P22', 'P4', 'P9'] },
  });
  assert.deepEqual(spine.concepts.map((c) => c.id), ['P22', 'P4', 'P9']);
  assert.equal(spine.concepts[0].label, 'Concept 22');
});

test('the rest of the scan shows as placeholders, never as invented names', () => {
  const spine = shapeSessionSpine({
    payload: THIRTY_ONE, scanTarget: 5,
    probeState: { principle_id: 'P9', probes: 1, seen: ['P22', 'P4', 'P9'] },
  });
  assert.equal(spine.remaining, 2, '5 in the scan, 3 reached');
  const json = JSON.stringify(spine);
  assert.ok(!json.includes('Concept 1"'), 'an unvisited concept name leaked into the rail');
});

test('a scan that runs long cannot drive remaining below zero', () => {
  const spine = shapeSessionSpine({
    payload: THIRTY_ONE, scanTarget: 3,
    probeState: { principle_id: 'P9', probes: 2, seen: ['P1', 'P2', 'P3', 'P4', 'P9'] },
  });
  assert.equal(spine.remaining, 0);
  assert.ok(spine.progress.pct <= 100);
});

test('the bar reaches 100% on a finished scan, not 16%', () => {
  const spine = shapeSessionSpine({
    payload: THIRTY_ONE, scanTarget: 5, onTransfer: true,
    probeState: {
      principle_id: 'P30', probes: 2,
      seen: ['P2', 'P7', 'P13', 'P22', 'P30'],
      closedIn: { P2: 1, P7: 2, P13: 1, P22: 2 },
    },
  });
  assert.equal(spine.progress.pct, 100);
});

test('no scan target: fall back to the hierarchy, as before', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P3', probes: 1, seen: ['P1', 'P2', 'P3'] },
  });
  assert.equal(spine.progress.total, 11);
  assert.equal(spine.concepts.length, 5, 'every concept is in the scan, so all are named');
});
