// ============================================================
// MODULE: AI gateway — SECRET: which model, which vendor, which account, the test
//   mocks, retries and cost metering for every model call Summit makes.
// PUBLIC INTERFACE (what other code may call):
//   streamModel(systemPrompt, messages, options)   stream a reply as a Summit TURN of events
//   callModelWithTool(systemPrompt, messages, tool(s), options)   get a forced tool call back, metered
//   createMessage(body, who)                       send a request body the caller built (A4, summaries, score-test)
//   ocrMessageClient                               createMessage in the `client.messages.create` shape lib/ocr.js takes
//   hasApiKey()                                    is any model available at all?
//   AGENT_CONFIG, CHAT_STREAM_MAX_RETRIES, ANTHROPIC_CLIENT_OPTION_KEYS   policy constants
//   callModel(...)                                 raw SDK stream — tests only, no production caller
//   __setMockAnthropicClient(client|null)          tests only: swap Summit's SDK client
// CALLED BY: server.js (directly, and by injecting these into lib/ modules as deps),
//   lib/probe/engine.js, lib/probe/wiring.js
// ASKS: lib/vendors/ (the adapters), lib/school-ai.js (which vendor for this learner),
//   lib/model-stream.js (turn shape for mocks), token-usage.js (metering), lib/session-id.js
// RULES IT ENFORCES:
//   #117/#122 a school's own vendor answers its learners; its failure is "try again
//     shortly" (SchoolAiUnavailableError, 503) and is NEVER retried on Summit's account;
//     school-key usage is flagged schoolOwnKey
//   L19 no raw SDK object leaves lib/vendors/ (guard: tests/contracts/legacy-raw-client-callers.test.js)
//   #57/#64 (via the stream border) tool calls surface once, complete
//   the chat retry budget is per-request on /api/chat only (CHAT_STREAM_MAX_RETRIES)
// TO CHANGE …:
//   change a model / length for one agent → the call site's options.model / max_tokens, or AGENT_CONFIG
//   add a vendor → a new lib/vendors/<name>.js with the 5 adapter answers + ENABLED, listed
//     in lib/vendors/index.js; this file only needs the name in a school's setting
//   add a mock for a new forced tool → a `tool.name === ...` branch in callModelWithTool's mock block
//   make a new learner path school-aware → pass options.userId or options.sessionId; copy
//     turn.schoolOwnKey / response.schoolOwnKey onto its usage row
// NOT YET:
//   callModelWithTool / createMessage return Anthropic-shaped Messages (Summit's chosen shape);
//     another vendor's adapter must translate into it
//   OpenAI adapter is interface-only (ENABLED=false) — a school on OpenAI always gets "try again shortly"
//   professor-side calls (carve, recarve, design chat, OCR) and admin score-test always use Summit's account
// ============================================================
// =====================================================================
// ai-gateway.js — THE door between Summit and the model vendor.
// =====================================================================
//
// IN ONE LINE: every Summit area that runs a prompt against a model comes through
// here. The gateway decides WHAT to ask (which model, limits, mocks, metering); a
// vendor ADAPTER (lib/vendors/) decides how to say it to that vendor. Its answers:
//
//   streamModel(systemPrompt, messages, options)        "run this prompt and stream
//       -> a TURN { read(), usage, firstContentAt,       the reply" — read() yields
//          stats }                                      Summit's own events
//                                                       (lib/model-stream.js)
//   callModelWithTool(systemPrompt, messages, tool(s),  "run this prompt and return
//       options) -> the finished Message                 the tool call" — forced
//                                                       structured output, metered
//   createMessage(body) -> the finished Message         "send this request I built"
//                                                       (A4 scoring, score-test, the
//                                                       two summaries; OCR through
//                                                       ocrMessageClient)
//   hasApiKey() -> boolean                              "is a model available?"
//
// Underneath streamModel sits callModel (the raw streaming request).
//
// WHICH VENDOR (ruling #117, 2026-10-06): before streamModel / callModelWithTool
// send anything, _route() asks lib/school-ai.js "which vendor and key for this
// learner's school?" (options.userId, else options.sessionId). Default: Summit's AI.
// A school's own vendor that fails becomes SchoolAiUnavailableError (503, "try again
// shortly") and is NEVER retried on Summit's account. createMessage and callModel
// always use Summit's account.
//
// WHAT LIVES HERE: the per-request retry budget for the chat stream
// (CHAT_STREAM_MAX_RETRIES), the model-resolution order and per-agent defaults, the
// TEST_MOCK_ANTHROPIC mocks (the Prober turn and every forced-tool mock), and token
// metering for tool calls (tokenUsage.recordFromResponse).
// WHAT MOVED OUT (2026-10-06, refactor step 3, ruling #117): the SDK client and its
// options, request shapes, prompt caching, the temperature allow-list, the tool
// protocol and the stream format — all in lib/vendors/anthropic.js.
//
// HISTORY. Moved VERBATIM out of server.js on 2026-10-05 (refactor step 1, Design B,
// rulings ledger #111) so later route modules can import it instead of server.js.
// No behavior changed; tests/contracts/ai-gateway-border.test.js pinned it before
// the move and passes unchanged after it. server.js re-exports every name for the
// existing tests and scripts. Comments below that say "server.js", "line ~34" or
// "L320" describe where this code used to sit; they were moved as-is.
//
// AUDIT: NO VENDOR OBJECT LEAVES THE GATEWAY ANY MORE (2026-10-06). /api/chat, the
// last consumer that decoded Anthropic's raw stream itself, now reads a TURN from
// streamModel (ruling #122) — with two route-specific options kept so its behavior
// held: skipBadFrames, and the border's stats.thinkingBlocks / startOutputTokens.
// One deliberate change rode with it: end_intake / end_loop count when their block
// COMPLETES (ruling #57), not when it starts. callModel (raw SDK stream) is still
// exported for tests, with no production caller. legacyRawClient() is GONE — its six
// callers use createMessage.
//
// AUDIT: SINGLE PROCESS STATE. Summit's client is a module-level variable in the
// adapter, swapped by __setMockAnthropicClient (tests only; guarded in production by
// assertNoBackdoorsInProduction in server.js). Every reader asks the adapter for it
// at CALL time, so a test's swap reaches every caller.
// =====================================================================
'use strict';

