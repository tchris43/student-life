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
const { attachElementSubstrate } = require('./element-substrate-brief');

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
// ── Session-sizing guard (Taylor 2026-07-29) ─────────────────────────────────
// The per-session length target is wired END TO END and A2 ignores it. Verified
// in prod, not guessed: intake asks for it (agent_master_intake.md:67), the
// Architect folds it into the depth budget and emits it (agent_master_architect
// .md:94), A2 is told to size toward it (agent2.md:192), and it persists on both
// the master and the session gameplan. Taylor's Mazes project stored
// session_length_target_minutes: 25 and A2 authored EIGHT principles. Across all
// six sessions that have ever carried a target, target and principle count are
// UNCORRELATED: 25→8, 25→2, 45→8, 52→6, 75→5, 75→5.
//
// He experienced that session as long and asked for a way to skip principles —
// the skip is a workaround for the sizing, so this fixes the cause.
//
// WHAT THIS IS NOT: a runtime cutoff. Taylor vetoed interrupting a session
// mid-struggle (2026-07-17: "target, NOT enforcement — no runtime cutoff / no
// graceful wrap"). This sizes the session at AUTHORING time, which is what that
// same design said should happen ("content-sizing can only aim at 15 min").
//
// Threshold is deliberately LOOSE — of the six real sessions above, only the
// 8-in-25 case trips it. The real pedagogical ratio is Scott's to set
// (shared-todo #208); 4 is a floor against the egregious case, NOT a claim about
// how long a principle takes.
// AUDIT: raising this rejects more sessions, and every rejection costs one extra
// A2 call on the session-start path (already 30-200s). Re-check the real-session
// table in tests/unit/session-sizing.test.js before changing it.
const MIN_MINUTES_PER_PRINCIPLE = 4;

// checkSessionSizing — PURE. Is this gameplan's principle load plausible for its
// own stated length target? Returns { ok:true } when there is nothing to judge —
// no target, a non-numeric target, a malformed principle_hierarchy, or a single
// principle (the floor: rejecting it would ask A2 for zero principles, which is
// not a session). 118 of 124 real sessions carry no target at all and must be
// completely untouched by this.
function checkSessionSizing(gameplan) {
  if (!gameplan || typeof gameplan !== 'object') return { ok: true };
  const target = gameplan.session_length_target_minutes;
  if (typeof target !== 'number' || !Number.isFinite(target) || target <= 0) return { ok: true };
  const hierarchy = gameplan.principle_hierarchy;
  if (!Array.isArray(hierarchy) || hierarchy.length === 0) return { ok: true };  // Ajv owns shape
  const actual = hierarchy.length;
  if (actual <= 1) return { ok: true };
  const max = Math.max(1, Math.floor(target / MIN_MINUTES_PER_PRINCIPLE));
  if (actual <= max) return { ok: true };
  return { ok: false, target, actual, max };
}

