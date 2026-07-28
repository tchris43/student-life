// Unit tests for three-agent helpers — the load-bearing logic of the
// phase-aware /api/chat handler, extracted into testable pure functions.
//
// Tests #1-4 below correspond to the four specs Taylor approved 2026-05-12
// (see C:\Users\taych\projects\student-life\summit\v1\notes\Three_agent_design.md).
//
// Run: node --test tests/unit/three-agent.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolvePhase,
  hasEndIntakeToolUse,
  validateGameplan,
  buildA3SystemPrompt,
  synthesizeAndStore,
} = require('../../lib/three-agent.js');

// =====================================================================
// Fixtures
// =====================================================================

// A valid gameplan that matches schemas/gameplan.json (v2.2.0 — Scott's
// A1/A3 rehaul + projects/memory additive extension 2026-05-27).
// Same shape as the canned mock in callModelWithTool.
const VALID_GAMEPLAN = {
  schema_version: '2.2.0',
  mode: 'standalone',
  course_id: null,
  topic: 'JavaScript closures',
  motivation: 'Wants to write cleaner React components.',
  background_landscape: {
    items: [
      { name: 'carpentry', kind: 'interest', depth_notes: 'Has framed houses.' },
    ],
    verified_item: 'carpentry',
    verification_status: 'verified',
  },
  observed_relationship_to_material: 'Can describe what a function returns but pauses on lexical scope.',
  what_didnt_surface: 'No prior exposure to higher-order functions.',
  analogical_domain: { domain: 'carpentry', depth_notes: 'Has framed houses.' },
  posture: 'no history — start at Tier 4',
  principle_hierarchy: [
    { id: 'p1', label: 'Functions are values', depends_on: [], analogical_rating: 'workable', type: 'trunk' },
    { id: 'p2', label: 'Closures capture enclosing scope', depends_on: ['p1'], analogical_rating: 'strong', type: 'leaf' },
  ],
  source_material_refs: null,
};

// An invalid gameplan — missing the required `schema_version` field. Ajv
// should reject this.
const INVALID_GAMEPLAN = { ...VALID_GAMEPLAN };
delete INVALID_GAMEPLAN.schema_version;

// Anthropic-shaped message with a text content block AND an end_intake
// tool_use block. stop_reason='tool_use' when the model calls a tool.
const MESSAGE_WITH_END_INTAKE = {
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  stop_reason: 'tool_use',
  content: [
    { type: 'text', text: 'Great, I think I have a good picture.' },
    { type: 'tool_use', id: 'tu_1', name: 'end_intake', input: {} },
  ],
};

// Anthropic-shaped message with only text — A1 continues intake, no tool call.
const MESSAGE_WITHOUT_END_INTAKE = {
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  stop_reason: 'end_turn',
  content: [
    { type: 'text', text: 'What does the function return?' },
  ],
};

// Anthropic response with a tool_use block whose `input` is the gameplan.
function tooluseResponseWithGameplan(gameplan) {
  return {
    id: 'msg_synthesis',
    type: 'message',
    role: 'assistant',
    stop_reason: 'tool_use',
    content: [
      { type: 'tool_use', id: 'tu_g', name: 'produce_gameplan', input: gameplan },
    ],
  };
}

// =====================================================================
// Test 1: Phase routing baseline
// =====================================================================
//
// Counter-example: if `resolvePhase` forgets the null-fallback (e.g.
// `return session.phase` without optional chaining or default), a brand-new
// session with no DB row would crash on `null.phase`. Test #1.3 catches that.

test('resolvePhase: null session → "intake" (brand-new session)', () => {
  assert.strictEqual(resolvePhase(null), 'intake');
});

test('resolvePhase: undefined session → "intake"', () => {
  assert.strictEqual(resolvePhase(undefined), 'intake');
});

test('resolvePhase: session.phase preserved when set', () => {
  assert.strictEqual(resolvePhase({ phase: 'loop' }), 'loop');
  assert.strictEqual(resolvePhase({ phase: 'intake' }), 'intake');
});

// =====================================================================
// hasEndIntakeToolUse — supporting helper used by synthesis flow
// =====================================================================

