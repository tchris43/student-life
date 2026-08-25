// Unit tests for getGameplanTool — shape + schema-equivalence (drift catcher).
//
// Run: node --test tests/unit/gameplan-tool.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// AUDIT: Require server.js. The require.main guard in server.js prevents
// app.listen() from firing when server.js is loaded this way.
const server = require('../../server.js');

// =====================================================================
// getGameplanTool — Anthropic tool-definition shape
// =====================================================================

// Test 1: shape — getGameplanTool returns the three required Anthropic
// tool-definition fields (name, description, input_schema).
//
// Counter-example: this test fails if getGameplanTool omits any of the
// three required fields, or if `name` drifts from 'produce_gameplan' (the
// Agent 2 prompt expects this exact name; a rename here would silently
// break Agent 2's tool-use call without surfacing a clear error).
test('getGameplanTool: returns object with name/description/input_schema', () => {
  const tool = server.getGameplanTool();
  assert.ok(tool, 'tool is returned');
  assert.strictEqual(tool.name, 'produce_gameplan');
  assert.ok(
    typeof tool.description === 'string' && tool.description.length > 0,
    'description is a non-empty string'
  );
  assert.ok(
    typeof tool.input_schema === 'object' && tool.input_schema !== null,
    'input_schema is an object'
  );
});

// Test 2: schema equivalence (modulo top-level allOf/oneOf/anyOf strip) —
// getGameplanTool().input_schema deep-equals the contents of
// summit/v1/schemas/gameplan.json on disk, EXCEPT that the top-level
// allOf/oneOf/anyOf keys are stripped (Anthropic's tool_use API rejects
// them at the top level — see server.js#getGameplanTool AUDIT comment).
//
// Counter-example: this test fails if someone (a) hardcodes the schema
// inline instead of reading from disk, (b) the file path drifts, or
// (c) Anthropic later supports top-level allOf and someone forgets to
// remove the strip (which would be a regression in feature usage, not
// correctness — the test will pass even then, but in that case the
// strip should be removed and this test updated).
// Test 3: strict-mode flag — getGameplanTool returns strict: true so Anthropic's
// grammar-constrained sampling enforces our schema server-side. This is the
// load-bearing guarantee that prevents A2 from emitting bad enum values, missing
// required fields, or type mismatches.
//
// Counter-example: someone sets strict: false (or removes the field) thinking
// it's redundant with Ajv validation. Anthropic stops enforcing the schema
// during sampling, and we lose the guarantee that produce_gameplan inputs
// match the schema before Ajv ever sees them. Ajv would still catch shape
// errors and retry, but synthesis latency + cost go up and the demo path
// becomes flakier.
test('getGameplanTool: strict mode is NOT set (grammar size limit, 2026-05-27)', () => {
  const tool = server.getGameplanTool();
  // strict: true was dropped on 2026-05-27 because the v2.1.0 schema
  // pushed the compiled grammar past Anthropic's size limit. Ajv
  // post-validation in synthesizeAndStore catches schema-invalid output
  // and retries. See the audit comment in server.js#getGameplanTool.
  assert.notStrictEqual(
    tool.strict,
    true,
    'strict must NOT be true — schema is too large for grammar-constrained sampling. Ajv catches drift on retry.'
  );
});

