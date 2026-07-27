// Unit tests for runDecomposer — the Decomposer call site (one Sonnet call that
// reads the prof's source material and emits the cached diagnostic payload via the
// decompose_material tool). SINGLE attempt: retry lives in the /configure endpoint,
// so runDecomposer makes one call, validates, and returns or throws.
// callModelWithTool is injected — no real Anthropic call here.
//
// Run: node --test tests/unit/probe-v2-decomposer.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Ajv = require('ajv');

const { runDecomposer, DECOMPOSE_TOOL } = require('../../lib/probe-v2.js');

const VALID_PAYLOAD = {
  principle_hierarchy: [
    { id: 'p1', label: 'Price elasticity', depends_on: [], kind: 'conceptual' },
    { id: 'p2', label: 'Revenue direction', depends_on: ['p1'], kind: 'recall' },
  ],
  seeds: [{ problem: 'q', answer: 'a', rubric: 'r', extensions: [] }],
  depth_target: 'apply elasticity to revenue',
};

function toolUseResp(input) {
  return { content: [{ type: 'tool_use', name: 'decompose_material', input }] };
}

function makeDeps(overrides = {}) {
  const calls = { callModelWithTool: [] };
  const deps = Object.assign(
    {
      systemPrompt: 'DECOMPOSER PROMPT',
      validatePayload: () => true,
      callModelWithTool: async (sys, messages, tool, opts) => {
        calls.callModelWithTool.push({ sys, messages, tool, opts });
        return toolUseResp(VALID_PAYLOAD);
      },
    },
    overrides,
  );
  return { deps, calls };
}

test('runDecomposer returns the payload from the decompose_material tool_use', async () => {
  const { deps } = makeDeps();
  const r = await runDecomposer('source text', deps);
  assert.deepEqual(r, VALID_PAYLOAD);
});

test('runDecomposer forces decompose_material on Sonnet and feeds the source material', async () => {
  const { deps, calls } = makeDeps();
  await runDecomposer('the law of demand says price and quantity move opposite', deps);
  const call = calls.callModelWithTool[0];
  assert.equal(call.tool.name, 'decompose_material');
  assert.equal(call.opts.model, 'claude-sonnet-4-6');
  assert.ok(call.messages[0].content.includes('the law of demand'), 'source material must be in the input');
});

test('runDecomposer throws when there is no tool_use block (retry handled upstream)', async () => {
  const { deps } = makeDeps({ callModelWithTool: async () => ({ content: [{ type: 'text', text: 'no tool' }] }) });
  await assert.rejects(() => runDecomposer('x', deps), /no tool_use/);
});

test('runDecomposer throws when output fails schema validation', async () => {
  const { deps } = makeDeps({ validatePayload: () => false });
  await assert.rejects(() => runDecomposer('x', deps), /schema validation/);
});

// Truncation (stop_reason=max_tokens) is a DISTINCT, diagnosable failure — the
// payload JSON was cut off, so it must throw a clear "truncated" error rather
// than fall through to a confusing schema failure. Counter-example: omitting the
// stop_reason check → a truncated payload fails Ajv with a cryptic message.
test('runDecomposer throws a clear truncation error on stop_reason=max_tokens', async () => {
  const { deps } = makeDeps({
    callModelWithTool: async () => ({ stop_reason: 'max_tokens', content: [{ type: 'tool_use', name: 'decompose_material', input: VALID_PAYLOAD }] }),
  });
  await assert.rejects(() => runDecomposer('x', deps), /truncated/);
});

test('runDecomposer uses a generous max_tokens (16000) — one-time cost, never-truncate', async () => {
  const { deps, calls } = makeDeps();
  await runDecomposer('x', deps);
  assert.equal(calls.callModelWithTool[0].opts.max_tokens, 16000);
});

// #185 W21 (Pre-Test): the assessment format/register is folded into the source
// message so seeds mirror the exam. Present → an ASSESSMENT FORMAT block carrying
// the text; absent → the message is exactly as before (no stray block).
// Counter-example: dropping the assessmentFormat handling → the format never reaches
// the Decomposer and Pre-Test seeds don't mirror the exam.
test('runDecomposer folds assessment_format into the source message when present', async () => {
  const { deps, calls } = makeDeps({ assessmentFormat: '90-min closed-book, 5 multi-part FRQs, show all work' });
  await runDecomposer('the source', deps);
  const msg = calls.callModelWithTool[0].messages[0].content;
  assert.match(msg, /ASSESSMENT FORMAT \/ REGISTER/);
  assert.match(msg, /5 multi-part FRQs/);
  assert.match(msg, /the exam itself is NOT provided/i);
});