const tokenUsage = require('../token-usage.js');
// Summit's event shape for mock turns (the Anthropic decoder is the adapter's).
const modelStream = require('./model-stream.js');
const { isValidSessionId } = require('./session-id.js');

// ============================================================
// AGENT CONFIGURATION
// ============================================================
//
// AUDIT: Per-agent settings for the 3-agent architecture. Each agent has a
// distinct role and benefits from different generation parameters:
//   - intake (Agent 1): conversational, free-form discovery — high temp
//   - synthesis (Agent 2): structured tool-use output (Gameplan) — LOW temp
//     for reproducibility (snapshot tests) + schema-drift resistance
//   - loop (Agent 3): conversational teaching — high temp
// max_tokens is bounded above by Anthropic's per-model cap.
// AUDIT: Per-agent model selection — A2 synthesis uses Haiku 4.5 (one-shot
// structured-output JSON), ~10x cheaper input + ~3x cheaper output than Sonnet,
// with ~15s latency win. A1/A3 keep the default model (Sonnet currently).
// Verified compatible 2026-05-21 via /claude-api skill: tool_use + tool_choice
// + cache_control: ephemeral patterns are identical; effort/output_config NOT
// supported on Haiku 4.5 (we don't use those for A2 anyway). One Haiku gotcha:
// minimum cacheable prefix is 4096 tokens (vs Sonnet's 2048) — when Scott's
// real A2 prompt lands it should be ≥4096 tokens to trigger prompt caching.
// Per `project_summit_per_agent_model_strategy.md` memory.
// PUBLIC — per-agent generation defaults. intake/loop: chat temperatures and caps;
// synthesis: callModelWithTool's default model / max_tokens / temperature (A2 gameplan).
// DON'T: read synthesis.temperature for a model outside the allow-list — callTool drops it.
const AGENT_CONFIG = {
  intake:    { max_tokens: 4096, temperature: 0.7 },
  // AUDIT: synthesis max_tokens was 2048 until 2026-05-28. Project gameplans
  // (with decomposed_source_material + curriculum) can serialize to ~2048+
  // output tokens; hitting the cap truncates the produce_gameplan tool_use JSON
  // mid-structure → Ajv validation fails → synthesis returns failure and the
  // user must retry (Scott hit this 3× on 2026-05-28, session 913001e5).
  // max_tokens is NOT surfaced to the model, so it gets chopped with no graceful
  // wrap-up — the only fix is enough headroom. Haiku 4.5's real output ceiling
  // is 64K; the non-streaming SDK guard makes ~16K the practical ceiling for
  // this (non-streaming) call, so 8192 is safe. Don't shrink without checking
  // actual gameplan sizes: SELECT output_tokens FROM token_usage WHERE
  // endpoint='synthesis'. See DEBUGGING.md > Three-Agent Synthesis.
  synthesis: { max_tokens: 8192, temperature: 0.1, model: 'claude-haiku-4-5' },
  loop:      { max_tokens: 4096, temperature: 0.7 },
};

// ============================================================
// API KEY CHECK
// ============================================================

// AUDIT: If switching to Vertex AI (Google Cloud) or AWS Bedrock, this check
// and the Anthropic client initialization below will need to change.
// Vertex AI uses Google Cloud auth (service account JSON), not an API key.
// AWS Bedrock uses IAM credentials, not an API key.
// See DEBUGGING.md for details on switching API providers.
// PUBLIC — hasApiKey() -> boolean
//   PROMISES: true when TEST_MOCK_ANTHROPIC=1, or ANTHROPIC_API_KEY is set and not the
//     placeholder. Says nothing about any school's key.
//   CALLERS USE IT: to answer 503 "API not configured" before doing work.
function hasApiKey() {
  // AUDIT: TEST_MOCK_ANTHROPIC=1 short-circuits API-key checks across every
  // hasApiKey() call site (chat, summary, continue-summary, audit endpoints).
  // Without this, endpoints 503 BEFORE reaching their mock-mode branches and
  // the deploy gate requires a real ANTHROPIC_API_KEY in the env to pass —
  // which makes the gate environment-dependent and silently flakes in any
  // clean shell. The real Anthropic client init at L320 gates on
  // ANTHROPIC_API_KEY directly (not on this function), so mock mode never
  // tries to call the real SDK.
  if (process.env.TEST_MOCK_ANTHROPIC === '1') return true;
  return process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY !== 'your-api-key-here';
}

