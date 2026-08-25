// =====================================================================
// open-question-mint.test.js — #320, the minted open question
// =====================================================================
// WHAT THIS PINS. The question that OPENS each principle is minted offline by
// the Decomposer (Opus, holding the whole element set) and handed to Agent 3
// (Sonnet, live) to deploy verbatim. A3 never authors its own.
//
// WHY IT IS A CONTRACT TEST. Every failure here is silent. An A3 that quietly
// falls back to improvising produces a session that looks completely normal and
// is pedagogically wrong in the one place that matters most — Scott's Isaiah 45
// case (session 67eab3f1, msg 17566) opened a five-element movement with a
// one-element identification question and nobody noticed until he read the
// transcript. Nothing throws, nothing fails, the score still computes.
//
// THE TWO ASSERTIONS THAT CARRY THE MOST WEIGHT:
//   1. the forward-copy does NOT depend on scoring_path being present, and
//   2. rejection fires at DECOMPOSE time and NOT at approve-time promotion.
// (2) is Taylor's ruling of 2026-08-25: every master in production today was
// carved before this field existed, so a promotion-time gate would brick every
// live project the moment it deployed.

const test = require('node:test');
const assert = require('node:assert');
const { attachElementSubstrate } = require('../../lib/element-substrate-brief');
const {
  validateDecomposePayload,
  validateMaster,
} = require('../../lib/master-gameplan-schema');
const { DECOMPOSE_SOURCE_TOOL_SCHEMA } = require('../../lib/decompose-tool-schema');

const OQ = 'What is the quarrel in this movement, and how does the text answer it?';

