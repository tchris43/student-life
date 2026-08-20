// Unit tests for the ELEMENT SUBSTRATE on the decompose_source payload — shared-todo
// #276 item 1 (Scott's spec, pasted in full on #277; Taylor ruled 2026-08-17
// "follow Scott's spec, reject on mismatch").
//
// WHAT THE SUBSTRATE IS. Summit's scoring moves from a holistic read of a principle to
// an ELEMENT engine: every node carries an authored `scoring_path` (an ordered list of
// steps) and `scoring_n`, and the teaching loop runs on k/n — n = the node's total
// authored DERIVABLE steps, k = how many the learner produced. The Decomposer mints the
// substrate (prompt v13c); Agent 3 descends against it; Agent 4 grades over it. This
// file pins the FIRST wiring item: that the Decomposer's own payload carries the
// substrate and that an internally-inconsistent one is rejected at the decompose turn.
//
// WHY A VALIDATOR AT ALL — the finding that motivated these tests (2026-08-17).
// Scott's spec states that until the backend accepts these fields the v13c tool call
// fails validation → model_failed. Measured against the live gates, that is NOT what
// happens: decomposition nodes are `additionalProperties: true` all the way down, so a
// v13c node ALREADY passes both DECOMPOSE_SOURCE_TOOL_SCHEMA and
// validateDecomposePayload untouched — including a node whose scoring_n is flatly wrong
// (99 on a node with 2 derivable steps). Nothing was blocked; nothing was checked
// either. These tests are the check.
//
// ADDITIVE, NOT REQUIRED — deliberate, and the reason nothing breaks on deploy. A node
// with NO scoring_path is legal: that is every carve the currently-published Decomposer
// produces, and every master carved before the cutover. The checks fire only on a node
// that HAS the substrate. Same posture as `links` and per-leaf `kind` (#258, Taylor
// 2026-08-10) — strictness never rejects a carve Scott's live contract calls correct.
//
// Run: node --test tests/unit/element-substrate-scoring-path.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateDecomposePayload,
} = require('../../lib/master-gameplan-schema.js');
const { DECOMPOSE_SOURCE_TOOL_SCHEMA } = require('../../lib/decompose-tool-schema.js');