// How many times the SDK re-sends a request that came back 408/409/429/5xx
// before the error reaches our code. The SDK's own backoff does the waiting:
// exponential from 500ms, capped at 8s, 25% jitter, and it obeys a
// `retry-after` / `retry-after-ms` header over its own schedule when Anthropic
// sends one (node_modules/@anthropic-ai/sdk/client.js, retryRequest).
//
// AUDIT: the SDK DEFAULT is 2, and until 2026-09-19 this client never set the
// option — so a 429 burst had three total attempts before the learner saw
// "Too many requests" mid-conversation and lost the turn.
//
// AUDIT: HOW LONG 4 RETRIES ACTUALLY TAKE IS NOT BOUNDED BY US. Against the
// SDK's own schedule the added wait is ~7.5s. But retryRequest applies a
// `retry-after` / `retry-after-ms` header VERBATIM — `await sleep(timeoutMillis)`
// with no clamp (client.js:380-407) — so under real burst load the wait is four
// times whatever Anthropic asks for, which can be tens of seconds each. The
// learner sees a dead cursor for all of it: this branch is not heartbeated
// (startSseHeartbeat has one call site, the A2 synthesis path), and the client
// has no AbortController on the chat fetch. That exposure is ACCEPTED, not
// solved — a stalled turn that eventually answers beats a dropped one — but it
// is the reason not to raise this number without first measuring what
// Anthropic's retry-after actually says at 50-100 concurrent learners.
//
// AUDIT: this covers a 429/529 returned BEFORE the stream opens, which is the
// shape a rate-limit burst takes. It does NOT cover a connection that dies
// mid-stream — by then bytes are already on the learner's screen and a retry
// would restart generation, duplicating text. That gap is real and unhandled.
//
// AUDIT: applied per-request at the /api/chat call site ONLY, never on the
// client. See ANTHROPIC_CLIENT_OPTIONS below for why a global bump was reverted:
// every other consumer of anthropicClient either wraps it in its own retry loop
// (which multiplies) or calls it once per page in a serial loop (which adds up).
// The chat stream is the one path with no outer loop and a learner mid-sentence.
// PUBLIC — the SDK retry budget for the /api/chat stream ONLY (passed as maxRetries).
// DON'T: make it a default anywhere else — callers with their own retry loops multiply it.
const CHAT_STREAM_MAX_RETRIES = 4;

// The vendor adapters. Every Anthropic-specific line (the SDK client, request
// shapes, stream format, tool protocol) lives in lib/vendors/anthropic.js now.
const vendors = require('./vendors/index.js');
// "Which vendor and key for this learner's school?" (ruling #117)
const schoolAi = require('./school-ai.js');
const anthropic = vendors.anthropic;
// Re-exported for the existing unit test (it proves maxRetries is NOT a client option).
// PUBLIC (tests) — the option NAMES Summit's client is built with; proves maxRetries is absent.
const ANTHROPIC_CLIENT_OPTION_KEYS = anthropic.ANTHROPIC_CLIENT_OPTION_KEYS;

// Only create Summit's Anthropic client if we have a real API key.
// (The local Ollama provider that used to be swapped in here was deleted
// 2026-09-26, ruling #59.)
if (hasApiKey()) {
  anthropic.initSummitClient();
}

// Test-only: override Summit's Anthropic client with a mock. Pass null to clear.
// Mirrors __setMockStripeClient — lets endpoints that call the model directly
// (e.g. /api/session/score, which has no TEST_MOCK_ANTHROPIC short-circuit of its
// own) be driven end-to-end in tests. Guarded in production by
// assertNoBackdoorsInProduction.
// PUBLIC (tests only) — __setMockAnthropicClient(client | null)
//   SIDE EFFECTS: replaces Summit's SDK client process-wide; every call reads it at call time.
//   DON'T: call outside tests. Nothing blocks it at runtime (verify) — it is simply never
//     called by production code.
function __setMockAnthropicClient(mockClient) {
  anthropic.__setSummitClient(mockClient);
}

// ============================================================
// MODEL CALL (the one function to swap when changing providers)
// ============================================================

// callModel — the raw streaming request on SUMMIT's Anthropic account.
//
// Returns the vendor's own stream object. Since 2026-10-06 it has NO production
// caller outside this file (streamModel wraps it); it stays exported for the
// contract tests that pin the exact request it sends. Everything uses streamModel.
//
// AUDIT: Anthropic-only BY DESIGN. It always uses Summit's own account, never a
// school's vendor, because its reader only understands Anthropic's wire format.
// Model + length for a streamed request: explicit call-site override, then env,
// then the default. Shared by callModel and a school's streamed turn.
// internal — not part of the interface
function _streamLimits(options) {
  // (The Probe v2 Prober's test mock moved to streamModel below, 2026-09-26 — the
  // Prober reads turns now, not this raw stream.)
  // AUDIT: options.model was IGNORED here until 2026-08-12, so every caller that
  // passed one silently ran on process.env.MODEL instead. callModelWithTool has
  // always honored it (see its resolution order), so half the codebase's model
  // config worked and half was dead — and the dead half included the Prober /
  // Gap-Finder, which recorded claude-sonnet-4-6 in token_usage for every session
  // while agent_models claimed (verified: true) it ran claude-haiku-4-5.
  // Resolution order matches callModelWithTool: explicit call-site override first,
  // then env, then the default.
  // AUDIT: only lib/probe-v2.js passes options.model into THIS function today
  // (fluency-drill, curriculum-designer and both probe-chat phases pass tools /
  // max_tokens only), so this fix changes exactly one agent's model.
  const model = options.model || process.env.MODEL || 'claude-opus-4-6';

  // AUDIT: max_tokens controls the maximum response length.
  // Default 4096 is generous for a single conversational response.
  // Override via options.max_tokens for call sites with different caps.
  const max_tokens = options.max_tokens ?? 4096;
  return { model, max_tokens };
}

