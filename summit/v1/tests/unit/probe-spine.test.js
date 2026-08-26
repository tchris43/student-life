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
//   2. NO FAKE FRACTION. The walk's length is not knowable in advance, so the
//      spine reports concepts COVERED and never a percentage. (It used to compute
//      one from gapfinder_target_areas; the first live walk visited 9 concepts
//      against a target of 5.) Counter-example: reintroduce a pct and the
//      no-fake-fraction test fails.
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

// ── INVARIANT 2 — an UNBOUNDED walk is reported honestly ──────────────
// This replaces the slot math (retired/total/pct). The live session
// probe-v2-4322be6e visited NINE concepts against a derived target of five,
// because gapfinder_target_areas and the Prober's actual selection are
// uncoupled. Every fraction built on that target was a claim the learner
// watched go wrong, so the spine reports what has been COVERED and nothing else.
// Counter-example: reintroduce `progress.pct` from scanTarget and the
// no-fake-fraction test fails.

test('the spec\'s worked example now reports coverage, not a fraction', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P3', probes: 1, seen: ['P1', 'P2', 'P3'] },
  });
  assert.equal(spine.covered, 3);
  assert.equal(spine.closedCount, 2);
  assert.equal(spine.progress, null);
});

test('a walk that runs past its target is reported at its real length', () => {
  const spine = shapeSessionSpine({
    payload: FIVE, scanTarget: 3,
    probeState: { principle_id: 'P5', probes: 2, seen: ['P1', 'P2', 'P3', 'P4', 'P5'] },
  });
  assert.equal(spine.covered, 5, 'the walk was clamped to its target');
  assert.equal(spine.scanTarget, 3, 'the target is still reported, as context');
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
  assert.equal(spine.covered, 0);
});

test('a current id the decomposition does not know is ignored, not invented', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'GHOST', probes: 2, seen: ['GHOST'] },
  });
  assert.equal(spine.currentId, null);
  assert.equal(spine.closedCount, 0);
  assert.equal(spine.covered, 0, 'an unknown principle earned progress');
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
  assert.equal(spine.covered, 1, 'inferred closure from list position');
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
  assert.equal(res.body.covered, 3);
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
  assert.equal(spine.scanTarget, 5, 'the configured scan size is still reported');
  assert.equal(spine.progress, null, 'a fraction was built on a target the walk ignores');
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
  assert.equal(spine.covered, 5, 'the real length, not the target');
});


test('no scan target: fall back to the hierarchy, as before', () => {
  const spine = shapeSessionSpine({
    payload: FIVE,
    probeState: { principle_id: 'P3', probes: 1, seen: ['P1', 'P2', 'P3'] },
  });
  assert.equal(spine.concepts.length, 5, 'every concept is in the scan, so all are named');
  assert.equal(spine.covered, 3);
});

// ── THE MAP (2026-08-20, after the first live walk) ───────────────────
// The live session probe-v2-4322be6e walked P5,P6,P7,P4,P1,P3,P8,P10,P11 — nine
// concepts against a target of five, out of hierarchy order, jumping backwards,
// with three probes on a concept whose stated cap is two. A linear stepper is the
// wrong picture of that. The rail becomes a MAP: what you have reached, lit and
// connected, plus one ring of unvisited neighbours as unlabeled dots.
//
// THE DISCLOSURE RULE PINNED HERE: a frontier node ships its id and its edges but
// NEVER its label. Showing the whole graph would let a learner see every concept
// coming and prepare against it — the anti-gaming posture the pitch rests on.
// Counter-example: put `label` on a frontier node and the leak test fails.

const { buildMap } = require('../../lib/probe-spine');

const CHAIN = payloadOf([
  { id: 'A', label: 'Alpha',   depends_on: [],          kind: 'conceptual' },
  { id: 'B', label: 'Bravo',   depends_on: ['A'],       kind: 'conceptual' },
  { id: 'C', label: 'Charlie', depends_on: ['B'],       kind: 'conceptual' },
  { id: 'D', label: 'Delta',   depends_on: ['B'],       kind: 'conceptual' },
  { id: 'E', label: 'Echo',    depends_on: ['C', 'D'],  kind: 'recall' },
  { id: 'Z', label: 'Zulu',    depends_on: ['E'],       kind: 'recall' },
]);

test('map: reached nodes are named, frontier nodes are NOT', () => {
  const m = buildMap(CHAIN, ['A', 'B'], 'B');
  const named = m.nodes.filter((n) => n.label);
  assert.deepEqual(named.map((n) => n.id).sort(), ['A', 'B']);
  for (const n of m.nodes.filter((x) => x.state === 'frontier')) {
    assert.equal(n.label, undefined, 'a frontier concept leaked its name');
  }
});