// A #258-shaped payload PLUS the v13c element substrate on the first node.
// scoring_n = 2 = the two kind:'derivable' steps; the kind:'input' step is a GIVEN
// (it hands the learner a fact and points at a leaf), so it is not something the
// learner produces and never counts toward n.
function goodPayload() {
  return {
    decomposed_source_material: 'the teaching prose',
    decomposition: [
      {
        unit_id: 'p1',
        label: 'Overlapping subproblems',
        depends_on: [],
        canonical_branch: {
          label: 'Overlapping subproblems',
          canonical_text: 'the same subproblem is solved more than once',
        },
        leaves: [
          { leaf_key: 'p1.recurrence', label: 'the recurrence', kind: 'conceptual' },
        ],
        scoring_n: 2,
        scoring_path: [
          {
            step_key: 'p1.s1',
            kind: 'derivable',
            prompt: 'why does the naive recursion repeat work?',
            canonical: 'because the same subproblem is reached down more than one branch',
            builds_on: [],
          },
          {
            step_key: 'p1.s2',
            kind: 'input',
            prompt: 'you are given the recurrence',
            leaf_ref: 'p1.recurrence',
          },
          {
            step_key: 'p1.s3',
            kind: 'derivable',
            prompt: 'so what do you store, and what does that buy?',
            canonical: 'store each solved subproblem once; the repeats become lookups',
            builds_on: ['p1.s1'],
          },
        ],
      },
      {
        unit_id: 'p2',
        label: 'Memoization',
        depends_on: ['p1'],
        canonical_branch: { label: 'Memoization', canonical_text: 'cache the solved subproblem' },
        leaves: [{ leaf_key: 'p2.table', label: 'the memo table', kind: 'conceptual' }],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// The accept path
// ---------------------------------------------------------------------------

// CE: fails if the substrate is ever added to a `required` list, or if a strict
// `additionalProperties: false` is introduced on decomposition nodes — either would
// reject the v13c carve this whole cutover exists to accept.
test('a v13c node carrying a consistent scoring_path validates', () => {
  const r = validateDecomposePayload(goodPayload());
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if scoring_path/scoring_n are made required. This is the case that keeps
// the CURRENTLY-PUBLISHED Decomposer working — its carves have no substrate at all —
// and it is why this can deploy ahead of Scott's v13c publish.
test('a node with NO scoring_path is still accepted', () => {
  const p = goodPayload();
  delete p.decomposition[0].scoring_n;
  delete p.decomposition[0].scoring_path;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if the empty path is treated as "no substrate" and skipped. An authored
// empty path with n=0 is a node the Decomposer judged to have no derivable elements —
// its call, consistent, and legal.
test('an empty scoring_path with scoring_n 0 is accepted', () => {
  const p = goodPayload();
  p.decomposition[0].scoring_n = 0;
  p.decomposition[0].scoring_path = [];
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// scoring_n === count(derivable) — the spec's one named validator
// ---------------------------------------------------------------------------

// SUPERSEDED 2026-08-20 by Scott's ruling on #298 ask 4, which restored his 08-18
// position: "the count drifts run-to-run, so do not reject on mismatch." This test
// previously asserted a hard reject and its counter-example was "fails if the check is
// downgraded to a warning" — that downgrade is now the intended behavior. Rejecting a
// mismatch means a real carve whose count wobbles cannot be promoted at all.
//
// CE: fails if a mismatch is either dropped entirely (the drift stops being measurable,
// and the drift is what decides whether this can ever be tightened) or promoted back to
// a hard error (a wobbling carve becomes unpublishable).
test('a mismatched scoring_n is a recorded WARNING, not a rejection', () => {
  const p = goodPayload();
  p.decomposition[0].scoring_n = 99;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
  assert.ok(
    (r.warnings || []).some((w) => w.code === 'scoring_n_mismatch'),
    JSON.stringify(r.warnings),
  );
});

// CE: fails if `input` steps are counted toward n. They are GIVENS — handed to the
// learner, never produced by them — so counting them would inflate the denominator and
// make every learner look permanently short of the mark.
test('input steps do not count toward scoring_n', () => {
  // The INTENT is unchanged and still load-bearing — counting givens would inflate the
  // denominator and make every learner look permanently short. Only the VERDICT moved:
  // the disagreement is now surfaced as a warning rather than a rejection (#298 ask 4).
  const p = goodPayload();
  p.decomposition[0].scoring_n = 3; // 3 steps, but only 2 are derivable
  const r = validateDecomposePayload(p);
  const w = (r.warnings || []).find((x) => x.code === 'scoring_n_mismatch');
  assert.ok(w, JSON.stringify(r.warnings));
  assert.equal(w.derivable, 2, 'the input step is excluded from the derivable count');
});

// CE: fails if a missing scoring_n is allowed to sit beside a present scoring_path.
// A half-authored substrate is worse than none: A4 would read n as undefined and the
// k/n signal the whole loop runs on becomes NaN, silently.
test('a scoring_path with no scoring_n is rejected', () => {
  // STILL a hard reject — Scott kept this half explicitly (#298 ask 4). The code moved
  // from scoring_n_mismatch to its own scoring_n_missing, because conflating it with
  // drift is what made the ruling impossible to honor.
  const p = goodPayload();
  delete p.decomposition[0].scoring_n;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'scoring_n_missing'), JSON.stringify(r.errors));
});

// CE: fails if the check is triggered by scoring_path alone. This is the MIRROR of the
// case above and the worse of the two: a denominator with no elements under it gives
// every learner k/n = 0/5 forever, and nothing in the payload is malformed enough for
// any other gate to notice. Surfaced by the intent-check pass, 2026-08-17.
test('a scoring_n with no scoring_path is rejected', () => {
  // STILL a hard reject, and deliberately OUTSIDE Scott's mismatch ruling: this is not
  // drift between a count and a real path, it is a denominator with no elements under
  // it. Every learner reads k/n = 0/n forever and no other gate notices. Its own code,
  // scoring_n_without_path, so it can never be relaxed by a future mismatch decision.
  const p = goodPayload();
  delete p.decomposition[0].scoring_path;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'scoring_n_without_path'), JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// canonical is the correctness gate — required on every derivable step
// ---------------------------------------------------------------------------

// CE: fails if canonical becomes optional on derivable steps. A derivable step with no
// answer key cannot be graded, so A4 would either pass everything or fail everything at
// that step — silent, and only visible as a score nobody can explain.
test('a derivable step with no canonical is rejected', () => {
  const p = goodPayload();
  delete p.decomposition[0].scoring_path[0].canonical;
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(
    r.errors.some((e) => e.code === 'derivable_step_missing_canonical'),
    JSON.stringify(r.errors),
  );
});

// CE: fails if canonical is required on ALL steps rather than derivable ones. Scott's
// contract says canonical is absent on `input` — requiring it there rejects a correct carve.
test('an input step with no canonical is accepted', () => {
  const r = validateDecomposePayload(goodPayload()); // p1.s2 is input, has no canonical
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// step_key disjointness — Scott's "unique + stable, disjoint from every unit_id and
// leaf_key". Mirrors the leaf_key integrity checks exactly, and for the same reason:
// unit_ids and leaf_keys already share one node_key namespace under a
// (scope_id, node_key) UNIQUE, so a colliding step_key is a corruption waiting on
// whichever downstream write lands second.
// ---------------------------------------------------------------------------

// CE: fails if step_key uniqueness is made document-wide. Taylor ruled PER-PRINCIPLE
// 2026-08-17: Scott's spec says "unique + stable" without naming a scope, and a
// document-wide check rejects the WHOLE carve if his Decomposer names steps simply
// (s1, s2 inside each node) — a carve his own contract calls correct, dead-ending the
// learner in the #272 shape. This is the test that catches that regression.
test('the same step_key in two DIFFERENT principles is accepted', () => {
  const p = goodPayload();
  p.decomposition[1].scoring_n = 1;
  p.decomposition[1].scoring_path = [
    {
      step_key: 'p1.s1', // identical to a step in p1, and legal
      kind: 'derivable',
      prompt: 'what does the table buy you?',
      canonical: 'each subproblem is solved once',
      builds_on: [],
    },
  ];
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
});

// CE: fails if duplicate step_keys are tolerated WITHIN a principle — two steps under
// one key means A4 scores one of them twice and the other never, with no error anywhere.
test('a duplicate step_key within one principle is rejected', () => {
  const p = goodPayload();
  p.decomposition[0].scoring_path[2].step_key = 'p1.s1';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.code === 'duplicate_step_key'), JSON.stringify(r.errors));
});

// CE: fails if the unit_id namespace is not checked against step_keys.
test('a step_key colliding with a unit_id is rejected', () => {
  const p = goodPayload();
  p.decomposition[0].scoring_path[0].step_key = 'p2';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(
    r.errors.some((e) => e.code === 'step_key_collides_with_unit'),
    JSON.stringify(r.errors),
  );
});

// CE: fails if the leaf_key namespace is not checked against step_keys.
test('a step_key colliding with a leaf_key is rejected', () => {
  const p = goodPayload();
  p.decomposition[0].scoring_path[0].step_key = 'p2.table';
  const r = validateDecomposePayload(p);
  assert.equal(r.valid, false);
  assert.ok(
    r.errors.some((e) => e.code === 'step_key_collides_with_leaf'),
    JSON.stringify(r.errors),
  );
});

// ---------------------------------------------------------------------------
// The tool schema the MODEL sees
// ---------------------------------------------------------------------------

// CE: fails if the fields are left undescribed in the tool schema. This is the half of
// item 1 that has nothing to do with validation: additionalProperties:true means an
// undescribed field is ACCEPTED, but the Decomposer is far likelier to emit a field its
// tool contract names than one it only knows about from prose in its prompt.
test('the decompose_source tool schema describes scoring_n and scoring_path', () => {
  const node = DECOMPOSE_SOURCE_TOOL_SCHEMA.properties.decomposition.items;
  assert.ok(node.properties.scoring_n, 'scoring_n missing from the tool schema');
  assert.ok(node.properties.scoring_path, 'scoring_path missing from the tool schema');
  const step = node.properties.scoring_path.items;
  assert.deepEqual(step.properties.kind.enum, ['derivable', 'input']);
  for (const f of ['step_key', 'kind', 'prompt', 'canonical', 'builds_on', 'leaf_ref']) {
    assert.ok(step.properties[f], `step field ${f} missing from the tool schema`);
  }
});

// CE: fails if someone expresses "canonical required when kind is derivable" as JSON
// Schema if/then/allOf inside the tool contract. Anthropic rejects several composition
// keywords in an input_schema (top-level allOf is a known 400), and a rejected schema
// takes the decompose turn down entirely. That rule is enforced semantically instead —
// see the derivable_step_missing_canonical test above.
test('the tool schema uses no JSON-Schema composition keywords', () => {
  const s = JSON.stringify(DECOMPOSE_SOURCE_TOOL_SCHEMA);
  for (const kw of ['"allOf"', '"anyOf"', '"oneOf"', '"if"', '"then"', '"not"']) {
    assert.ok(!s.includes(kw), `tool schema contains ${kw}`);
  }
});

// =====================================================================
// #276 item 2 — the substrate SURVIVES the Architect and the approve merge
// =====================================================================
// Scott's item 2: "Architect (propose_curriculum) consumes the decomposition whole,
// points at unit_ids, does NOT re-emit scoring_path. Confirm scoring_path/scoring_n
// survive on the persisted decomposition and no validation strips unknown node
// fields. Low-risk."
//
// It IS low-risk today, and that is exactly why it needs a test rather than a
// confirmation. A grep proves it holds this afternoon; the substrate is a brand-new
// field that no existing carve carries, so if a future edit starts normalizing
// decomposition nodes, NOTHING would go red — the master would simply promote
// without the element sets, the brief would carry none, and Agent 4 would fall back
// to grading over nothing. Silent, and only visible as scores that stopped meaning
// what they say.
//
// Reads: server.js#approve (merged = { ...merged, decomposition: storedDecomp } — a
// whole-object swap) and db.getProjectDecomposition (selects the jsonb column whole).
// Neither touches a node, which is what makes the survival claim true; these pin it.

const {
  validateMasterForPromotion: promote,
  validateMasterProposalNoDecomp: proposeNoDecomp,
} = require('../../lib/master-gameplan-schema.js');

// goodPayload() is the DECOMPOSE payload (what the Decomposer emits). Promotion runs
// on the whole master, so this wraps it with the fields the Architect contributes.
function masterCarrying(decompPayload) {
  return {
    scope: 'Dynamic programming, through memoized DFS.',
    standard_of_mastery: {
      target: 'Write a memoized recursion and say why it is faster.',
      mastery_unit: 'one problem, solved and explained',
      done_looks_like: 'the learner converts a naive recursion unaided',
      depth: 'working',
    },
    decomposed_source_material: decompPayload.decomposed_source_material,
    decomposition: decompPayload.decomposition,
    curriculum: [{ session_index: 1, units: ['p1', 'p2'], rationale: 'foundation first' }],
  };
}

// CE: fails if any promotion-path validation starts stripping or rejecting unknown
// node fields. This is the gate the reassembled master actually passes through at
// approve, so it is the real seam and not a proxy for it.
test('#276 item 2: a decomposition carrying the substrate promotes intact', () => {
  const master = masterCarrying(goodPayload());
  const out = promote(master);

  assert.strictEqual(out.valid, true, JSON.stringify(out.errors, null, 2));
  const node = master.decomposition[0];
  assert.ok(Array.isArray(node.scoring_path), 'the validator must not strip scoring_path');
  assert.strictEqual(typeof node.scoring_n, 'number', 'nor scoring_n');
});

// THE HONEST LIMIT ON ITEM 2 — read this before trusting the coverage above.
//
// The claim "the substrate survives approve" rests on two things this file CANNOT
// reach, because both live inside the /approve request handler in server.js:
//
//   1. the reassembly is a whole-object swap — `merged = { ...merged, decomposition:
//      storedDecomp }` (server.js, the #195 item 5 block). Nothing is copied field by
//      field, so nothing can be dropped.
//   2. db.getProjectDecomposition selects the `master_decomposition` jsonb column
//      whole and returns it untouched.
//
// Both were read and verified by hand on 2026-08-20. Neither is PINNED. A draft test
// that "checked" the swap by performing the same swap inline was written and deleted
// — it asserted its own setup and could never fail, which is worse than no test
// because it reads like coverage.
//
// What WOULD catch a regression here is an approve-path integration test against the
// real handler, which needs the server + a db double and does not exist for this
// route today. Until then, the promotion-validator test above is the real coverage:
// it pins that nothing in validation strips the substrate, which is the half most
// likely to change. The reassembly line itself is protected only by the comment
// sitting on it.

// CE: fails if `decomposition` is ever restored to the Architect's propose schema.
// Item 2's premise is that the Architect CANNOT re-author it — if it could, an
// Architect that re-emitted the decomposition without the substrate would overwrite
// the Decomposer's authored element sets with a stripped copy, and the merge above
// would never even be consulted (it only reads storage when the draft lacks one).
test('#276 item 2: a propose draft is valid with NO decomposition at all', () => {
  const draft = masterCarrying(goodPayload());
  delete draft.decomposition;

  assert.strictEqual(proposeNoDecomp(draft).valid, true, 'the Architect must not need to re-author it');
});