test('runDecomposer omits the assessment block when no format is set (byte-identical to today)', async () => {
  const { deps: withNull, calls: c1 } = makeDeps({ assessmentFormat: null });
  const { deps: without, calls: c2 } = makeDeps(); // no key at all
  await runDecomposer('the source', withNull);
  await runDecomposer('the source', without);
  assert.doesNotMatch(c1.callModelWithTool[0].messages[0].content, /ASSESSMENT FORMAT/);
  assert.doesNotMatch(c2.callModelWithTool[0].messages[0].content, /ASSESSMENT FORMAT/);
});

test('runDecomposer ignores a blank/whitespace assessment_format (no empty block)', async () => {
  const { deps, calls } = makeDeps({ assessmentFormat: '   ' });
  await runDecomposer('the source', deps);
  assert.doesNotMatch(calls.callModelWithTool[0].messages[0].content, /ASSESSMENT FORMAT/);
});

// #185 W22b (Gap-Finder bridging): an optional per-principle bridge_value the
// Decomposer MAY emit for non-derivable chain values. additionalProperties:false on
// the principle item means it had to be DECLARED to be emittable — this pins that.
// Counter-example: not declaring it → a payload carrying bridge_value is rejected,
// so the Decomposer can never supply the value and bridging stays derivable-only.
test('DECOMPOSE_TOOL: optional bridge_value on a principle is accepted; unknown fields still rejected', () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(DECOMPOSE_TOOL.input_schema);

  const withBridge = JSON.parse(JSON.stringify(VALID_PAYLOAD));
  withBridge.principle_hierarchy[0].bridge_value = '$15 contribution per unit';
  assert.equal(validate(withBridge), true, 'a principle WITH bridge_value must validate');

  // Still optional — omitting it is fine (VALID_PAYLOAD has none).
  assert.equal(validate(VALID_PAYLOAD), true, 'bridge_value is optional');

  const bogus = JSON.parse(JSON.stringify(VALID_PAYLOAD));
  bogus.principle_hierarchy[0].not_a_field = 'x';
  assert.equal(validate(bogus), false, 'additionalProperties:false still rejects an undeclared field');

  const emptyBridge = JSON.parse(JSON.stringify(VALID_PAYLOAD));
  emptyBridge.principle_hierarchy[0].bridge_value = '';
  assert.equal(validate(emptyBridge), false, 'bridge_value must be non-empty (pattern \\S) when present');
});

test('DECOMPOSE_TOOL: required top-level fields, kind enum, additionalProperties false, no top-level allOf', () => {
  const s = DECOMPOSE_TOOL.input_schema;
  assert.equal(s.additionalProperties, false);
  assert.deepEqual([...s.required].sort(), ['depth_target', 'principle_hierarchy', 'seeds']);
  assert.deepEqual(s.properties.principle_hierarchy.items.properties.kind.enum, ['conceptual', 'recall']);
  assert.equal(s.properties.seeds.items.properties.extensions.type, 'array');
  assert.ok(!('allOf' in s), 'tool_use gotcha: no top-level allOf');
});

// The schema is the live contract the server compiles + validates the Decomposer's
// output against. This pins it actually COMPILES under Ajv and accepts a valid
// payload / rejects a missing required field (counter-example: a typo'd nested
// schema that always passes → garbage payloads reach the Prober).
test('DECOMPOSE_TOOL compiles under Ajv and accepts valid / rejects missing-field payloads', () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(DECOMPOSE_TOOL.input_schema);
  assert.equal(validate(VALID_PAYLOAD), true);

  const missingAnswer = JSON.parse(JSON.stringify(VALID_PAYLOAD));
  delete missingAnswer.seeds[0].answer;
  assert.equal(validate(missingAnswer), false, 'a seed without an answer must be rejected');

  const badKind = JSON.parse(JSON.stringify(VALID_PAYLOAD));
  badKind.principle_hierarchy[0].kind = 'procedural';
  assert.equal(validate(badKind), false, 'kind outside the enum must be rejected');
});
