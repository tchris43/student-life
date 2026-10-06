// =====================================================================
// ai-gateway.js — THE door between Summit and the model vendor.
// =====================================================================
//
// IN ONE LINE: every Summit area that runs a prompt against a model comes through
// here. Three questions it answers:
//
//   streamModel(systemPrompt, messages, options)        "run this prompt and stream
//       -> a TURN { read(), usage, firstContentAt,       the reply" — read() yields
//          stats }                                      Summit's own events
//                                                       (lib/model-stream.js)
//   callModelWithTool(systemPrompt, messages, tool(s),  "run this prompt and return
//       options) -> the finished Message                 the tool call" — forced
//                                                       structured output, metered
//   hasApiKey() -> boolean                              "is a model available?"
//
// Underneath streamModel sits callModel (the raw streaming request). /api/chat
// still reads callModel's raw SDK stream itself until the model-stream border's
// stage 2 — that is the one remaining caller that sees vendor stream objects.
//
// WHAT LIVES HERE AND NOWHERE ELSE: the Anthropic client and its options, the
// per-request retry budget for the chat stream (CHAT_STREAM_MAX_RETRIES), the
// model-resolution order, prompt caching, the temperature allow-list, the
// TEST_MOCK_ANTHROPIC mocks (the Prober turn and every forced-tool mock), and
// token metering for tool calls (tokenUsage.recordFromResponse).
//
// HISTORY. Moved VERBATIM out of server.js on 2026-10-05 (refactor step 1, Design B,
// rulings ledger #111) so later route modules can import it instead of server.js.
// No behavior changed; tests/contracts/ai-gateway-border.test.js pinned it before
// the move and passes unchanged after it. server.js re-exports every name for the
// existing tests and scripts. Comments below that say "server.js", "line ~34" or
// "L320" describe where this code used to sit; they were moved as-is.
//
// AUDIT: VENDOR LEAK, KNOWN AND BOUNDED. Two things still hand vendor objects out:
//   1. callModel resolves to the raw SDK stream (its only direct reader is
//      /api/chat; streamModel wraps it in lib/model-stream.js for everyone else).
//   2. legacyRawClient() returns the SDK client itself, for the server.js call
//      sites that bypassed the shared door before this module existed (A4 scoring,
//      score-test, two summary paths, and both OCR reads via lib/ocr.js — see
//      docs/code-map.md §5). Do not add callers to it — route new work through
//      streamModel / callModelWithTool, so a vendor format change (L19,
//      2026-09-22) breaks in ONE place.
//
// AUDIT: SINGLE PROCESS STATE. The client is a module-level variable swapped by
// __setMockAnthropicClient (tests only; guarded in production by
// assertNoBackdoorsInProduction in server.js). Every reader goes through this
// module's binding at CALL time, so a test's swap reaches the legacy callers too.
// =====================================================================
'use strict';

const Anthropic = require('@anthropic-ai/sdk').default;
const tokenUsage = require('../token-usage.js');
// The ONE place that reads Anthropic's stream format. See lib/model-stream.js.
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
const CHAT_STREAM_MAX_RETRIES = 4;

// Hoisted out of the `new Anthropic(...)` call ONLY so a unit test can assert
// what the client is built with, without the assertion depending on whether the
// machine running it happens to have ANTHROPIC_API_KEY set.
//
// AUDIT: this object holds the live API key, so it is NOT exported. The test
// reads ANTHROPIC_CLIENT_OPTION_KEYS below instead — the key names alone are
// all it needs to prove maxRetries is absent, and exporting the object itself
// would put the key on server.js's public module surface where any future
// config dump or error serializer would print it.
//
// AUDIT: maxRetries is deliberately ABSENT here, leaving the SDK default of 2
// for every caller. It was set to 4 globally for about an hour on 2026-09-19 and
// reverted: `anthropicClient` is shared, and four of its consumers wrap it in
// their OWN retry loops (A4 scoring 2x, A2 synthesis 2x, the probe Scorer 3x),
// so a global bump MULTIPLIES rather than adds -- 3 x 5 = 15 HTTP attempts on the
// Scorer. Worse, lib/ocr.js calls it once PER PAGE, serially, up to PAGE_CEILING
// = 50 pages, inside a synchronous upload request: at 4 retries a rate-limited
// burst could hold a professor's upload open for roughly six extra minutes where
// it used to fail cleanly. The budget now lives at the ONE call site that needed
// it (the /api/chat stream) -- see CHAT_STREAM_MAX_RETRIES.
const ANTHROPIC_CLIENT_OPTIONS = {
  apiKey: process.env.ANTHROPIC_API_KEY,
};
const ANTHROPIC_CLIENT_OPTION_KEYS = Object.keys(ANTHROPIC_CLIENT_OPTIONS);

