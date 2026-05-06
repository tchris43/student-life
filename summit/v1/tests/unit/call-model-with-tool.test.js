// Unit test for callModelWithTool — mock-mode round-trip smoke.
//
// Run: node --test tests/unit/call-model-with-tool.test.js

'use strict';

// AUDIT: TEST_MOCK_ANTHROPIC must be set BEFORE requiring server.js so the
// mock-mode short-circuit fires. Set early as a defensive habit even though
// server.js reads the env var at call time, not load time.
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

const server = require('../../server.js');

// =====================================================================
// callModelWithTool — mock-mode round-trip
// =====================================================================

// Smoke test: in mock mode, callModelWithTool returns an Anthropic-shaped
// tool-use response with all 12 required Gameplan fields. Asserts manually
// (no ajv) — deeper schema validation lands when the validator is wired in
// step 3 of the build sequence.
//
// Counter-examples:
//   - Mock returns text content instead of tool_use → fails (no tool_use found).
//   - Mock omits a required Gameplan field (e.g. forgets `posture`) → fails.
//   - Mock-mode short-circuit removed and the function tries to hit Anthropic
//     without an API key → fails (network/auth error from real SDK).
//   - Mock pins schema_version to a value other than '1.0.0' → fails (downstream
//     schema-version validation expects exactly '1.0.0').
test('callModelWithTool: mock mode returns tool_use block with all required Gameplan fields', async () => {
  const tool = server.getGameplanTool();
  const result = await server.callModelWithTool(
    'test system prompt',
    [{ role: 'user', content: 'test message' }],
    tool
  );

  // Top-level shape — Anthropic tool-use response.
  assert.ok(result, 'result returned');
  assert.ok(Array.isArray(result.content), 'result.content is an array');

  // Find the tool_use block.
  const toolUseBlock = result.content.find((c) => c.type === 'tool_use');
  assert.ok(toolUseBlock, 'response contains a tool_use block');
  assert.strictEqual(toolUseBlock.name, 'produce_gameplan');
  assert.ok(
    typeof toolUseBlock.input === 'object' && toolUseBlock.input !== null,
    'tool_use.input is an object'
  );

  // All 12 required Gameplan fields present.
  const required = [
    'schema_version',
    'mode',
    'course_id',
    'topic',
    'ceiling',
    'mastery_level',
    'posture',
    'principle_hierarchy',
    'analogical_domain',
    'misconceptions_noted',
    'open_threads',
    'source_material_refs',
  ];
  for (const field of required) {
    assert.ok(
      field in toolUseBlock.input,
      `Gameplan input missing required field: ${field}`
    );
  }

  // Pin specific values that downstream code depends on.
  assert.strictEqual(
    toolUseBlock.input.schema_version,
    '1.0.0',
    'schema_version must be "1.0.0"'
  );
  assert.ok(
    ['standalone', 'course'].includes(toolUseBlock.input.mode),
    `mode must be one of standalone|course, got: ${toolUseBlock.input.mode}`
  );
  assert.ok(
    Array.isArray(toolUseBlock.input.principle_hierarchy) &&
      toolUseBlock.input.principle_hierarchy.length >= 1,
    'principle_hierarchy is a non-empty array'
  );
});
