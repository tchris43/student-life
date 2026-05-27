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

test('getGameplanTool: input_schema matches gameplan.json on disk except for top-level allOf/oneOf/anyOf', () => {
  const tool = server.getGameplanTool();
  const schemaPath = path.join(__dirname, '..', '..', 'schemas', 'gameplan.json');
  const onDisk = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const { allOf, oneOf, anyOf, ...expected } = onDisk;
  assert.deepStrictEqual(tool.input_schema, expected);

  // Belt-and-suspenders: confirm top-level keys are NOT present in tool input_schema.
  assert.strictEqual(tool.input_schema.allOf, undefined, 'allOf must not appear at top level (Anthropic 400 risk)');
  assert.strictEqual(tool.input_schema.oneOf, undefined, 'oneOf must not appear at top level (Anthropic 400 risk)');
  assert.strictEqual(tool.input_schema.anyOf, undefined, 'anyOf must not appear at top level (Anthropic 400 risk)');
});