test('hasEndIntakeToolUse: tool_use stop_reason + end_intake block → true', () => {
  assert.strictEqual(hasEndIntakeToolUse(MESSAGE_WITH_END_INTAKE), true);
});

test('hasEndIntakeToolUse: text-only response → false', () => {
  assert.strictEqual(hasEndIntakeToolUse(MESSAGE_WITHOUT_END_INTAKE), false);
});

test('hasEndIntakeToolUse: null/undefined message → false (defensive)', () => {
  assert.strictEqual(hasEndIntakeToolUse(null), false);
  assert.strictEqual(hasEndIntakeToolUse(undefined), false);
  assert.strictEqual(hasEndIntakeToolUse({}), false);
});

test('hasEndIntakeToolUse: stop_reason=tool_use but tool name is NOT end_intake → false', () => {
  const msg = {
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', name: 'some_other_tool', input: {} }],
  };
  assert.strictEqual(hasEndIntakeToolUse(msg), false);
});

// =====================================================================
// validateGameplan — Ajv wrapper used by synthesis flow
// =====================================================================

test('validateGameplan: valid gameplan → { valid: true }', () => {
  const result = validateGameplan(VALID_GAMEPLAN);
  assert.strictEqual(result.valid, true);
});

test('validateGameplan: missing required field → { valid: false, errors }', () => {
  const result = validateGameplan(INVALID_GAMEPLAN);
  assert.strictEqual(result.valid, false);
  assert.ok(Array.isArray(result.errors));
  assert.ok(result.errors.length > 0);
});

// =====================================================================
// Test 4: Loop branch gameplan injection
// =====================================================================
//
// Counter-example: if implementation injects the raw object (forgets
// JSON.stringify), A3 sees "[object Object]" instead of structured JSON.
// The test for stringified content catches that.

test('Test 4 — buildA3SystemPrompt: gameplan appended between sentinels as stringified JSON', () => {
  const base = 'You are Agent 3. Teach against the Gameplan.';
  const result = buildA3SystemPrompt(base, VALID_GAMEPLAN);

  assert.ok(result.startsWith(base), 'preserves the base prompt at the start');
  assert.ok(result.includes('--- GAMEPLAN ---'), 'opening sentinel present');
  assert.ok(result.includes('--- END OF GAMEPLAN ---'), 'closing sentinel present');

  // The gameplan must be JSON-stringified, not raw object reference.
  assert.ok(
    result.includes(JSON.stringify(VALID_GAMEPLAN)),
    'gameplan injected as JSON.stringify output (counter-example: raw object becomes [object Object])'
  );

  // Negative assertion — guard against the [object Object] bug.
  assert.ok(
    !result.includes('[object Object]'),
    '[object Object] should never appear — that would mean raw object concatenation'
  );
});

test('buildA3SystemPrompt: null gameplan → injects {} (defensive guard, does not crash)', () => {
  const result = buildA3SystemPrompt('base', null);
  assert.ok(result.includes('--- GAMEPLAN ---'));
  assert.ok(result.includes(JSON.stringify({})));
});

// =====================================================================
// Test 2 & 3: synthesizeAndStore — the heart of the synthesis path
// =====================================================================
//
// synthesizeAndStore is parameterized for testability — it accepts `callTool`
// and `db` as dependencies. Real /api/chat handler passes the real ones; tests
// pass stubs.

// Helper: build a mock `callTool` that returns the given gameplan on each
// call, and counts how many times it was called.
function makeCallToolMock(gameplansToReturn) {
  let callCount = 0;
  const calls = [];
  async function callTool({ systemPrompt, messages }) {
    calls.push({ systemPrompt, messages });
    const gameplan = gameplansToReturn[callCount];
    callCount++;
    return tooluseResponseWithGameplan(gameplan);
  }
  return { callTool, getCallCount: () => callCount, getCalls: () => calls };
}

// Helper: build a mock `db` that records updateSession calls.
function makeDbMock() {
  const updateSessionCalls = [];
  return {
    updateSession: async (args) => {
      updateSessionCalls.push(args);
    },
    getCalls: () => updateSessionCalls,
  };
}