// PUBLIC (tests only) — callModel(systemPrompt: string, messages: MessageParam[], options)
//     -> Promise<the SDK's raw stream>
//   PROMISES: always Summit's account; the exact request body lib/vendors/anthropic.js
//     openStream builds (pinned by tests/contracts/ai-gateway-border.test.js).
//   DON'T: use in product code — it hands out a vendor object (L19). Use streamModel.
async function callModel(systemPrompt, messages, options = {}) {
  const { model, max_tokens } = _streamLimits(options);
  // How the request is shaped (caching, thinking, tools, effort, the per-request
  // retry budget) is the adapter's knowledge — lib/vendors/anthropic.js openStream.
  return anthropic.openStream(anthropic.summitClient(), {
    systemPrompt, messages, model, max_tokens, options,
  });
}

// ============================================================
// streamModel — callModel, handed back as a Summit TURN (the model-stream border).
// ============================================================
// Same arguments as callModel. Resolves to `{ read(), usage, firstContentAt, stats }`
// whose read() yields Summit's own events (text / thinking / tool / done) — never the
// SDK object, never Anthropic's event types. Consumers migrated to this in stage 1 of
// the border refactor (2026-09-26): probe-chat, probe-v2, fluency-drill,
// curriculum-designer, probe-design-chat; /api/chat followed on 2026-10-06 (#122).
//
// AUDIT: options.idleTimeoutMs arms the border's idle watchdog (ruling #58) and
// options.endpoint labels its log line; callModel ignores both, so passing them
// through changes nothing about the request itself.
// PUBLIC — streamModel(systemPrompt: string, messages: MessageParam[], options?)
//     -> Promise<Turn>
//   options: { model?, max_tokens?, temperature?, thinking?, tools?, tool_choice?,
//     output_config?, maxRetries?, idleTimeoutMs?, endpoint? (log label),
//     userId?, sessionId? (who the learner is — picks the school's vendor, #122),
//     skipBadFrames? (/api/chat only) }
//   Turn: { read() -> Promise<event|null>, usage, firstContentAt, stats, schoolOwnKey? }
//     events: {type:'text',text} | {type:'thinking',text} | {type:'tool',id,name,input,error?}
//             | {type:'done',stopReason,usage}; read() returns null after 'done'.
//   PROMISES: the reply arrives as Summit events, never vendor objects. A school-key turn
//     carries schoolOwnKey: true.
//   SIDE EFFECTS: none — it writes NO token_usage row; the consumer records turn.usage.
//   ERRORS: vendor errors reject the await or a read(); on a school's vendor they become
//     SchoolAiUnavailableError (code 'school_ai_unavailable', status 503); an idle stall
//     rejects read() with StreamIdleTimeoutError; a wrapped SDK object fails with
//     NO_READABLE_STREAM (lib/model-stream.js).
//   MOCK: TEST_MOCK_ANTHROPIC=1 AND an end_probe tool -> a canned Prober turn, no client.
//   DON'T: retry a SchoolAiUnavailableError on another path — that is the silent fallback #117 forbids.
async function streamModel(systemPrompt, messages, options = {}) {
  // Test-only Prober mock, gated on the end_probe tool exactly as callModel's is, so
  // it can never touch the /api/chat conversational path (A1/A3 don't pass that tool).
  if (process.env.TEST_MOCK_ANTHROPIC === '1'
      && Array.isArray(options.tools)
      && options.tools.some((t) => t && t.name === 'end_probe')) {
    return _mockProberTurn(messages);
  }
  // Which vendor? Summit's AI unless the learner's school runs its own (#117).
  const route = await _route(options);
  // The adapter may phrase the prompt and its private signals (tools) for its
  // vendor (ruling #117). Identity for Anthropic, so this sends what it always did.
  const rendered = route.adapter.renderPrompt({ systemPrompt, tools: options.tools });
  const sendOptions = rendered.tools === options.tools ? options : { ...options, tools: rendered.tools };
  if (route.ai.source !== 'school') {
    const sdkStream = await callModel(rendered.systemPrompt, messages, sendOptions);
    return anthropic.openTurn(sdkStream, { idleMs: options.idleTimeoutMs, label: options.endpoint, skipBadFrames: options.skipBadFrames === true });
  }
  // A SCHOOL's vendor. Every vendor failure becomes the school's "try again
  // shortly" — there is deliberately no path from here to Summit's client.
  const turn = await _onSchoolVendor(route, async () => {
    const { model, max_tokens } = _streamLimits(sendOptions);
    const vendorStream = await route.adapter.openStream(route.client, {
      systemPrompt: rendered.systemPrompt, messages, model, max_tokens, options: sendOptions,
    });
    return route.adapter.openTurn(vendorStream, { idleMs: options.idleTimeoutMs, label: options.endpoint, skipBadFrames: options.skipBadFrames === true });
  });
  return {
    read: () => _onSchoolVendor(route, () => turn.read()),
    get usage() { return turn.usage; },
    get firstContentAt() { return turn.firstContentAt; },
    get stats() { return turn.stats; },
    // Usage on this turn landed on the SCHOOL's account: billing must exclude it
    // (#117). Consumers that write the turn's usage row pass this through.
    schoolOwnKey: true,
  };
}

// ============================================================
// Which vendor answers this call (ruling #117)
// ============================================================
// Asks lib/school-ai.js "which vendor and key for this learner's school?" using the
// caller's options.userId, else options.sessionId. While SCHOOL_AI_SETTINGS_ENABLED
// is off the answer is Summit's AI with no lookup.
// internal — not part of the interface — picks { ai, adapter, client } for one call
async function _route(options) {
  let ai = schoolAi.resolveSchoolAi({ userId: options.userId || null, sessionId: options.sessionId || null });
  if (ai && typeof (/** @type {any} */ (ai)).then === 'function') ai = await ai;
  const resolved = /** @type {any} */ (ai);
  if (resolved.source !== 'school') {
    return { ai: resolved, adapter: anthropic, client: null };
  }
  const adapter = /** @type {any} */ (vendors)[resolved.vendor];
  if (!adapter || adapter.ENABLED !== true) {
    console.error(`[ai-gateway] school=${resolved.schoolId} vendor=${resolved.vendor} adapter not enabled — failing closed`);
    throw new schoolAi.SchoolAiUnavailableError({
      schoolId: resolved.schoolId, vendor: resolved.vendor, reason: 'vendor_not_enabled',
    });
  }
  return { ai: resolved, adapter, client: adapter.clientForKey(resolved.apiKey) };
}

