// Three-agent helper functions — pure logic extracted from /api/chat handler.
//
// Why extracted: enables unit-testing the load-bearing phase-aware logic in
// isolation, without spinning up the full HTTP handler. Dependencies (Anthropic
// SDK call, DB writes) are passed in as parameters so tests can stub them.
//
// Consumers: /api/chat handler in server.js wires these together with real
// Anthropic + db references. Tests pass mocks.

'use strict';

const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');

// =====================================================================
// Ajv setup — compile gameplan schema once at module load (hot path).
// =====================================================================
// AUDIT: Schema loaded synchronously at require-time. If schema file is
// missing or malformed, require('./three-agent') throws and the whole app
// fails to boot — that's the right behavior (fail-loud-at-startup).
const _ajv = new Ajv({ allErrors: true, strict: false });
const _schemaPath = path.join(__dirname, '..', 'schemas', 'gameplan.json');
const _gameplanSchema = JSON.parse(fs.readFileSync(_schemaPath, 'utf8'));
const _validateGameplanFn = _ajv.compile(_gameplanSchema);

// =====================================================================
// resolvePhase(session) → 'intake' | 'loop'
// =====================================================================
// Returns the session's phase, defaulting to 'intake' when session is
// null/undefined (brand-new sessions) or has no phase field. The phase
// determines which agent prompt /api/chat loads for the current turn.
function resolvePhase(session) {
  return session?.phase ?? 'intake';
}

// =====================================================================
// hasEndIntakeToolUse(message) → boolean
// =====================================================================
// Checks an Anthropic message for the end_intake signal. Returns true only
// when stop_reason is 'tool_use' AND a tool_use content block named
// 'end_intake' is present. Defensive against null/undefined/empty messages.
function hasEndIntakeToolUse(message) {
  if (!message || message.stop_reason !== 'tool_use') return false;
  if (!Array.isArray(message.content)) return false;
  return message.content.some(
    (block) => block && block.type === 'tool_use' && block.name === 'end_intake'
  );
}

// =====================================================================
// validateGameplan(candidate) → { valid: boolean, errors?: array }
// =====================================================================
// Validates a candidate gameplan object against summit/v1/schemas/gameplan.json.
// Why double-validate (tool_choice already constrains shape): tool_choice is a
// "must use this tool" hint, not a strict input validator — the model can
// still produce structurally-wrong inputs. Ajv is the second layer.
function validateGameplan(candidate) {
  const valid = _validateGameplanFn(candidate);
  if (valid) return { valid: true };
  return { valid: false, errors: _validateGameplanFn.errors };
}

// =====================================================================
// buildA3SystemPrompt(basePrompt, gameplan) → string
// =====================================================================
// Appends the gameplan to A3's base system prompt as stringified JSON between
// sentinel markers. A3's prompt references gameplan fields by name (ceiling,
// posture, principle_hierarchy, etc.) — Scott's prompt instructs A3 on what
// to look for inside the sentinels.
//
// AUDIT: Defensive null guard. If gameplan is null somehow (shouldn't happen
// given the atomic UPDATE in synthesizeAndStore writes phase=loop together
// with gameplan), inject {} so A3 doesn't crash on JSON.stringify(null) =
// 'null'. Log the bug so the upstream cause gets investigated.
function buildA3SystemPrompt(basePrompt, gameplan) {
  if (!gameplan) {
    console.error('[BUG] buildA3SystemPrompt called with null gameplan — A3 will run blind');
  }
  const payload = JSON.stringify(gameplan ?? {});
  return `${basePrompt}\n\n--- GAMEPLAN ---\n${payload}\n--- END OF GAMEPLAN ---`;
}