test('getGameplanTool: input_schema matches gameplan.json on disk except for top-level allOf/oneOf/anyOf and the backend-written substrate fields', () => {
  const tool = server.getGameplanTool();
  const schemaPath = path.join(__dirname, '..', '..', 'schemas', 'gameplan.json');
  const onDisk = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const { allOf, oneOf, anyOf, ...expected } = onDisk;
  // #276 item 3: scoring_path/scoring_n live in the file for Ajv (the backend
  // forward-copies them onto the stored gameplan, which must still validate) but
  // are withheld from Agent 2. Mirror that here so the comparison stays a real
  // drift check on everything else. See the second test below for the intent.
  delete expected.properties.principle_hierarchy.items.properties.scoring_path;
  delete expected.properties.principle_hierarchy.items.properties.scoring_n;
  // #320: open_question is the third backend-written field, withheld for the same
  // reason and the sharpest case of it — it IS the entry to the principle, so an
  // A2 that can see it can author a competing entry for A3 to open on.
  delete expected.properties.principle_hierarchy.items.properties.open_question;
  assert.deepStrictEqual(tool.input_schema, expected);

  // Belt-and-suspenders: confirm top-level keys are NOT present in tool input_schema.
  assert.strictEqual(tool.input_schema.allOf, undefined, 'allOf must not appear at top level (Anthropic 400 risk)');
  assert.strictEqual(tool.input_schema.oneOf, undefined, 'oneOf must not appear at top level (Anthropic 400 risk)');
  assert.strictEqual(tool.input_schema.anyOf, undefined, 'anyOf must not appear at top level (Anthropic 400 risk)');
});

// =====================================================================
// #276 item 3 — what Agent 2 may and may not see of the element substrate
// =====================================================================
// The scoring substrate is a FORWARD-COPY off the master decomposition, not
// something Agent 2 authors (Scott's word, shared-todo #276). The split is
// enforced here because it is invisible everywhere else: both fields are in
// schemas/gameplan.json, so nothing but this strip keeps them out of A2's tool
// definition, and nothing about a gameplan carrying two competing answer keys
// would look wrong at a glance.
//
// Counter-example: someone "simplifies" getGameplanTool back to a plain
// pass-through of the file. Agent 2 starts seeing scoring_path, and a model that
// can see a field will eventually fill it — inventing an element set that
// overwrites, or races, the authored one the Decomposer minted. The invented one
// then becomes Agent 4's denominator and the learner's score is graded against
// steps nobody authored.
test('getGameplanTool: scoring_path + scoring_n are HIDDEN from Agent 2 (forward-copy, not re-derive)', () => {
  const tool = server.getGameplanTool();
  const item = tool.input_schema.properties.principle_hierarchy.items.properties;

  assert.strictEqual(item.scoring_path, undefined, 'A2 must not be shown scoring_path — it is copied from the master, never authored');
  assert.strictEqual(item.scoring_n, undefined, 'A2 must not be shown scoring_n — it is the master\'s count, never re-derived');
});

// Counter-example: the strip above is written too broadly (e.g. deleting every
// unknown key) and takes unit_id with it. A2 then cannot emit the pointer, the
// join never resolves, and the substrate silently never reaches any brief — the
// feature reads as "built" while being permanently inert.
test('getGameplanTool: unit_id IS exposed to Agent 2 — it is the one part A2 emits', () => {
  const tool = server.getGameplanTool();
  const item = tool.input_schema.properties.principle_hierarchy.items.properties;

  assert.ok(item.unit_id, 'A2 must be able to emit unit_id (#297) — it is the only join key');
  assert.strictEqual(item.unit_id.type, 'string');
});

// Counter-example: the strip mutates the require-cached schema object instead of
// the per-call copy, so the SECOND call returns a schema already missing the
// fields — or worse, a later reader of the file object sees them gone. The file
// is hot-reloaded per call today, but that is a property of this function, not a
// guarantee anyone downstream states.
test('getGameplanTool: the strip does not corrupt the schema on disk or across calls', () => {
  server.getGameplanTool();
  const second = server.getGameplanTool();
  assert.ok(second.input_schema.properties.principle_hierarchy.items.properties.unit_id);

  const onDisk = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', '..', 'schemas', 'gameplan.json'), 'utf8',
  ));
  const props = onDisk.properties.principle_hierarchy.items.properties;
  assert.ok(props.scoring_path, 'the file itself must keep scoring_path — Ajv validates the enriched gameplan against it');
  assert.ok(props.scoring_n, 'the file itself must keep scoring_n');
});