// Run one step against a school's vendor. ANY failure — an API error, a connection
// error, or one that arrives after the stream opened with no HTTP status (an
// in-stream overloaded_error, a dropped socket) — becomes SchoolAiUnavailableError
// (503, "try again shortly"). It is NEVER retried on Summit's vendor (#117).
//
// AUDIT: the vendor's own message is NOT carried or logged: it can echo request
// details, and the key must never reach a log or the browser. Only status + error
// class name are kept.
// AUDIT [ASSUMED]: three errors carry Summit's OWN meaning and pass through untouched
// so their consumers keep their handling — the idle-watchdog stall
// (StreamIdleTimeoutError), an SDK abort (APIUserAbortError), and a truncated tool
// input (code 'output_truncated'). Everything else is wrapped (intent-check
// 2026-10-06: an allow-list of "vendor failures" missed the status-less mid-stream
// cases, which then reached the learner as "something went wrong").
const _SUMMIT_MEANING_ERRORS = new Set(['StreamIdleTimeoutError', 'APIUserAbortError']);
// internal — not part of the interface — wraps a school-vendor step's failures
async function _onSchoolVendor(route, step) {
  try {
    return await step();
  } catch (err) {
    if (err instanceof schoolAi.SchoolAiUnavailableError) throw err;
    const name = (err && err.name) || 'Error';
    if (_SUMMIT_MEANING_ERRORS.has(name) || (err && err.code === 'output_truncated')) throw err;
    const status = err && typeof err.status === 'number' ? err.status : null;
    console.error(
      `[ai-gateway] school=${route.ai.schoolId} vendor=${route.ai.vendor} call failed`
      + ` status=${status === null ? 'none' : status} error=${name} — not retried on Summit's vendor`,
    );
    throw new schoolAi.SchoolAiUnavailableError({
      schoolId: route.ai.schoolId, vendor: route.ai.vendor, reason: 'vendor_error', vendorStatus: status,
    });
  }
}

// The Prober mock as Summit events — the border's own shape, so a mock-mode run
// exercises exactly the consumer code a real turn does, minus the SDK.
// internal — not part of the interface
function _mockProberTurn(messages) {
  const last = messages[messages.length - 1];
  const wantEnd = !!(last && typeof last.content === 'string' && last.content.includes('__END_PROBE__'));
  const events = [
    { type: 'text', text: '[mock prober] ' },
    { type: 'text', text: wantEnd ? "that's everything I need; results coming." : "what's the consumer surplus here?" },
  ];
  if (wantEnd) events.push({ type: 'tool', id: 'toolu_mock_end_probe', name: 'end_probe', input: {} });
  events.push({ type: 'done', stopReason: wantEnd ? 'tool_use' : 'end_turn', usage: null });
  return modelStream.turnFromEvents(events);
}