// =====================================================================
// synthesizeAndStore({ intakeMessages, sessionId, callTool, db }) →
//   Promise<{ success: true, gameplan } | { success: false, error: string }>
// =====================================================================
// Runs the Agent 2 synthesis flow with retry-once-on-validation-failure and
// atomic DB transition. The whole point of extracting this: the test can
// pass mock `callTool` and `db` to verify the retry + atomic-update behavior
// without touching real Anthropic or real Supabase.
//
// Sequence (matches §4 of Three_agent_design.md):
//   1. Record start time (for synthesis_duration_ms).
//   2. Up to 2 attempts: call A2, extract tool_use input, validate. Break on first valid.
//   3. If still invalid after 2 attempts → return error, DO NOT touch DB.
//   4. On valid gameplan: single atomic db.updateSession with all 3 columns
//      (gameplan + phase='loop' + synthesisDurationMs). One UPDATE, so a
//      partial failure can't leave phase='loop' with gameplan=NULL.
async function synthesizeAndStore({ intakeMessages, sessionId, callTool, db }) {
  const start = Date.now();
  let gameplan = null;

  // #193: durable telemetry for each FAILED attempt (migration 057). The retry
  // itself is by-design (single DB write of the final valid gameplan; cost only)
  // — what was invisible is WHY ~10% of first attempts fail Ajv. Fire-and-forget
  // + guarded, so it can NEVER gate/blow up synthesis, and test mocks that stub
  // only updateSession keep working unchanged.
  const reportFailedAttempt = (attemptNumber, failureType, ajvErrors, response) => {
    try {
      if (db && typeof db.recordSynthesisRetry === 'function') {
        db.recordSynthesisRetry({
          sessionId,
          attemptNumber,
          failureType,                       // 'no_tool_use' | 'ajv_invalid'
          ajvErrors: ajvErrors ?? null,      // Ajv error array (keyword + instancePath)
          outputTokens: response?.usage?.output_tokens ?? null, // near-cap ⇒ truncation-shaped
          model: response?.model ?? null,
        });
      }
    } catch { /* telemetry must never break synthesis */ }
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    // AUDIT: callTool is injected by caller (production = wrapper around
    // callModelWithTool; tests = mock). callTool's response is shaped like
    // an Anthropic message — has `content` array with tool_use blocks.
    const response = await callTool({ messages: intakeMessages });
    const toolUse = response?.content?.find(
      (b) => b && b.type === 'tool_use' && b.name === 'produce_gameplan'
    );
    if (!toolUse) {
      // AUDIT: diagnostic logging on synthesis failure. Without this, the
      // root cause is invisible — the client just sees "Synthesis failed."
      // See DEBUGGING.md > "Three-Agent Synthesis" for triage steps.
      console.error(
        `[synthesizeAndStore] attempt ${attempt + 1}: A2 returned no produce_gameplan tool_use block. ` +
        `Content types: ${(response?.content || []).map((b) => b?.type).join(', ') || '(empty)'}`,
      );
      reportFailedAttempt(attempt + 1, 'no_tool_use', null, response);
      continue;
    }
    // #195 item 1 (2026-07-27): huge_vein is RETIRED and non-emittable. Strip any
    // residual emit BEFORE validation so a stray field never (a) leaks the
    // reveal-target/answer into the stored gameplan, nor (b) fails synthesis against
    // the additionalProperties:false schema (which would strand a finished learner).
    // The schema no longer lists the property; this delete is the belt to that
    // suspenders — the model can still be told-not-to yet emit it, and it did in
    // prod (audit ce2c351f). Nothing downstream reads huge_vein.
    if (toolUse.input) delete toolUse.input.huge_vein;
    const validation = validateGameplan(toolUse.input);
    if (validation.valid) {
      gameplan = toolUse.input;
      break;
    }
    console.error(
      `[synthesizeAndStore] attempt ${attempt + 1}: Ajv validation failed. Errors:\n` +
        JSON.stringify(validation.errors, null, 2) +
        '\nGameplan A2 produced:\n' +
        JSON.stringify(toolUse.input, null, 2),
    );
    reportFailedAttempt(attempt + 1, 'ajv_invalid', validation.errors, response);
  }

  if (!gameplan) {
    return {
      success: false,
      error: 'Synthesis failed: invalid or missing gameplan after 2 attempts.',
    };
  }

  // Atomic UPDATE — single DB call writes gameplan + phase + duration.
  // See db.updateSession for the SQL.
  await db.updateSession({
    sessionId,
    gameplan,
    phase: 'loop',
    synthesisDurationMs: Date.now() - start,
  });

  return { success: true, gameplan };
}

module.exports = {
  resolvePhase,
  hasEndIntakeToolUse,
  validateGameplan,
  buildA3SystemPrompt,
  synthesizeAndStore,
};