// Test 2 — Synthesis happy path
//
// Counter-example: if implementation does two separate UPDATEs (one for
// gameplan, one for phase), and the second fails for any reason, the test
// would see updateSession called twice. The "exactly one call" assertion
// catches that. Atomicity is the test target.
test('Test 2 — synthesizeAndStore: valid gameplan first try → one atomic updateSession with gameplan + phase=loop + duration', async () => {
  const { callTool, getCallCount } = makeCallToolMock([VALID_GAMEPLAN]);
  const db = makeDbMock();

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, true, 'returns success');
  assert.deepStrictEqual(result.gameplan, VALID_GAMEPLAN, 'returns the validated gameplan');
  assert.strictEqual(getCallCount(), 1, 'A2 called exactly once (no retry needed)');

  // Atomic UPDATE assertion — single call.
  const updates = db.getCalls();
  assert.strictEqual(updates.length, 1, 'exactly one updateSession call (atomic)');
  assert.strictEqual(updates[0].sessionId, 'test-session-id');
  assert.deepStrictEqual(updates[0].gameplan, VALID_GAMEPLAN);
  assert.strictEqual(updates[0].phase, 'loop');
  assert.ok(
    typeof updates[0].synthesisDurationMs === 'number' && updates[0].synthesisDurationMs >= 0,
    'synthesisDurationMs is a non-negative number'
  );
});

// Test 3 — Synthesis failure path
//
// Counter-example: if implementation transitions phase BEFORE validating, a
// future A3 turn fails on missing/invalid gameplan. The "updateSession never
// called" assertion guarantees we don't transition on invalid data.
test('Test 3 — synthesizeAndStore: invalid gameplan twice → no updateSession, returns error', async () => {
  const { callTool, getCallCount } = makeCallToolMock([INVALID_GAMEPLAN, INVALID_GAMEPLAN]);
  const db = makeDbMock();

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, false, 'returns failure');
  assert.ok(typeof result.error === 'string' && result.error.length > 0, 'returns an error message');
  assert.strictEqual(getCallCount(), 2, 'A2 called twice (one retry after first failure)');

  // Critical: no DB write on validation failure — phase must stay intake.
  assert.strictEqual(db.getCalls().length, 0, 'updateSession never called when validation fails');
});

test('synthesizeAndStore: invalid first, valid retry → updateSession called once with retry gameplan', async () => {
  const { callTool, getCallCount } = makeCallToolMock([INVALID_GAMEPLAN, VALID_GAMEPLAN]);
  const db = makeDbMock();

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, true, 'retry succeeded');
  assert.strictEqual(getCallCount(), 2, 'A2 called twice');
  assert.strictEqual(db.getCalls().length, 1, 'updateSession called once after retry succeeded');
  assert.deepStrictEqual(db.getCalls()[0].gameplan, VALID_GAMEPLAN);
});

// =====================================================================
// huge_vein non-emittable — #195 item 1 contract (2026-07-27)
// =====================================================================
//
// huge_vein is the RETIRED handoff field A2 kept filling with the answer/
// reveal-target (audit ce2c351f → live session failures). Two-layer ban:
// the schema no longer lists it (additionalProperties:false rejects it), and
// synthesizeAndStore strips any residual emit BEFORE validating so a stray
// field neither leaks into storage nor fails synthesis. These pin BOTH layers.

// Counter-example: revert the gameplan.json deletion (re-add the huge_vein
// property) and this flips to valid:true — the schema ban is gone.
test('huge_vein: schema rejects a gameplan carrying it (additionalProperties:false)', () => {
  const withVein = { ...VALID_GAMEPLAN, huge_vein: 'the answer is X' };
  const result = validateGameplan(withVein);
  assert.strictEqual(result.valid, false, 'gameplan with huge_vein must be invalid');
});

