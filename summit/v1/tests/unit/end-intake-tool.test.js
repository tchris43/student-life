// Unit tests for getEndIntakeTool — Anthropic tool-definition shape for the
// signal Agent 1 uses to mark intake complete.
//
// Run: node --test tests/unit/end-intake-tool.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// AUDIT: Require server.js. The require.main guard in server.js prevents
// app.listen() from firing when server.js is loaded this way.
const server = require('../../server.js');

// =====================================================================
// getEndIntakeTool — Anthropic tool-definition shape
// =====================================================================

// Test 1: shape — getEndIntakeTool returns the three required Anthropic
// tool-definition fields (name, description, input_schema).
//
// Counter-example: this test fails if getEndIntakeTool omits any of the
// three required fields, or if `name` drifts from 'end_intake' (Agent 1's
// system prompt will reference this exact name; a rename here would silently
// break A1's ability to signal intake complete).
test('getEndIntakeTool: returns object with name/description/input_schema', () => {
  const tool = server.getEndIntakeTool();
  assert.ok(tool, 'tool is returned');
  assert.strictEqual(tool.name, 'end_intake');
  assert.ok(
    typeof tool.description === 'string' && tool.description.length > 0,
    'description is a non-empty string'
  );
  assert.ok(
    typeof tool.input_schema === 'object' && tool.input_schema !== null,
    'input_schema is an object'
  );
});

// Test 2: signal-only — getEndIntakeTool's input_schema must accept no
// arguments. The tool is a pure signal (A1 calls it with {}); allowing
// inputs would let the model invent fields and obscure the signal.
//
// Counter-example: this test fails if someone adds an optional property
// to input_schema (e.g. for "reason" or "confidence"). At that point,
// the tool stops being a pure signal — A1's tool_use input could carry
// content that callers downstream would have to handle.
test('getEndIntakeTool: input_schema is an object with no properties allowed', () => {
  const tool = server.getEndIntakeTool();
  const schema = tool.input_schema;
  assert.strictEqual(schema.type, 'object');
  assert.deepStrictEqual(schema.properties, {});
  assert.strictEqual(schema.additionalProperties, false);
});
