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

// Test 2: handoff-carrying — getEndIntakeTool's input_schema exposes exactly
// one property, `handoff` (string), with additionalProperties:false. As of
// 2026-07-17 the tool is no longer signal-only: A1's structured handoff to
// Agent 2 rides in this arg instead of A1's visible text, so it stops leaking
// to the learner (streamed + persisted). `handoff` is INTENTIONALLY optional —
// synthesis must still fire if A1 omits it (A2 falls back to the transcript),
// so making it required would be a regression.
//
// Counter-example (drift this test catches): fails if `handoff` is dropped
// back to a pure signal (properties:{}) — re-opening the text-channel leak; if
// `handoff` becomes required — which would let a missing distillation strand a
// learner mid-intake; if extra properties are added without updating the
// stream-parse/A2-assembly path (server.js) that only reads `handoff`; or if
// additionalProperties flips to true (the model could invent unhandled fields).
test('getEndIntakeTool: input_schema carries an optional `handoff` string', () => {
  const tool = server.getEndIntakeTool();
  const schema = tool.input_schema;
  assert.strictEqual(schema.type, 'object');
  assert.strictEqual(schema.additionalProperties, false);
  assert.deepStrictEqual(Object.keys(schema.properties), ['handoff']);
  assert.strictEqual(schema.properties.handoff.type, 'string');
  // Optional — never required (soft-fail: no handoff → A2 uses transcript).
  assert.ok(
    !schema.required || !schema.required.includes('handoff'),
    'handoff must not be a required field'
  );
});