// AUDIT: callModelWithTool is the sibling of callModel for Agent 2's
// structured-output call. Returns a single (non-streaming) tool-use response
// rather than a stream. Different from callModel because (a) the response
// shape is a tool_use block, not a text stream, (b) the consumer parses
// `input` rather than forwarding tokens to the browser via SSE.
// PUBLIC — callModelWithTool(systemPrompt: string, messages: MessageParam[],
//     tool: Tool | Tool[], options?) -> Promise<Message>
//   options: { model?, max_tokens?, temperature?, thinking?, output_config?, cache?: false,
//     stream?: true, idleTimeoutMs?, onIdleAbort?, onStreamStats?, endpoint?, sessionId?, userId? }
//   Message: Anthropic shape — content[] with a tool_use block, stop_reason, usage, model.
//   PROMISES: one tool → forced to it; an array → tool_choice 'any' (must call one of them).
//     Model order: options.model, A2_MODEL, AGENT_CONFIG.synthesis.model, MODEL, claude-opus-4-6.
//   SIDE EFFECTS: exactly one token_usage row per successful call (recordFromResponse,
//     endpoint = options.endpoint or the tool name), flagged schoolOwnKey on a school's key;
//     a truncated tool input is ALSO recorded before it throws. Nothing on other failures.
//   ERRORS: vendor errors propagate (school vendor → SchoolAiUnavailableError, 503); a
//     max_tokens truncation throws code 'output_truncated'; FORCE_A2_THROW=1 throws first.
//   MOCK: TEST_MOCK_ANTHROPIC=1 → canned per-tool answers (emit_reports, decompose_material,
//     decompose_source, record_encoding, report_close_detection, else a gameplan); no
//     client, no usage row. FORCE_A2_FAIL=1 returns a schema-invalid gameplan.
//   DON'T: pass userId AND expect it to be ignored — it also attributes cost to that user.
async function callModelWithTool(systemPrompt, messages, toolOrTools, options = {}) {
  // ONE TOOL OR SEVERAL (2026-09-08). Every caller before this passed a single tool
  // object and got it FORCED via tool_choice, which is right when there is exactly one
  // legal answer. The scoped re-carve is the first call with TWO legal answers: emit
  // the addition, or report that the source does not contain it. Forcing
  // decompose_source there would make refusal impossible to express — the schema
  // requires a non-empty decomposition — so "not in your material" could only come
  // back as an invented node, which is the precise failure the refusal exists to stop.
  //
  // PROVABLY INERT for the existing call sites: an object still becomes [tool] with
  // tool_choice forced to its name, byte-identical to before. An ARRAY switches to
  // tool_choice {type:'any'} — still obliged to call SOMETHING, just free to pick
  // which. `tool` below stays bound to the FIRST entry so every mock branch and the
  // usage-row endpoint fallback keep working unchanged.
  const toolList = Array.isArray(toolOrTools) ? toolOrTools : [toolOrTools];
  const tool = toolList[0];
  // TODO(phase2b-cleanup): DELETE these two FORCE_* env-var branches once the
  // mock-mode scenario extension lands. Temporary smoke-test helpers for
  // verifying the refund branches in /api/chat's end_intake decrement hook.
  // Origin: Taylor 2026-05-20 — pre-push verification of A2-fail refund path
  // without burning 10 min crafting prompts that break tool_choice override.
  if (process.env.FORCE_A2_THROW === '1') {
    throw new Error('FORCE_A2_THROW: simulated A2 throw for refund-branch smoke test');
  }
  if (process.env.FORCE_A2_FAIL === '1') {
    // Returns tool_use with schema-invalid input. synthesizeAndStore's Ajv
    // validation rejects, retries once (same canned response), returns
    // { success: false } → refund branch fires in /api/chat.
    return {
      id: 'mock_msg_id',
      type: 'message',
      role: 'assistant',
      model: process.env.MODEL || 'claude-opus-4-6',
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'mock_tool_use_id',
          name: tool.name,
          input: { schema_version: 'invalid_test_value' }, // missing required fields → Ajv fail
        },
      ],
      usage: { input_tokens: 0, output_tokens: 0 },
    };
  }

  // AUDIT: Mock-mode short-circuit. Bypasses Anthropic so deploy-gate tests
  // don't burn API credits. Returns an Anthropic-shaped tool_use response with
  // a valid Gameplan (standalone mode + null course_id satisfies the schema's
  // allOf if/then conditional). Same env-var gate as the chat endpoint.
  if (process.env.TEST_MOCK_ANTHROPIC === '1') {
    // Tool-aware mock: the Probe Scorer (emit_reports) gets a canned two-report
    // response; every other forced-tool caller (A2 gameplan) gets the default below.
    if (tool.name === 'emit_reports') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.SCORER_MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              student_report: '[mock] You reached a wall connecting elasticity to revenue.',
              prof_report: '[mock] Gap: did not produce the elasticity→total-revenue mechanism.',
              principle_gaps: [
                { principle_id: 'p1', score: 82 },
                { principle_id: 'p2', score: 45 },
              ],
              lecture_score: 64,
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 100 },
      };
    }
    // Tool-aware mock: the Decomposer (decompose_material) gets a canned, schema-
    // valid payload so configure → start → probe smoke-tests run without a real call.
    if (tool.name === 'decompose_material') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.DECOMPOSER_MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              principle_hierarchy: [
                { id: 'p1', label: 'Price elasticity of demand', depends_on: [], kind: 'conceptual' },
                { id: 'p2', label: 'Elasticity sets the direction of total revenue', depends_on: ['p1'], kind: 'conceptual' },
              ],
              seeds: [
                {
                  problem: '[mock] A firm cuts the price of an inelastic good by 10%. What happens to total revenue?',
                  answer: 'Total revenue falls — for an inelastic good quantity rises proportionally less than price falls.',
                  rubric: 'Must connect elasticity<1 to the revenue direction, not just restate the formula.',
                  extensions: [
                    { condition: 'Learner says revenue rises', answer: 'Revenue falls', rubric: 'Probe the elasticity→quantity link directly.' },
                  ],
                },
              ],
              depth_target: 'Apply elasticity to predict the direction of total revenue on an unseen good.',
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 200 },
      };
    }
    // Tool-aware mock: the headless Decomposer (#256, decompose_source) gets a canned
    // payload in the #258 REQUIRED shape — canonical_branch + leaves on every node, kind
    // on every leaf, and a links array. Kept schema-valid on purpose: a mock that skipped
    // the required fields would make the runner's validator reject in mock mode, which
    // would look like a runner bug on every smoke test.
    if (tool.name === 'decompose_source') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              decomposed_source_material: '[mock] Teaching material for the source.',
              decomposition: [
                {
                  unit_id: 'u1',
                  label: 'First unit',
                  depends_on: [],
                  canonical_branch: { label: 'First unit', canonical_text: '[mock] the kernel' },
                  leaves: [{ leaf_key: 'u1.a', label: 'a term', kind: 'conceptual' }],
                },
                {
                  unit_id: 'u2',
                  label: 'Second unit',
                  depends_on: ['u1'],
                  canonical_branch: { label: 'Second unit', canonical_text: '[mock] the second kernel' },
                  leaves: [{ leaf_key: 'u2.a', label: 'a date', kind: 'recall' }],
                },
              ],
              links: [{ from_unit_id: 'u1', to_unit_id: 'u2', statement: '[mock] one grounds two' }],
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 200 },
      };
    }
    // Tool-aware mock: the encoding-record extractor (A5, record_encoding) gets
    // two canned nodes — one rich (p1) + one thin (p2) — so the close-path +
    // dedup/versioning/thin/metadata plumbing runs without a real model call.
    // (Verbatim-ness, AC4, is a live-API tier check — the mock text isn't in
    // the transcript by construction.)
    if (tool.name === 'record_encoding') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.A5_MODEL || 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: {
              nodes: [
                {
                  node_key: 'p1',
                  verbatim_snippet: '[mock] it felt like the last hut standing after everyone left',
                  reasoning_trace: '[mock] isolation → besieged-watchman image',
                  is_thin: false,
                  analogy_landed: "a besieged watchman's hut in a stripped field",
                  correction: null,
                },
                {
                  node_key: 'p2',
                  verbatim_snippet: null,
                  reasoning_trace: null,
                  is_thin: true,
                  analogy_landed: null,
                  correction: null,
                },
              ],
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 100 },
      };
    }
    // Tool-aware mock: the close-detector (todo #121 W6) gets a benign "not a
    // close" verdict so the deploy-gate chat path never mis-arms awaiting_close
    // under TEST_MOCK_ANTHROPIC. (Without this it would fall through to the
    // gameplan mock below, whose shape detectClose already rejects — but an
    // explicit no-op is clearer and keeps mock usage tokens sane.)
    if (tool.name === 'report_close_detection') {
      return {
        id: 'mock_msg_id',
        type: 'message',
        role: 'assistant',
        model: process.env.MODEL || 'claude-opus-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'mock_tool_use_id',
            name: tool.name,
            input: { is_closing_transfer_problem: false, application_problem: '', confidence: 'low' },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      };
    }
    return {
      id: 'mock_msg_id',
      type: 'message',
      role: 'assistant',
      model: process.env.MODEL || 'claude-opus-4-6',
      content: [
        {
          type: 'tool_use',
          id: 'mock_tool_use_id',
          name: tool.name,
          input: {
            schema_version: '2.2.0',
            mode: 'standalone',
            course_id: null,
            topic: 'JavaScript closures',
            motivation: 'Wants to read AI-written JS confidently.',
            background_landscape: {
              items: [
                { name: 'carpentry', kind: 'interest', depth_notes: 'Has framed houses.' },
              ],
              verified_item: 'carpentry',
              verification_status: 'verified',
            },
            observed_relationship_to_material: 'Understands functions as values and basic scope; has not connected lexical scoping to closures.',
            what_didnt_surface: '',
            analogical_domain: { domain: 'carpentry', depth_notes: 'Has framed houses.' },
            posture: 'no history — start at Tier 4',
            principle_hierarchy: [
              { id: 'p1', label: 'Functions are values', depends_on: [], analogical_rating: 'workable', type: 'trunk' },
              { id: 'p2', label: 'Closures capture enclosing scope', depends_on: ['p1'], analogical_rating: 'strong', type: 'leaf' },
            ],
            source_material_refs: null,
          },
        },
      ],
      stop_reason: 'tool_use',
      stop_sequence: null,
      usage: { input_tokens: 100, output_tokens: 200 },
    };
  }

  // AUDIT: Real-API branch — covered by manual / live-API tier tests, not the
  // deploy gate. tool_choice forces the model to use the specified tool;
  // without it the model might return free text instead of a tool_use block.
  // max_tokens + temperature default to AGENT_CONFIG.synthesis (low temp for
  // structured-output reproducibility); options arg lets callers override.
  //
  // AUDIT: Model resolution priority:
  //   1. options.model      — explicit override at the call site (rare)
  //   2. process.env.A2_MODEL — env-var override (rollback/experiment hatch;
  //      e.g. set A2_MODEL=claude-sonnet-4-6 to roll back to the stronger model)
  //   3. AGENT_CONFIG.synthesis.model — the per-agent default (claude-haiku-4-5).
  //      History: Haiku -> Sonnet 2026-06-24 per Scott (synthesis is the hardest
  //      reasoning job; a weak gameplan silently degrades every downstream agent),
  //      then back to Haiku 2026-08-06 on Taylor's call for cost/latency. The
  //      Scott risk still stands and is UNMEASURED — gameplan quality regression
  //      is silent, so watch A3 teaching quality after this lands.
  //   4. process.env.MODEL  — legacy global model (kept for backward compat)
  //   5. 'claude-opus-4-6'  — defensive fallback if all else fails
  const model = options.model
    || process.env.A2_MODEL
    || AGENT_CONFIG.synthesis.model
    || process.env.MODEL
    || 'claude-opus-4-6';
  const max_tokens = options.max_tokens ?? AGENT_CONFIG.synthesis.max_tokens;
  const temperature = options.temperature ?? AGENT_CONFIG.synthesis.temperature;

  // AUDIT: Token usage + latency are captured by the GATEWAY's meter (below), which
  // the adapter calls exactly where this wrapper always recorded — rather than at
  // each call site. That is deliberate and load-bearing: when recording
  // was every caller's job, seven call sites forgot — close-detector, the
  // probe-v2 decomposer and scorer, encoding-record A5, the fluency-cards judge,
  // fluency-drill, curriculum-designer and probe-chat all made real, billed
  // Anthropic calls that never appeared in `token_usage` at all. Cost analysis
  // ran on a partial table without anything indicating it was partial. Capturing
  // in the wrapper makes a NEW call site instrumented by default; forgetting is
  // no longer possible on this path.
  //
  // AUDIT: `endpoint` labels the OPERATION, not an HTTP route (the column
  // predates this and kept its name). Callers pass options.endpoint; absent
  // that, buildUsageRow falls back to the forced tool's name, which is always
  // present here and always distinctive — so an unlabeled caller still lands in
  // its own attributable bucket instead of collapsing into 'unknown'.
  //
  // AUDIT: fault-isolated and fire-and-forget. recordFromResponse never throws,
  // but the try is belt-and-braces: a telemetry failure must never turn a
  // successful model call into a thrown error for the learner. A failed API
  // call throws and records nothing — deliberate, since there is no usage
  // to attribute (error-rate tracking is a separate concern, not this table's).
  // The one exception is a TRUNCATED tool input, which was billed in full and is
  // recorded from the SDK's last snapshot (see the adapter's awaitFinalMessage).
  // Which vendor? Summit's AI unless the learner's school runs its own (#117).
  const route = await _route(options);
  const onSchoolKey = route.ai.source === 'school';
  const meter = (responseOrSnapshot, { latencyMs, truncated }) => {
    try {
      tokenUsage.recordFromResponse(responseOrSnapshot, {
        // #117: usage on a school's own key is flagged so billing can exclude it.
        // Absent (not false) on Summit's calls, so those rows are unchanged.
        ...(onSchoolKey ? { schoolOwnKey: true } : {}),
        endpoint: options.endpoint,
        sessionId: isValidSessionId(options.sessionId) ? options.sessionId : null,
        // Migration 100: forwarded for EVERY caller, so a session-less call site
        // (the headless carve) counts against its owner's spend cap. Callers with
        // a session leave it undefined and are attributed through the join.
        userId: options.userId || null,
        latencyMs,
        fallbackModel: model,
      });
    } catch (err) {
      console.error(truncated
        ? '[token-usage] truncated-stream capture failed:'
        : '[token-usage] callModelWithTool capture failed:', err.message);
    }
  };

  // How the request is shaped, the temperature allow-list, forced tool_choice,
  // streaming + the idle watchdog, and the truncated-JSON handling are the
  // adapter's knowledge — lib/vendors/anthropic.js callTool.
  // The adapter may phrase the prompt and the tool(s) for its vendor (#117) —
  // identity for Anthropic.
  const rendered = route.adapter.renderPrompt({ systemPrompt, tools: toolList });
  const request = {
    systemPrompt: rendered.systemPrompt, messages, toolList: rendered.tools,
    model, max_tokens, temperature, options,
  };
  if (!onSchoolKey) {
    return anthropic.callTool(anthropic.summitClient(), request, { meter });
  }
  return _onSchoolVendor(route, () => route.adapter.callTool(route.client, request, { meter }));
}