// Only create the Anthropic client if we have a real API key
let anthropicClient = null;
// (The local Ollama provider that used to be swapped in here was deleted
// 2026-09-26, ruling #59. Anthropic is the only provider.)
if (hasApiKey()) {
  anthropicClient = new Anthropic(ANTHROPIC_CLIENT_OPTIONS);
}

// Test-only: override the Anthropic client with a mock. Pass null to clear.
// Mirrors __setMockStripeClient — lets endpoints that call
// anthropicClient.messages.create directly (e.g. /api/session/score, which has
// no TEST_MOCK_ANTHROPIC short-circuit of its own) be driven end-to-end in
// tests. Guarded in production by assertNoBackdoorsInProduction.
function __setMockAnthropicClient(mockClient) {
  anthropicClient = mockClient;
}

// ============================================================
// MODEL CALL (the one function to swap when changing providers)
// ============================================================

// AUDIT: This is the single abstraction point for the LLM provider.
// To switch from Anthropic direct to Vertex AI or Bedrock:
//   1. Change the client initialization above (line ~34)
//   2. Change this function (method names and params may differ)
//   3. The streaming workaround below (toReadableStream) may not exist on
//      other SDKs — test streaming thoroughly after any provider swap
//   4. If switching to Vertex AI, also update the route's ReadableStream
//      parser — Vertex may send chunks in a different format
// Returns a streaming response from the Anthropic API.
//
// AUDIT: Uses messages.create({ stream: true }) instead of messages.stream().
// messages.stream() returns a MessageStream with a custom async iterator that
// hangs inside Express 5 route handlers on Node 24. The create() variant
// returns a raw Stream whose toReadableStream() works reliably.
// If Node or the SDK is upgraded, test whether messages.stream() works again.
async function callModel(systemPrompt, messages, options = {}) {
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
  //
  // AUDIT: temperature is only set if explicitly provided via options. The
  // SDK's default suits conversational chat (Agents 1 and 3); Agent 2 uses
  // callModelWithTool which pulls temperature from AGENT_CONFIG.synthesis.
  //
  // AUDIT: System prompt is passed as an array with cache_control so
  // Anthropic caches it across messages in the same session. The system
  // prompt (~5k tokens) is identical on every call — caching saves ~90%
  // on that portion after the first call. cache_control goes on the last
  // block of the content you want cached.
  // AUDIT: Top-level cache_control (2026-07-31) caches the CONVERSATION, not just
  // the system prompt. Anthropic auto-places this breakpoint on the last cacheable
  // block in the request — i.e. the newest turn — so the entire prior transcript is
  // re-read at ~10% of input price instead of full price on every turn.
  // Without it, per-turn cost grows linearly with turn count and total session cost
  // grows QUADRATICALLY: a 68-turn session paid ~300k uncached input tokens for text
  // it had already sent 67 times (measured on session 192b8ff9, 2026-07-29).
  // Top-level (rather than attaching cache_control to the last message) is deliberate:
  // it never mutates the `messages` array, so none of callModel's six callers can be
  // broken by a changed message shape.
  // AUDIT: Ephemeral cache TTL is 5 minutes. Turns further apart than that miss the
  // cache and pay full price — correct behavior (an abandoned session shouldn't hold
  // a cache), but it means cost savings scale with session liveness, not turn count.
  // AUDIT: Anthropic allows max 4 cache_control breakpoints per request. This is the
  // second (system prompt is the first). Adding more than two here will 400.
  const max_tokens = options.max_tokens ?? 4096;
  const requestBody = {
    model: model,
    max_tokens,
    stream: true,
    cache_control: { type: 'ephemeral' },
    system: [
      {
        type: 'text',
        text: systemPrompt,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: messages,
  };
  if (options.temperature !== undefined) {
    requestBody.temperature = options.temperature;
  }

  // AUDIT: Native extended thinking (2026-07-22). When options.thinking is set
  // (the A1/A3 chat path passes { type: 'adaptive' }), the model gets a real
  // reasoning channel that streams as `thinking` content blocks — structurally
  // separate from the visible `text` blocks. The /api/chat stream loop forwards
  // ONLY text_delta, so thinking never reaches the learner or the transcript.
  // This replaces the honor-system <thinking>-tag backstop as the primary defense
  // against reasoning leaking as ordinary answer text (the tag stripper stays as
  // belt-and-suspenders). Adaptive thinking requires a 4.6+ model (Opus 4.6 /
  // Sonnet 4.6 and later) — sending it to an older model 400s. The codebase's
  // model default and AGENT_CONFIG are all 4.6-family, so this holds unless
  // process.env.MODEL is overridden to a pre-4.6 model.
  // AUDIT: temperature is NOT set on the A1/A3 chat path (callOptions carries
  // tools + thinking + output_config + max_tokens, no temperature), so there is
  // no thinking↔temperature sampling conflict to reconcile here.
  if (options.thinking !== undefined) {
    requestBody.thinking = options.thinking;
  }

  // AUDIT: tools + tool_choice support added 2026-05-12 for Agent 1's
  // end_intake signal (intake phase). A1 attaches the end_intake tool but
  // does NOT set tool_choice — A1 decides when to call it. Forcing tool_use
  // would make A1 call end_intake immediately, defeating intake.
  if (options.tools !== undefined) {
    requestBody.tools = options.tools;
  }
  if (options.tool_choice !== undefined) {
    requestBody.tool_choice = options.tool_choice;
  }
  // AUDIT: output_config carries the effort knob (2026-07-25). The A1/A3 chat
  // path passes { effort: 'low' } to cap adaptive-thinking depth so the first
  // visible token streams sooner (default effort is 'high' → long dead-cursor
  // pause while the model reasons). Effort lives INSIDE output_config, not
  // top-level. Supported on Opus/Sonnet 4.6+; a pre-4.6 MODEL override would 400
  // (same 4.6-family assumption as thinking above).
  if (options.output_config !== undefined) {
    requestBody.output_config = options.output_config;
  }

  // AUDIT: options.maxRetries is a PER-REQUEST override of the client's retry
  // budget (SDK default 2), and it is opt-in on purpose. Only /api/chat passes
  // it. Every other caller of callModel sits inside its own retry loop -- the
  // probe Scorer retries 3x (lib/probe-v2.js), A2 synthesis 2x
  // (lib/three-agent.js) -- where raising the inner budget multiplies the total
  // HTTP attempts rather than adding to them. Do not make this a default.
  //
  // AUDIT: the second argument is the SDK's REQUEST-OPTIONS object, not more
  // request body. Putting maxRetries in requestBody instead would send it to
  // Anthropic as an unknown body field and change nothing locally -- silent, and
  // exactly the failure tests/unit/anthropic-retry-budget.test.js pins.
  const requestOptions = options.maxRetries !== undefined
    ? { maxRetries: options.maxRetries }
    : undefined;
  return anthropicClient.messages.create(requestBody, requestOptions);
}

// ============================================================
// streamModel — callModel, handed back as a Summit TURN (the model-stream border).
// ============================================================
// Same arguments as callModel. Resolves to `{ read(), usage, firstContentAt, stats }`
// whose read() yields Summit's own events (text / thinking / tool / done) — never the
// SDK object, never Anthropic's event types. Consumers migrated to this in stage 1 of
// the border refactor (2026-09-26): probe-chat, probe-v2, fluency-drill,
// curriculum-designer, probe-design-chat. /api/chat still reads callModel's raw
// stream until stage 2.
//
// AUDIT: options.idleTimeoutMs arms the border's idle watchdog (ruling #58) and
// options.endpoint labels its log line; callModel ignores both, so passing them
// through changes nothing about the request itself.
const _openModelTurn = modelStream.makeStreamModel(callModel);
async function streamModel(systemPrompt, messages, options = {}) {
  // Test-only Prober mock, gated on the end_probe tool exactly as callModel's is, so
  // it can never touch the /api/chat conversational path (A1/A3 don't pass that tool).
  if (process.env.TEST_MOCK_ANTHROPIC === '1'
      && Array.isArray(options.tools)
      && options.tools.some((t) => t && t.name === 'end_probe')) {
    return _mockProberTurn(messages);
  }
  return _openModelTurn(systemPrompt, messages, options);
}

// The Prober mock as Summit events — the border's own shape, so a mock-mode run
// exercises exactly the consumer code a real turn does, minus the SDK.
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

  // AUDIT: `temperature` is REMOVED from the API on Opus 4.7 and every model after
  // it (Opus 4.8 / Opus 5 / Sonnet 5 / Fable 5) — sending it is a hard 400 before
  // the request is even attempted, not a warning. This wrapper had always attached
  // AGENT_CONFIG.synthesis.temperature unconditionally, which was correct for the
  // whole 4.6-family era and becomes a call-breaker the moment any call site points
  // at a newer model. The gate is an ALLOW-list, not a deny-list, and that direction
  // is the load-bearing part: omitting temperature is always safe (the SDK default
  // applies), while sending it to an unrecognized future model 400s the whole call.
  // So an unknown model silently loses temperature rather than silently breaking.
  // Consequence worth knowing: on a sampling-free model the synthesis temperature of
  // 0.1 stops applying, so structured-output reproducibility now rests on the forced
  // tool_choice + schema alone, not on low-temperature sampling.
  const MODELS_ACCEPTING_TEMPERATURE = /^claude-(opus-4-[56]|sonnet-4-[56]|haiku-4-5|3)/;
  const acceptsTemperature = MODELS_ACCEPTING_TEMPERATURE.test(model);

  // AUDIT: Token usage + latency are captured HERE, inside the wrapper, rather
  // than at each call site. That is deliberate and load-bearing: when recording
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
  // AUDIT: the timer wraps ONLY the network call. It is started after model
  // resolution so config work doesn't inflate the measurement.
  const startedAt = Date.now();
  const params = {
    model,
    max_tokens,
    ...(acceptsTemperature ? { temperature } : {}),
    system: [
      {
        type: 'text',
        text: systemPrompt,
        // AUDIT: caching is OPT-OUT (2026-08-14). Every caller keeps it unless it
        // passes `cache: false`, so the eight existing call sites send a
        // byte-identical request. The opt-out exists because a cache WRITE costs
        // 1.25x normal input and only pays for itself on a read inside the 5-minute
        // ephemeral TTL. A call site that fires once and then not again for minutes
        // — the headless carve is the clear case — pays the premium every single
        // time and never once reads it back. Measured on a real carve: 10,534
        // cache_creation tokens, 0 cache_read, on every run. That is a pure 25%
        // surcharge on input for nothing.
        //   Do NOT flip the default. Most callers here are conversational and DO
        // hit the TTL; turning caching off globally would raise cost on all of them
        // to fix one.
        ...(options.cache === false ? {} : { cache_control: { type: 'ephemeral' } }),
      },
    ],
    messages,
    tools: toolList,
    // Forced to the single tool when there is one; 'any' when the caller offered a
    // choice. Never 'auto': every caller here needs structured output, and 'auto'
    // lets the model answer in prose that no downstream parser reads.
    tool_choice: toolList.length === 1 ? { type: 'tool', name: tool.name } : { type: 'any' },
  };

  // AUDIT: thinking + output_config pass-through (2026-08-13). callModel has carried
  // both since the A1/A3 chat path needed them; this wrapper never did, so a tool
  // call site had no way to ask for a reasoning channel or an effort level. Both stay
  // OPT-IN — omitted unless the caller passes them — so the seven existing call sites
  // send a byte-identical request and are untouched.
  //   `effort` lives INSIDE output_config, not top-level: {effort:'medium'} sent at the
  //   top level is ignored silently, which is the failure that looks like "the knob did
  //   nothing" rather than an error.
  //   On Opus 5 thinking is ON by default, so a caller wanting it need not pass
  //   `thinking` at all — but thinking tokens and response tokens share ONE max_tokens
  //   budget, so any call site that turns this on must re-check its cap.
  //   Forced tool_choice (which every caller of this wrapper uses) is compatible with
  //   thinking on the first-party API; it is Bedrock that requires thinking disabled
  //   alongside a forced tool, and Summit does not call through Bedrock.
  if (options.thinking !== undefined) {
    params.thinking = options.thinking;
  }
  if (options.output_config !== undefined) {
    params.output_config = options.output_config;
  }

  // AUDIT: opt-in streaming, for ONE reason — the non-streaming ceiling.
  //   The SDK refuses a non-streaming request whose projected duration exceeds its
  //   10-minute default timeout: it throws client-side, before the network call,
  //   when 3600 * max_tokens / 128000 > 600 — i.e. above 21,333 max_tokens
  //   (node_modules/@anthropic-ai/sdk/client.js, _calculateNonstreamingTimeout).
  //   The headless Decomposer shipped at 32000 and therefore NEVER completed a
  //   single call (#256 → fixed 2026-08-12). Streaming has no such guard, so a
  //   caller that genuinely needs a big carve opts in here instead of shrinking it.
  //
  //   The response shape is IDENTICAL either way — finalMessage() returns the same
  //   assembled Message, so every consumer (extractToolInput, the token-usage
  //   wrapper below, stop_reason checks) is untouched. That is what makes this safe
  //   to add to a wrapper with seven other call sites: nobody who doesn't pass
  //   `stream: true` sees any change at all.
  //
  //   AUDIT: this is NOT SSE-to-the-browser. The stream is consumed entirely here
  //   and only the finished message is returned — the caller never sees a chunk.
  //   Forced tool_choice streams fine; the tool_use block is assembled from
  //   input_json_delta events by the SDK, not by us.
  // AUDIT: per-call idle timeout, OPT-IN (2026-09-04). Omitted unless the caller passes
  // options.idleTimeoutMs, so every existing call site is byte-identical and untouched.
  //
  // WHY AN IDLE TIMEOUT AND NOT THE SDK's `timeout` OPTION — this distinction is the
  // whole point, and getting it wrong looks like a fix while changing nothing:
  //   * The SDK's request timeout defaults to 600000ms already
  //     (BaseAnthropic.DEFAULT_TIMEOUT, client.js), so passing 10 minutes passes the
  //     default and does nothing.
  //   * Worse, that timer covers the FETCH ONLY. client.js's fetchWithTimeout arms
  //     setTimeout(abort, ms) and clears it in a `finally` around `await fetch(...)` —
  //     which resolves as soon as RESPONSE HEADERS arrive, before a single byte of the
  //     SSE body. A stream that opens and then stalls mid-body — the 2026-09-04 shape on
  //     project 650df0e5 — is therefore unbounded no matter what `timeout` is set to.
  // So the watchdog has to live on the EVENTS, not on the request: every stream event
  // resets it, and silence for idleTimeoutMs aborts the stream. That converts an
  // indefinite hang into a named, retryable failure.
  //
  // AUDIT: abort() ends the underlying request, so unlike a Promise.race this does not
  // leave a paid Opus call generating in the background while the caller retries on top
  // of it. The rejection surfaces as APIUserAbortError.
  const idleMs = Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
    ? options.idleTimeoutMs
    : null;
  // ==== A TRUNCATED TOOL INPUT MUST BE NAMED, AND MUST STILL BE BILLED (2026-09-22) ====
  //
  // Measured live: a carve that hit max_tokens came back as a RAW V8 SyntaxError
  // ("Expected double-quoted property name in JSON at position 24492") and left no row
  // in token_usage at all, after ~10 minutes of fully-billed Opus 5 streaming.
  //
  // WHY. The SDK re-parses the accumulated tool input on every input_json_delta using
  // partialParse (_vendor/partial-json-parser/parser.js:225), which is literally
  // JSON.parse(generate(unstrip(strip(tokenize(input))))). Its repair heuristic usually
  // closes an open object, but at some truncation points it emits something JSON.parse
  // still rejects -- and then it throws a bare SyntaxError out of finalMessage(). That
  // is UPSTREAM of the recordFromResponse call below, so the spend vanished, and it is
  // upstream of probe-carve.js's stop_reason === 'max_tokens' guard, so the clean
  // 'truncated' reason that guard exists to return was never reached.
  //
  // WHAT THIS DOES, AND DELIBERATELY DOES NOT DO. It still THROWS -- every call site
  // sharing this wrapper keeps the control flow it has today, which is what makes this
  // safe to add here rather than at one call site. It adds exactly two things: a stable
  // `code` so a caller can recognise the failure without string-matching a V8 message
  // that changes between Node versions, and a usage row built from the last snapshot
  // the SDK assembled before it blew up.
  //
  // AUDIT: the snapshot's output_tokens is the last CUMULATIVE count the stream
  // reported, so on a truncation it is at or just under the real figure -- an
  // underestimate at worst, never a phantom charge. Far better than the zero it records
  // today. If the SDK ever renames `currentMessage`, this silently goes back to
  // recording nothing; buildUsageRow's own warn line is what would show it.
  //
  // AUDIT: gated on a JSON SyntaxError specifically. A network error, an abort, or a
  // 429 must keep propagating untouched and unrecorded -- there is no usage to
  // attribute on a call that never completed, and mislabelling one of those as a
  // truncation would send a caller looking at its max_tokens for no reason.
  const awaitFinalMessage = async (activeStream) => {
    try {
      return await activeStream.finalMessage();
    } catch (err) {
      const looksTruncated = err instanceof SyntaxError && /JSON/i.test((err && err.message) || '');
      if (!looksTruncated) throw err;
      const snapshot = activeStream && activeStream.currentMessage;
      try {
        tokenUsage.recordFromResponse(snapshot, {
          endpoint: options.endpoint,
          sessionId: isValidSessionId(options.sessionId) ? options.sessionId : null,
          userId: options.userId || null,
          latencyMs: Date.now() - startedAt,
          fallbackModel: model,
        });
      } catch (recordErr) {
        console.error('[token-usage] truncated-stream capture failed:', recordErr.message);
      }
      console.error(
        `[callModelWithTool] tool input truncated endpoint=${options.endpoint || tool.name}`
        + ` -- the model hit max_tokens (${max_tokens}) and its JSON did not close`,
      );
      const tagged = new Error(
        `output truncated: the tool input JSON did not parse (${err.message})`,
      );
      tagged.code = 'output_truncated';
      tagged.cause = err;
      throw tagged;
    }
  };

  let response;
  if (options.stream === true) {
    const stream = anthropicClient.messages.stream(params);
    if (idleMs) {
      let watchdog = null;
      // Stall forensics (2026-09-11, shared-todo #361). An abort tells you the stream
      // went quiet; it does not tell you WHEN, and "when" is the whole diagnosis — a
      // stream that died at 3 seconds is a broken connection, one that died at 210
      // seconds mid-generation is something else entirely. Counting events and stamping
      // the last one costs two assignments per SSE frame and is the only way the caller
      // can tell those apart after the fact. Callers that pass no onIdleAbort pay for
      // the counters and never read them, which is cheaper than a second code path.
      const streamStartedMs = Date.now();
      let lastEventMs = streamStartedMs;
      let eventCount = 0;
      // THE LONGEST SILENCE THIS CALL SURVIVED. Tracked on every call, not only on an
      // abort, because it is the only thing that can answer "was the window doing any
      // work?" from a run that SUCCEEDED. Without it a green carve is silent about
      // whether it ever came close to the limit, so raising or lowering the window stays
      // guesswork forever: you can only ever learn from failures, and failures of a flaky
      // step are ambiguous. With it, one successful run settles it — max_gap_ms above the
      // old 90s means the old window would have killed this exact call.
      let maxGapMs = 0;
      const disarm = () => { if (watchdog) clearTimeout(watchdog); watchdog = null; };
      const arm = () => {
        disarm();
        watchdog = setTimeout(() => {
          const streamedMs = lastEventMs - streamStartedMs;
          console.error(
            `[callModelWithTool] stream idle >${idleMs}ms endpoint=${options.endpoint || tool.name}`
            + ` after ${streamedMs}ms / ${eventCount} events — aborting`,
          );
          // AUDIT: fault-isolated on purpose. This runs inside a timer with no caller on
          // the stack, so a throwing callback would surface as an unhandled exception in
          // a detached process rather than as a failed carve. Diagnostics may never take
          // the process down, and they may never prevent the abort below.
          if (typeof options.onIdleAbort === 'function') {
            try {
              options.onIdleAbort({ streamedMs, events: eventCount, idleMs });
            } catch (_) { /* diagnostics never break the abort */ }
          }
          try { stream.abort(); } catch (_) { /* already settled */ }
        }, idleMs);
        // Never hold the process open on a watchdog. Same posture as every other timer
        // in this codebase.
        if (typeof watchdog.unref === 'function') watchdog.unref();
      };
      // `streamEvent` fires for every SSE frame, including the periodic pings, so a
      // healthy-but-slow generation keeps re-arming and is never cut short.
      // AUDIT: if the SDK ever stops emitting this event the watchdog fires on every
      // call — which is why it is opt-in and why its failure is retryable rather than
      // fatal. A stream with no emitter (a wrapped or mocked SDK) is skipped.
      if (typeof stream.on === 'function') {
        // Stamp BEFORE re-arming, so lastEventMs is the moment the last frame actually
        // arrived rather than the moment the next window opened. The two differ by
        // microseconds here, but the field is read as "how long did it stream before it
        // went quiet" and that reading has to stay literally true.
        const onStreamEvent = () => {
          const nowMs = Date.now();
          const gap = nowMs - lastEventMs;
          if (gap > maxGapMs) maxGapMs = gap;
          lastEventMs = nowMs;
          eventCount += 1;
          arm();
        };
        arm();
        stream.on('streamEvent', onStreamEvent);
        try {
          response = await awaitFinalMessage(stream);
        } finally {
          disarm();
          // Reported on success AND on failure, and fault-isolated like onIdleAbort:
          // a throwing stats callback must not turn a good carve into a failed one, nor
          // mask the real error on the way out of a failing one.
          if (typeof options.onStreamStats === 'function') {
            try {
              options.onStreamStats({
                maxGapMs,
                events: eventCount,
                streamedMs: lastEventMs - streamStartedMs,
                idleMs,
              });
            } catch (_) { /* diagnostics never change the outcome */ }
          }
        }
      } else {
        response = await awaitFinalMessage(stream);
      }
    } else {
      response = await awaitFinalMessage(stream);
    }
  } else {
    response = await anthropicClient.messages.create(params);
  }

  // AUDIT: fault-isolated and fire-and-forget. recordFromResponse never throws,
  // but the try is belt-and-braces: a telemetry failure must never turn a
  // successful model call into a thrown error for the learner. A failed API
  // call throws above and records nothing — deliberate, since there is no usage
  // to attribute (error-rate tracking is a separate concern, not this table's).
  try {
    tokenUsage.recordFromResponse(response, {
      endpoint: options.endpoint,
      sessionId: isValidSessionId(options.sessionId) ? options.sessionId : null,
      // Migration 100: forwarded for EVERY caller, so a session-less call site
      // (the headless carve) counts against its owner's spend cap. Callers with
      // a session leave it undefined and are attributed through the join.
      userId: options.userId || null,
      latencyMs: Date.now() - startedAt,
      fallbackModel: model,
    });
  } catch (err) {
    console.error('[token-usage] callModelWithTool capture failed:', err.message);
  }

  return response;
}

/**
 * The raw Anthropic SDK client, for the server.js call sites that predate this
 * gateway and call messages.create / pass `client:` themselves.
 *
 * AUDIT: this is the vendor leak named in the header. It returns the CURRENT client
 * at call time (null when no key and no test mock), exactly what those sites read
 * from the old module-level `anthropicClient` variable. New code must not call it.
 */
function legacyRawClient() {
  return anthropicClient;
}

module.exports = {
  // Public API — what Summit areas use.
  streamModel,
  callModelWithTool,
  hasApiKey,
  // The raw streaming request under streamModel (/api/chat reads it until stage 2).
  callModel,
  // Policy constants other code and tests read.
  AGENT_CONFIG,
  CHAT_STREAM_MAX_RETRIES,
  ANTHROPIC_CLIENT_OPTION_KEYS,
  // Legacy + test seams — see the AUDITs on each.
  legacyRawClient,
  __setMockAnthropicClient,
};
