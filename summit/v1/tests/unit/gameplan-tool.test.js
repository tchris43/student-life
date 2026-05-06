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

// Test 2: schema equivalence — getGameplanTool().input_schema deep-equals
// the contents of summit/v1/schemas/gameplan.json on disk. This is the
// drift catcher.
//
// Counter-example: this test fails if someone hardcodes the schema inline
// inside getGameplanTool instead of reading from disk, or if the file path
// drifts. Without this test, gameplan.json could evolve while the tool
// definition silently lags behind.
test('getGameplanTool: input_schema matches gameplan.json on disk', () => {
  const tool = server.getGameplanTool();
  const schemaPath = path.join(__dirname, '..', '..', 'schemas', 'gameplan.json');
  const onDisk = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.deepStrictEqual(tool.input_schema, onDisk);
});