test('map: an unreached concept name never appears anywhere in the payload', () => {
  const json = JSON.stringify(buildMap(CHAIN, ['A'], 'A'));
  for (const secret of ['Bravo', 'Charlie', 'Delta', 'Echo', 'Zulu']) {
    assert.ok(!json.includes(secret), secret + ' leaked into the map');
  }
  assert.ok(json.includes('Alpha'), 'the reached concept should be named');
});

test('map: the frontier is ONE ring out, never two', () => {
  const m = buildMap(CHAIN, ['A'], 'A');
  const ids = m.nodes.map((n) => n.id).sort();
  // A reached; B is its neighbour; C/D/E/Z are two or more rings away
  assert.deepEqual(ids, ['A', 'B']);
});

test('map: the frontier includes BOTH directions of a dependency', () => {
  // reached C only: B is its prerequisite, E depends on it. Both are one ring.
  const m = buildMap(CHAIN, ['C'], 'C');
  assert.deepEqual(m.nodes.map((n) => n.id).sort(), ['B', 'C', 'E']);
});

test('map: before the first answer, the roots show as the opening frontier', () => {
  // The rail was hidden until the learner answered, because nothing was reached.
  const m = buildMap(CHAIN, [], null);
  assert.ok(m.nodes.length > 0, 'the map was empty at session open');
  assert.deepEqual(m.nodes.map((n) => n.id), ['A'], 'only the root is reachable yet');
  assert.equal(m.nodes[0].state, 'frontier');
  assert.equal(m.nodes[0].label, undefined);
});

test('map: edges connect only included nodes', () => {
  const m = buildMap(CHAIN, ['A', 'B'], 'B');
  const ids = new Set(m.nodes.map((n) => n.id));
  for (const [from, to] of m.edges) {
    assert.ok(ids.has(from) && ids.has(to), 'an edge pointed at an excluded node');
  }
});

test('map: revisiting marks a concept current again, not closed', () => {
  const m = buildMap(CHAIN, ['A', 'B', 'A'], 'A');
  const a = m.nodes.find((n) => n.id === 'A');
  const b = m.nodes.find((n) => n.id === 'B');
  assert.equal(a.state, 'current', 'a re-probed concept still read as finished');
  assert.equal(b.state, 'closed');
});

// ── the adaptive count: no denominator, because the length is unknown ──

test('the spine reports concepts covered, and no fake fraction', () => {
  const spine = shapeSessionSpine({
    payload: CHAIN, scanTarget: 5,
    probeState: { principle_id: 'Z', probes: 1, seen: ['A', 'B', 'C', 'D', 'E', 'Z'] },
  });
  // six covered against a "target" of five: the target does not bound the walk
  assert.equal(spine.covered, 6);
  assert.equal(spine.progress, null, 'a fraction was reported for an unbounded walk');
});

test('closedIn accumulates across a revisit instead of freezing the first count', () => {
  // The live complaint: a concept re-probed still read "Closed in 1".
  let st = { principle_id: 'A', probes: 1, closedIn: {} };
  const afterLeavingA = mergeClosedIn(st, 'B');
  assert.deepEqual(afterLeavingA, { A: 1 });
  st = { principle_id: 'A', probes: 2, closedIn: afterLeavingA };
  assert.deepEqual(mergeClosedIn(st, 'B'), { A: 3 }, 'the revisit was discarded');
});

// ── the typical scan length (2026-08-20, second live walk) ────────────
// "A bunch of not-reached concepts" read as "unknown amount left", which is worse
// than saying nothing. There is no denominator — the scan's length is decided turn
// by turn — but there IS a real distribution, so the rail states an expectation.

test('the spine ships a typical range, sourced and bounded', () => {
  const spine = shapeSessionSpine({
    payload: FIVE, probeState: { principle_id: 'P1', probes: 1, seen: ['P1'] },
  });
  assert.ok(spine.typical, 'no expectation was offered at all');
  assert.ok(spine.typical.low >= 1 && spine.typical.high > spine.typical.low,
    'the range is not a range');
  assert.ok(spine.typical.high <= 30, 'an unbounded "typical" is not an expectation');
});

test('the typical range is NOT used as a denominator anywhere', () => {
  const spine = shapeSessionSpine({
    payload: FIVE, probeState: { principle_id: 'P1', probes: 1, seen: ['P1'] },
  });
  assert.equal(spine.progress, null, 'the expectation got turned back into a fraction');
});