// A unit shaped the way Scott's Decomposer mints one: the element substrate plus
// the newly-required open question.
function unit(unitId, overrides = {}) {
  return {
    unit_id: unitId,
    label: `unit ${unitId}`,
    depends_on: [],
    canonical_branch: { label: 'branch', canonical_text: 'the branch text' },
    leaves: [{ leaf_key: `${unitId}_lf1`, label: 'a leaf' }],
    open_question: OQ,
    scoring_n: 2,
    scoring_path: [
      { step_key: `${unitId}_s1`, kind: 'derivable', prompt: 'q1', canonical: 'a1', builds_on: [] },
      { step_key: `${unitId}_s2`, kind: 'derivable', prompt: 'q2', canonical: 'a2', builds_on: [] },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// The forward-copy — master node → session brief
// ---------------------------------------------------------------------------

test('open_question forward-copies onto the principle verbatim', () => {
  const gameplan = { principle_hierarchy: [{ id: 'p1', label: 'P1', unit_id: 'u1' }] };
  const { gameplan: out } = attachElementSubstrate(gameplan, { decomposition: [unit('u1')] });
  assert.strictEqual(out.principle_hierarchy[0].open_question, OQ);
});

test('open_question forward-copies even when the node carries NO element set', () => {
  // COUNTER-EXAMPLE this test exists for: attaching open_question inside the
  // existing `if (!scoring_path) continue` guard. That reads as tidy — both
  // fields come off the same node — and it silently strips the open question
  // from every principle whose node has no scoring_path, which is every carve
  // the currently-published Decomposer produces. A3 would then have no minted
  // question for exactly the nodes it is most likely to improvise on.
  const bare = unit('u1');
  delete bare.scoring_path;
  delete bare.scoring_n;

  const gameplan = { principle_hierarchy: [{ id: 'p1', label: 'P1', unit_id: 'u1' }] };
  const { gameplan: out } = attachElementSubstrate(gameplan, { decomposition: [bare] });

  assert.strictEqual(out.principle_hierarchy[0].open_question, OQ);
  assert.strictEqual(out.principle_hierarchy[0].scoring_path, undefined);
});

test('a master without open_question attaches nothing, and does not throw', () => {
  const legacy = unit('u1');
  delete legacy.open_question;

  const gameplan = { principle_hierarchy: [{ id: 'p1', label: 'P1', unit_id: 'u1' }] };
  const { gameplan: out } = attachElementSubstrate(gameplan, { decomposition: [legacy] });

  assert.strictEqual(out.principle_hierarchy[0].open_question, undefined);
  // the substrate still attaches — the two fields are independent in both directions
  assert.strictEqual(out.principle_hierarchy[0].scoring_n, 2);
});

test('a principle with no unit_id is left alone', () => {
  const gameplan = { principle_hierarchy: [{ id: 'p1', label: 'P1' }] };
  const { gameplan: out } = attachElementSubstrate(gameplan, { decomposition: [unit('u1')] });
  assert.strictEqual(out.principle_hierarchy[0].open_question, undefined);
});

// ---------------------------------------------------------------------------
// Rejection — at decompose time, and only there
// ---------------------------------------------------------------------------

test('a carve carrying open_question on every unit is valid', () => {
  const r = validateDecomposePayload({ decomposition: [unit('u1'), unit('u2')] });
  assert.strictEqual(r.valid, true, JSON.stringify(r.errors));
});

// The flag exists because requiring the field the moment this deploys would fail
// EVERY carve until Scott publishes the Decomposer prompt that emits it — his
// prompt cannot emit a field it has never been told about. Scott's own gate:
// "current prompts stay live until the tool schema ACCEPTS both fields."
// Accepting ships now; requiring flips with his publish.
function withOpenQuestionRequired(fn) {
  const prev = process.env.OPEN_QUESTION_REQUIRED;
  process.env.OPEN_QUESTION_REQUIRED = '1';
  try { fn(); } finally {
    if (prev === undefined) delete process.env.OPEN_QUESTION_REQUIRED;
    else process.env.OPEN_QUESTION_REQUIRED = prev;
  }
}

test('FLAG OFF: a carve with no open_question anywhere still validates', () => {
  // The shipping default, and the assertion that keeps this deploy safe. If this
  // ever goes red, decompose is broken for every user the moment it deploys.
  const bare = unit('u1');
  delete bare.open_question;
  const r = validateDecomposePayload({ decomposition: [bare] });
  assert.strictEqual(r.valid, true, JSON.stringify(r.errors));
});

test('FLAG ON: a carve missing open_question on ANY unit is rejected whole', () => {
  withOpenQuestionRequired(() => {
    const bad = unit('u2');
    delete bad.open_question;
    const r = validateDecomposePayload({ decomposition: [unit('u1'), bad, unit('u3')] });
    assert.strictEqual(r.valid, false);
  });
});

test('FLAG ON: an EMPTY open_question is rejected — a blank entry is not an entry', () => {
  withOpenQuestionRequired(() => {
    const r = validateDecomposePayload({ decomposition: [unit('u1', { open_question: '   ' })] });
    assert.strictEqual(r.valid, false);
  });
});

test('the blank check binds even with the flag OFF, when the field IS present', () => {
  // `pattern: \S` lives on the base schema, so it applies wherever the field
  // appears. A Decomposer that emits an empty string is not "not emitting yet" —
  // it is emitting a broken entry, and that should fail on either side of the flag.
  const r = validateDecomposePayload({ decomposition: [unit('u1', { open_question: '' })] });
  assert.strictEqual(r.valid, false);
});

test('promotion of a LEGACY master with no open_question still succeeds', () => {
  // Taylor's 2026-08-25 ruling, and the reason the strictness lives on the
  // decompose payload rather than the base schema. COUNTER-EXAMPLE: adding
  // 'open_question' to _masterSchema.properties.decomposition.items.required
  // turns this green test red — and in production it 409s every project carved
  // before the field existed.
  const legacy = unit('u1');
  delete legacy.open_question;
  const r = validateMaster({
    scope: 'Isaiah 45',
    standard_of_mastery: {
      target: 'conceptual',
      mastery_unit: 'movements',
      done_looks_like: 'can reason the quarrel unaided',
      depth: 'through the potter passage',
    },
    decomposed_source_material: 'prose',
    decomposition: [legacy],
    curriculum: [
      { session_index: 1, units: ['u1'], focus: 'the quarrel', rationale: 'the whole movement' },
    ],
  });
  assert.strictEqual(r.valid, true, JSON.stringify(r.errors));
});

// ---------------------------------------------------------------------------
// The tool contracts
// ---------------------------------------------------------------------------

test("the Decomposer's tool schema ACCEPTS open_question with the flag off", () => {
  const items = DECOMPOSE_SOURCE_TOOL_SCHEMA.properties.decomposition.items;
  assert.ok(items.properties.open_question,
    'the field must be named in the tool contract, not only in the prompt prose — a '
    + 'field the model is only told about in prose is one it omits under load');
  assert.ok(!items.required.includes('open_question'),
    'requiring it before Scott publishes the Decomposer that emits it fails every carve');
});

test("the Decomposer's tool schema REQUIRES open_question once the flag is on", () => {
  // The constant is built at require time, so the flag has to be set before the
  // module loads — hence the cache bust rather than the helper used above.
  const prev = process.env.OPEN_QUESTION_REQUIRED;
  const modPath = require.resolve('../../lib/decompose-tool-schema');
  process.env.OPEN_QUESTION_REQUIRED = '1';
  delete require.cache[modPath];
  try {
    const fresh = require('../../lib/decompose-tool-schema');
    const required = fresh.DECOMPOSE_SOURCE_TOOL_SCHEMA.properties.decomposition.items.required;
    assert.ok(required.includes('open_question'));
  } finally {
    if (prev === undefined) delete process.env.OPEN_QUESTION_REQUIRED;
    else process.env.OPEN_QUESTION_REQUIRED = prev;
    delete require.cache[modPath];
  }
});

test("Agent 2's gameplan tool schema NEVER shows open_question", () => {
  // The strip is the protection, not the instruction. A model that can see the
  // field is a model that can author a competing one, and two answer keys for
  // one principle is worse than none — the wrong one silently becomes what A3
  // opens on. Same reasoning that already strips scoring_path/scoring_n.
  const { getGameplanTool } = require('../../server');
  const props = getGameplanTool().input_schema.properties.principle_hierarchy.items.properties;
  assert.strictEqual(props.open_question, undefined);
  assert.strictEqual(props.scoring_path, undefined);
  assert.strictEqual(props.scoring_n, undefined);
  // unit_id deliberately STAYS — it is the one part of this A2 does emit (#297)
  assert.ok(props.unit_id, 'unit_id must survive the strip');
});