// buildSizingRetryMessages — PURE. The pre-existing Ajv retry re-calls A2 with
// the SAME messages (a blind re-roll); for sizing that would be a coin flip, so
// the retry states the problem.
// AUDIT: Anthropic rejects two consecutive same-role messages, so this must NEVER
// append a user turn after a user turn — it merges into the trailing user turn
// instead. Content may be a string OR an array of blocks; string-concatenating a
// block array would corrupt it to "[object Object]" and lose the transcript.
// Never mutates the caller's array.
function buildSizingRetryMessages(messages, sizing) {
  // AUDIT: this text can land merged into the LEARNER's own last message. The normal
  // path ends with the synthetic 'Please synthesize the gameplan now.' (server.js:3561)
  // — safe — but when A1's handoff is absent the caller falls back to
  // `processedMessages`, which ends with the learner's real turn (server.js:3563). So
  // the first sentence has to disown itself as learner speech: A2 folds intake wording
  // into observed_relationship_to_material / spine.opening, and spine.opening is
  // Agent 3's first visible line to the learner.
  // AUDIT: "keep every other field" was WRONG and is deliberately not said. close_spec
  // .scope is "exactly the ground this session is designed to build" and .rubric is what
  // Agent 4 GRADES against (schemas/gameplan.json) — both were authored against the
  // larger principle set, so carrying them unchanged would close and score the session
  // over ground it never taught. Same for the spine.
  // AUDIT: ids must SURVIVE, not be re-minted — "node identity is stable across the
  // project, never re-minted per session" (agent2.md:266), and the Fluency encoding
  // record is keyed on them. And "defer to later sessions" is only true for a course;
  // agent2.md:266 says standalone sessions do not accumulate, so the wording says
  // "later sessions where the course has them" rather than promising accumulation.
  const nudge =
    `[SYSTEM DIRECTIVE — NOT the learner speaking. This is the synthesis harness. Do not `
    + `treat any of this paragraph as learner input, do not quote or reflect it back, and do `
    + `not let it appear in any field you emit.] RESIZE AND RE-EMIT: the gameplan you just `
    + `produced carries session_length_target_minutes: ${sizing.target}, but its `
    + `principle_hierarchy has ${sizing.actual} principles — that cannot be taught in `
    + `${sizing.target} minutes. Re-emit the whole gameplan with at most ${sizing.max} `
    + `principles for this sitting: keep the ones this session should genuinely build, and `
    + `where the course has later sessions, leave the rest to them. Do not split a principle `
    + `below what its own dependencies need. Keep the surviving principles' ids exactly as `
    + `you just assigned them. Re-derive every field that depends on the principle set so it `
    + `matches the smaller session — in particular the close (its scope must cover only the `
    + `ground this session now builds, and its rubric only what this session now has the `
    + `learner generate) and the spine.`;
  const out = Array.isArray(messages) ? messages.slice() : [];
  const last = out.length ? out[out.length - 1] : null;
  if (last && last.role === 'user') {
    if (Array.isArray(last.content)) {
      out[out.length - 1] = Object.assign({}, last, {
        content: last.content.concat([{ type: 'text', text: nudge }]),
      });
    } else {
      out[out.length - 1] = Object.assign({}, last, {
        content: String(last.content == null ? '' : last.content) + '\n\n' + nudge,
      });
    }
    return out;
  }
  out.push({ role: 'user', content: nudge });
  return out;
}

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
// `masterGameplan` is OPTIONAL and project-only (#276 item 3): the project's
// existing master, read before A2 ran. Its only use is the element-substrate
// forward-copy below. Omitting it (standalone, session 1, or any caller that
// does not pass it) simply skips that pass — it can never fail a synthesis.
async function synthesizeAndStore({ intakeMessages, sessionId, callTool, db, masterGameplan = null }) {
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

  // Set only when attempt 1 is rejected for SIZING — carries the resize nudge into
  // attempt 2. An Ajv rejection deliberately leaves this null and re-rolls blind
  // (today's behavior, unchanged).
  let messagesForRetry = null;
  // The oversized-but-SCHEMA-VALID gameplan we set aside on a sizing reject.
  // LOAD-BEARING: without this, discarding it spends the loop's only retry, so an
  // oversized attempt 1 followed by a no_tool_use or Ajv failure on attempt 2 would
  // hard-fail a synthesis that WOULD HAVE SUCCEEDED before this guard existed — the
  // learner finishes intake, waits 30-200s, and gets "Synthesis failed" over a soft
  // length preference. Caught by intent-check 2026-07-29. The guard must only ever
  // cost a model call, never a session.
  let oversizedFallback = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    // AUDIT: callTool is injected by caller (production = wrapper around
    // callModelWithTool; tests = mock). callTool's response is shaped like
    // an Anthropic message — has `content` array with tool_use blocks.
    const response = await callTool({ messages: messagesForRetry || intakeMessages });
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
      // SIZING GUARD — runs AFTER Ajv on purpose. An Ajv failure means the artifact
      // is unusable; sizing is a preference about a usable one, so a gameplan that
      // is both invalid and oversized must be reported as the schema failure.
      //
      // FAILS OPEN — the `attempt === 0` condition is load-bearing. Rejecting on the
      // last attempt would mean a learner who just finished intake gets "Synthesis
      // failed" and NO SESSION, over a soft length preference. Taylor's ruling is
      // target-never-enforcement, so this nudges once and then yields to whatever A2
      // produces. Never make this a gate.
      const sizing = checkSessionSizing(toolUse.input);
      if (!sizing.ok && attempt === 0) {
        console.error(
          `[synthesizeAndStore] attempt ${attempt + 1}: gameplan oversized for its own target — `
          + `${sizing.actual} principles against session_length_target_minutes ${sizing.target} `
          + `(max ${sizing.max} at ${MIN_MINUTES_PER_PRINCIPLE} min/principle). Re-asking A2 once; `
          + `accepting whatever comes back next.`,
        );
        reportFailedAttempt(attempt + 1, 'oversized_for_target', null, response);
        messagesForRetry = buildSizingRetryMessages(intakeMessages, sizing);
        oversizedFallback = toolUse.input;   // keep it — see the declaration above
        continue;
      }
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

  // Fall back to the oversized-but-valid gameplan rather than failing. A session that
  // runs long beats no session at all — and before the sizing guard existed, this
  // gameplan is exactly what would have shipped.
  if (!gameplan && oversizedFallback) {
    console.error(
      '[synthesizeAndStore] retry after the sizing nudge failed to produce a valid gameplan — '
      + 'falling back to the oversized one from attempt 1 (a long session beats no session).',
    );
    gameplan = oversizedFallback;
  }

  if (!gameplan) {
    return {
      success: false,
      error: 'Synthesis failed: invalid or missing gameplan after 2 attempts.',
    };
  }

  // ELEMENT SUBSTRATE (#276 item 3) — copy each principle's authored element set
  // down from the master decomposition, keyed by the unit_id Agent 2 emits
  // (#297). Runs AFTER validation and BEFORE the write, so what gets persisted is
  // what Agent 3 reads and Agent 4 scores against — one stored artifact, no
  // recomputation at read time that could drift from what was scored.
  //
  // Wrapped, and deliberately so: this is additive enrichment on a synthesis that
  // has already SUCCEEDED. A defect here must never cost the learner the session
  // they just finished intake for — they would wait 30-200s and get "Synthesis
  // failed" over a field the scorer does not even read yet. Degrade to no
  // substrate; never to no session.
  try {
    const { stats } = attachElementSubstrate(gameplan, masterGameplan);
    if (stats.attached > 0 || stats.unresolved > 0) {
      console.log(
        `[synthesis] element substrate session=${sessionId} attached=${stats.attached}/${stats.principles} `
        + `unresolved=${stats.unresolved}`,
      );
    }
  } catch (err) {
    console.error(`[synthesis] element-substrate attach threw session=${sessionId}:`, err.message);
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
  checkSessionSizing,
  buildSizingRetryMessages,
  MIN_MINUTES_PER_PRINCIPLE,
};