// ─────────────────────────────────────────────────────────────────────
// THE LABEL IS NOT A NAME — the 2026-08-26 walk leak.
//
// A Decomposer label is ground truth (agent_decomposer.md: "be fully explicit:
// state the correct answer"). The session-redesign spec routed it to the rail and
// to the "Now:" heading as if it were a title, so the learner read the answer to
// the question about to be asked. See the AMENDMENT section of
// notes/specs/probe_session_redesign_spec.md.
//
// COUNTER-EXAMPLE for every test below: make pickConcept return `p.label` again
// (the pre-2026-08-26 line) and all four go red.
// ─────────────────────────────────────────────────────────────────────

const { conceptName } = require('../../lib/probe-spine');

// Verbatim from probe_materials 4b9e41bc ("DFS"), the material Taylor walked.
const LEAKY_HIERARCHY = [
  { id: 'P7', label: 'Memoized Fibonacci runtime: O(n) time because each of the O(n) distinct subproblems is computed exactly once', depends_on: [], kind: 'conceptual' },
  { id: 'P11', label: 'Triple Step recurrence: ways(n) = ways(n-1) + ways(n-2) + ways(n-3), with base cases ways(0)=1, ways(1)=1, ways(2)=2', depends_on: ['P7'], kind: 'conceptual' },
];

test('a concept name carries no text from after the label separator', () => {
  const spine = shapeSessionSpine({
    payload: { principle_hierarchy: LEAKY_HIERARCHY },
    probeState: { principle_id: 'P7', seen: ['P7'] },
  });
  const names = spine.concepts.map((c) => c.label)
    .concat(spine.map.nodes.map((n) => n.label || ''));
  for (const n of names) {
    assert.ok(!/O\(n\)/.test(n), `an answer leaked into a concept name: ${n}`);
    assert.ok(!/ways\(n-1\)/.test(n), `a recurrence leaked into a concept name: ${n}`);
    assert.ok(!/because/i.test(n), `an explanation leaked into a concept name: ${n}`);
  }
  assert.equal(spine.concepts[0].label, 'Memoized Fibonacci runtime');
});

test('nothing in the wire payload contains the full label', () => {
  const spine = shapeSessionSpine({
    payload: { principle_hierarchy: LEAKY_HIERARCHY },
    probeState: { principle_id: 'P11', seen: ['P7', 'P11'] },
  });
  const wire = JSON.stringify(spine);
  assert.ok(!wire.includes('computed exactly once'), 'the full label crossed the firewall');
  assert.ok(!wire.includes('ways(n-2)'), 'the recurrence crossed the firewall');
});

test('a label that is a sentence with no name yields NO name, not a truncation', () => {
  // Verbatim from probe_materials "Price Ceiling" — no separator, states the answer.
  const spine = shapeSessionSpine({
    payload: {
      principle_hierarchy: [
        { id: 'P1', label: 'The shortage is the gap between quantity demanded and quantity supplied at the forced price', depends_on: [], kind: 'conceptual' },
      ],
    },
    probeState: { principle_id: 'P1', seen: ['P1'] },
  });
  // Empty, NOT the first six words — a half-sentence still hands over the claim, and
  // the client renders "Area N" and draws no heading when the name is empty.
  assert.equal(spine.concepts[0].label, '');
});

test('conceptName leaves a real short name alone', () => {
  assert.equal(conceptName('Recursion tree'), 'Recursion tree');
  assert.equal(conceptName('Base cases and recursive case definition'), 'Base cases and recursive case definition');
  assert.equal(conceptName('Top-down recursive approach (divide case N into subproblems)'), 'Top-down recursive approach');
  assert.equal(conceptName(''), '');
  assert.equal(conceptName(null), '');
});

// The four holes the 2026-08-26 intent-check found in the first derivation. Each
// line below leaked a claim past the word count. COUNTER-EXAMPLE for all of them:
// revert conceptName to `split(/[:—–;]/)` + a $-anchored parenthetical strip and
// every assertion here goes red with the gloss still attached.
test('conceptName suppresses a claim the word count cannot catch', () => {
  // Nested parens: the $-anchored strip could not match the outer group at all.
  assert.equal(conceptName('Runtime (O(n))'), 'Runtime');
  // Unbalanced fragment left by splitting inside a parenthetical.
  assert.equal(conceptName('Recursion tree (n calls: one per node)'), '');
  // A SPACED hyphen is a separator; an unspaced one is part of a name.
  assert.equal(conceptName('Shortage - Qd minus Qs'), 'Shortage');
  assert.equal(conceptName('Half-and-half approach'), 'Half-and-half approach');
  // Relational notation is an answer in five words.
  assert.equal(conceptName('Total revenue = P × Q'), '');
  assert.equal(conceptName('Cost = O(n log n)'), '');
  // A comma fronts a gloss; cutting there only ever shortens.
  assert.equal(conceptName('Base cases, one per hop size'), 'Base cases');
});