// ============================================================
// createMessage — one non-streaming request whose body the caller built.
// ============================================================
// For the call sites that build their own request in Summit's message format
// (= Anthropic's Messages format): A4 scoring, admin score-test, the session
// summary, the continuation summary. Sends exactly that body and resolves to the
// finished Message. No mock and no metering here — those sites meter themselves and
// are driven in tests through __setMockAnthropicClient, as they always were.
//
// `who` = { userId?, sessionId? } (ruling #122): the learner the call is for. With
// it, the call runs on the learner's school's AI when one is configured; the
// returned Message then carries a NON-ENUMERABLE `schoolOwnKey: true`, which the
// site copies onto its usage row so billing and the spend cap exclude it. Without
// it (admin score-test, OCR) the call always runs on Summit's account.
//
// AUDIT: this replaced legacyRawClient().messages.create(body) on 2026-10-06. On
// Summit's account it is byte-identical (one argument, same client) — pinned by
// tests/contracts/legacy-model-sites.test.js.
// PUBLIC — createMessage(body: Anthropic Messages request body, who?: { userId?, sessionId? })
//     -> Promise<Message>
//   PROMISES: sends `body` unchanged (one argument). Without `who`, always Summit's account;
//     with it, the learner's school's AI when configured, and the Message then carries a
//     NON-ENUMERABLE schoolOwnKey: true.
//   SIDE EFFECTS: none — no mock, no metering; the caller records usage (copy schoolOwnKey).
//   ERRORS: vendor errors propagate unchanged on Summit's account; on a school's vendor
//     SchoolAiUnavailableError (503). With no client at all: "Cannot read properties of null
//     (reading 'messages')", as before the move.
//   DON'T: spread or JSON-copy the Message and expect schoolOwnKey to survive — read it first.
async function createMessage(body, who = {}) {
  const route = await _route(who);
  if (route.ai.source !== 'school') {
    return anthropic.createMessage(anthropic.summitClient(), body);
  }
  const message = await _onSchoolVendor(route, () => route.adapter.createMessage(route.client, body));
  if (message && typeof message === 'object') {
    Object.defineProperty(message, 'schoolOwnKey', { value: true, enumerable: false });
  }
  return message;
}

// The same door in the shape lib/ocr.js was written against (an injected
// `client` with messages.create), so OCR keeps its own unit-test seam. Every call
// goes to the CURRENT Summit client at call time, through the adapter.
// PUBLIC — ocrMessageClient: { messages: { create(body) -> Promise<Message> } }
//   PROMISES: createMessage(body) on SUMMIT's account (no `who`), the shape lib/ocr.js injects.
//   OCR reads professor uploads, never learner material, so it is not school-routed.
const ocrMessageClient = Object.freeze({
  messages: Object.freeze({
    create: (body) => createMessage(body),
  }),
});

module.exports = {
  // Public API — what Summit areas use.
  streamModel,
  callModelWithTool,
  createMessage,
  hasApiKey,
  // lib/ocr.js's injected client, routed through createMessage.
  ocrMessageClient,
  // The raw streaming request under streamModel (tests only; no production caller).
  callModel,
  // Policy constants other code and tests read.
  AGENT_CONFIG,
  CHAT_STREAM_MAX_RETRIES,
  ANTHROPIC_CLIENT_OPTION_KEYS,
  // Test seam — see the AUDIT on it.
  __setMockAnthropicClient,
};