// Counter-example: remove the `delete toolUse.input.huge_vein` strip in
// three-agent.js and this fails two ways — synthesis errors on attempt 1
// (schema rejects the field) AND, were the schema lenient, the stored gameplan
// would carry the reveal-target. The strip is what makes emit non-fatal + clean.
test('huge_vein: synthesizeAndStore strips a residual emit → success, stored gameplan omits it', async () => {
  const emittedWithVein = { ...VALID_GAMEPLAN, huge_vein: 'Treats functions as black boxes — reveal-target leaked here.' };
  const { callTool, getCallCount } = makeCallToolMock([emittedWithVein]);
  const db = makeDbMock();

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, true, 'synthesis succeeds on first try — the strip, not a retry, saves it');
  assert.strictEqual(getCallCount(), 1, 'A2 called exactly once (no retry — huge_vein stripped before validation)');
  const updates = db.getCalls();
  assert.strictEqual(updates.length, 1, 'exactly one updateSession call');
  assert.ok(
    !Object.prototype.hasOwnProperty.call(updates[0].gameplan, 'huge_vein'),
    'stored gameplan must NOT carry huge_vein — the reveal-target never reaches storage'
  );
});

// ---- #193 synthesis-retry telemetry (migration 057) ----
// Helper: db mock that ALSO records recordSynthesisRetry calls.
function makeDbMockWithTelemetry() {
  const base = makeDbMock();
  const retryCalls = [];
  return {
    ...base,
    recordSynthesisRetry: (row) => { retryCalls.push(row); return true; },
    getRetryCalls: () => retryCalls,
  };
}

// Counter-example: fails if the retry loop stops reporting failed attempts
// (telemetry dropped), reports the wrong failure_type, or loses the Ajv errors.
test('#193: failed first attempt → one telemetry row (ajv_invalid, attempt 1, errors attached); success attempt not reported', async () => {
  const { callTool } = makeCallToolMock([INVALID_GAMEPLAN, VALID_GAMEPLAN]);
  const db = makeDbMockWithTelemetry();

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, true);
  const retries = db.getRetryCalls();
  assert.strictEqual(retries.length, 1, 'exactly one failed attempt reported (success not reported)');
  assert.strictEqual(retries[0].sessionId, 'test-session-id');
  assert.strictEqual(retries[0].attemptNumber, 1);
  assert.strictEqual(retries[0].failureType, 'ajv_invalid');
  assert.ok(Array.isArray(retries[0].ajvErrors) && retries[0].ajvErrors.length > 0,
    'Ajv error array attached (the whole point — which schema rule failed)');
});

// Counter-example: fails if a no-tool_use response is reported as ajv_invalid,
// or if both failed attempts collapse to one row.
test('#193: no tool_use on both attempts → two telemetry rows typed no_tool_use', async () => {
  const noToolUse = { content: [{ type: 'text', text: 'no tool call' }] };
  let calls = 0;
  const callTool = async () => { calls++; return noToolUse; };
  const db = makeDbMockWithTelemetry();

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, false);
  const retries = db.getRetryCalls();
  assert.strictEqual(retries.length, 2, 'both failed attempts reported');
  assert.deepStrictEqual(retries.map((r) => r.attemptNumber), [1, 2]);
  assert.ok(retries.every((r) => r.failureType === 'no_tool_use'));
  assert.ok(retries.every((r) => r.ajvErrors === null), 'no Ajv errors for a no_tool_use failure');
});

// Counter-example: fails if the telemetry call is made un-guarded — a db mock
// WITHOUT recordSynthesisRetry (all pre-#193 mocks + any caller passing a
// partial db) must keep working byte-identically.
test('#193: db without recordSynthesisRetry → synthesis works unchanged (guard holds)', async () => {
  const { callTool } = makeCallToolMock([INVALID_GAMEPLAN, VALID_GAMEPLAN]);
  const db = makeDbMock(); // no recordSynthesisRetry

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, true, 'retry path unaffected by missing telemetry fn');
  assert.strictEqual(db.getCalls().length, 1);
});

// Counter-example: fails if a THROWING telemetry writer can sink synthesis —
// telemetry must never gate the learner flow.
test('#193: throwing recordSynthesisRetry cannot break synthesis', async () => {
  const { callTool } = makeCallToolMock([INVALID_GAMEPLAN, VALID_GAMEPLAN]);
  const db = {
    ...makeDbMock(),
    recordSynthesisRetry: () => { throw new Error('telemetry boom'); },
  };

  const result = await synthesizeAndStore({
    intakeMessages: [{ role: 'user', content: 'hi' }],
    sessionId: 'test-session-id',
    callTool,
    db,
  });

  assert.strictEqual(result.success, true, 'synthesis survived a throwing telemetry writer');
});
