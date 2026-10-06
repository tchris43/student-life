// ============================================================
// MODULE: Anthropic adapter — SECRET: everything only Anthropic's API knows: the SDK
//   client(s), request body shapes, prompt caching, the temperature allow-list, the
//   forced-tool protocol and its truncation quirk, and the stream format (decoded by
//   lib/model-stream.js).
// PUBLIC INTERFACE — the ADAPTER INTERFACE every vendor implements:
//   NAME, ENABLED                               identity; the gateway refuses an adapter with ENABLED !== true
//   openStream(client, request)                 start a streamed reply → the vendor's stream object
//   openTurn(vendorStream, { idleMs, label, skipBadFrames })   that stream → a Summit TURN
//   callTool(client, request, { meter })        a forced/any tool call → finished Message (Anthropic shape)
//   createMessage(client, body, requestOptions?) one non-streaming request → Message
//   renderPrompt({ systemPrompt, tools })       vendor phrasing hook (identity here, #117)
//   clientForKey(apiKey)                        the client for a school's own key (cached per key)
// Anthropic-only extras: initSummitClient(), summitClient(), ANTHROPIC_CLIENT_OPTION_KEYS,
//   __setSummitClient (tests), __setSchoolClientForTest (tests)
// CALLED BY: lib/ai-gateway.js only (via lib/vendors/index.js)   ASKS: @anthropic-ai/sdk, lib/model-stream.js
// RULES IT ENFORCES:
//   L19 the only runtime file that loads the Anthropic SDK (plus the offline replay worker)
//   #117 one shared prompt — renderPrompt must not change Scott's text for Anthropic
//   no global maxRetries on any client (retry loops multiply it)
// TO CHANGE …:
//   a request field for every streamed call → openStream; for every tool call → callTool
//   a new Anthropic stream event / delta → lib/model-stream.js (the decoder), not here
//   a model that rejects temperature → MODELS_ACCEPTING_TEMPERATURE in callTool
// NOT YET:
//   school clients are cached forever, one per key (fine for a handful of schools)
// ============================================================
// =====================================================================
// vendors/anthropic.js — the Anthropic ADAPTER behind the AI gateway.
// =====================================================================
//
// IN ONE LINE: everything that only Anthropic's API knows — the SDK client, how a
// request body is shaped, the streaming wire format (via lib/model-stream.js, the
// stream border), the forced-tool protocol and its truncation quirk, and the
// sampling rules per model. The gateway (lib/ai-gateway.js) decides WHAT to ask;
// this file decides how to say it to Anthropic.
//
// ITS ANSWERS (the adapter interface every vendor implements — see vendors/index.js):
//   openStream(client, request)          the raw streaming request (the SDK stream)
//   openTurn(sdkStream, { idleMs, label }) that stream as a Summit TURN of events
//   callTool(client, request, hooks)     a forced/any tool call -> the finished Message
//   createMessage(client, body, reqOpts) one non-streaming request -> the Message
//   renderPrompt({ systemPrompt, tools }) vendor phrasing hook — identity here,
//                                        because Summit's prompts are written for
//                                        Claude (ruling #117: one shared prompt)
//
// SUMMIT'S MESSAGE SHAPE IS ANTHROPIC'S. Request bodies and finished Messages use the
// Anthropic Messages format (content blocks, tool_use, stop_reason, usage with
// input_tokens/output_tokens). That is deliberate: every consumer already parses it,
// so another vendor's adapter TRANSLATES into it rather than every consumer learning
// a second shape. Streams are the exception — consumers see Summit events, never
// Anthropic's (lib/model-stream.js).
//
// CLIENTS. `client` is passed in by the gateway, which picks it: Summit's own client
// (summitClient(), built from ANTHROPIC_API_KEY) or a school's (clientForKey()). Each
// answer reads `client.messages` at call time, so a null client fails exactly the
// way the old module-level `anthropicClient.messages.create` did.
//
// HISTORY. Moved VERBATIM out of lib/ai-gateway.js on 2026-10-06 (refactor step 3,
// Design B, ruling #117). The request-building and SDK code below is the code that
// was in callModel / callModelWithTool; comments that say "this wrapper" mean those.
// Pinned before the move by tests/contracts/ai-gateway-border.test.js and
// tests/contracts/legacy-model-sites.test.js, both unchanged after it.
// =====================================================================
'use strict';

const Anthropic = require('@anthropic-ai/sdk').default;
// The ONE place that reads Anthropic's stream format. See lib/model-stream.js.
const modelStream = require('../model-stream.js');

// PUBLIC — adapter identity; ENABLED = true (this adapter is live).
const NAME = 'anthropic';
const ENABLED = true;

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
// reverted: the client is shared, and four of its consumers wrap it in
// their OWN retry loops (A4 scoring 2x, A2 synthesis 2x, the probe Scorer 3x),
// so a global bump MULTIPLIES rather than adds -- 3 x 5 = 15 HTTP attempts on the
// Scorer. Worse, lib/ocr.js calls it once PER PAGE, serially, up to PAGE_CEILING
// = 50 pages, inside a synchronous upload request: at 4 retries a rate-limited
// burst could hold a professor's upload open for roughly six extra minutes where
// it used to fail cleanly. The budget now lives at the ONE call site that needed
// it (the /api/chat stream) -- see CHAT_STREAM_MAX_RETRIES in the gateway.
const ANTHROPIC_CLIENT_OPTIONS = {
  apiKey: process.env.ANTHROPIC_API_KEY,
};
// PUBLIC (tests) — option names only; the options object holds the key and stays private.
const ANTHROPIC_CLIENT_OPTION_KEYS = Object.keys(ANTHROPIC_CLIENT_OPTIONS);

// Summit's own client. Built by the gateway at load (initSummitClient) only when a
// model is available, exactly as before the move.
let summitAnthropicClient = null;
// PUBLIC — initSummitClient(): builds Summit's client from ANTHROPIC_API_KEY. Called once by
//   the gateway at load, only when hasApiKey().
function initSummitClient() {
  summitAnthropicClient = new Anthropic(ANTHROPIC_CLIENT_OPTIONS);
}
// PUBLIC — summitClient() -> the current Summit client, or null (no key, no mock).
//   Read at CALL time by every gateway answer, so a test swap reaches all of them.
function summitClient() {
  return summitAnthropicClient;
}
// Test-only: override Summit's client with a mock. Pass null to clear. Guarded in
// production by assertNoBackdoorsInProduction (server.js), via the gateway's
// __setMockAnthropicClient.
// PUBLIC (tests only) — replace Summit's client; null clears. Reached via the gateway's __setMockAnthropicClient.
function __setSummitClient(mockClient) {
  summitAnthropicClient = mockClient;
}

// A SCHOOL's client, one per key, built on first use and reused (ruling #117: a
// school may run Summit on its own Anthropic account).
//
// AUDIT: SECRET HANDLING. The key lives only inside the SDK client object and as
// this map's key. It is never logged, never returned, never put on an error message
// here. The SDK itself does not echo the key in its error messages (it sends it as
// the x-api-key header). Same client options as Summit's own — in particular NO
// maxRetries, for the same multiply-not-add reason as above.
// AUDIT: unbounded by design — one entry per configured school, a handful. If the
// settings ever hold thousands of keys this wants an LRU.
const schoolClients = new Map();
// PUBLIC — clientForKey(apiKey: string) -> an Anthropic client for that key, built once and reused.
//   DON'T: log the key or the map; never pass Summit's key here.
function clientForKey(apiKey) {
  let client = schoolClients.get(apiKey);
  if (!client) {
    client = new Anthropic({ apiKey });
    schoolClients.set(apiKey, client);
  }
  return client;
}

// Test-only: pre-seed the client a school key resolves to, so tests never build a
// real SDK client. Pass null to remove it.
// PUBLIC (tests only) — pre-seed / remove the client a school key resolves to.
function __setSchoolClientForTest(apiKey, client) {
  if (client === null) schoolClients.delete(apiKey);
  else schoolClients.set(apiKey, client);
}

// ============================================================
// openStream — the raw streaming request (what callModel used to send)
// ============================================================
// `request` = { systemPrompt, messages, model, max_tokens, options } with model and
// max_tokens already resolved by the gateway. Returns the SDK stream.
//
// AUDIT: Uses messages.create({ stream: true }) instead of messages.stream().
// messages.stream() returns a MessageStream with a custom async iterator that
// hangs inside Express 5 route handlers on Node 24. The create() variant
// returns a raw Stream whose toReadableStream() works reliably.
// If Node or the SDK is upgraded, test whether messages.stream() works again.
// PUBLIC (adapter interface) — openStream(client, { systemPrompt, messages, model, max_tokens, options })
//     -> Promise<SDK Stream>  (messages.create({ stream: true }))
//   PROMISES: system prompt + conversation cached (two breakpoints); optional fields
//     (temperature, thinking, tools, tool_choice, output_config) sent ONLY when given;
//     options.maxRetries goes as a REQUEST option, never in the body.
//   ERRORS: SDK errors propagate (status on API errors). A null client throws a TypeError.
/**
 * @param {any} client
 * @param {{ systemPrompt: string, messages: any[], model: string, max_tokens: number, options?: any }} request
 */
function openStream(client, { systemPrompt, messages, model, max_tokens, options = {} }) {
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
  /** @type {any} */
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
  // it. Every other caller sits inside its own retry loop -- the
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
  return client.messages.create(requestBody, requestOptions);
}

// The SDK stream as a Summit TURN — lib/model-stream.js is this adapter's decoder.
// PUBLIC (adapter interface) — openTurn(sdkStream, { idleMs?, label?, skipBadFrames? }) -> Turn
//   Delegates to lib/model-stream.js openTurn; see the Turn shape in lib/ai-gateway.js streamModel.
/**
 * @param {any} sdkStream
 * @param {{ idleMs?: number|null, label?: string, skipBadFrames?: boolean }} [opts]
 */
function openTurn(sdkStream, { idleMs, label, skipBadFrames } = {}) {
  return modelStream.openTurn(sdkStream, { idleMs, label, skipBadFrames });
}

// ============================================================
// callTool — the forced / any tool call (what callModelWithTool used to send)
// ============================================================
// `request` = { systemPrompt, messages, toolList, model, max_tokens, temperature,
// options } with model / max_tokens / temperature resolved by the gateway.
// `hooks.meter(responseOrSnapshot, { latencyMs, truncated })` is the gateway's usage
// meter — fault-isolated by the gateway, called exactly where the wrapper used to
// record. Returns the finished Message.
// PUBLIC (adapter interface) — callTool(client, { systemPrompt, messages, toolList, model,
//     max_tokens, temperature, options }, { meter }) -> Promise<Message>
//   PROMISES: one tool → tool_choice forced; several → 'any'. temperature only for models on
//     the allow-list. options.stream → messages.stream().finalMessage() with an optional
//     idle watchdog (options.idleTimeoutMs; onIdleAbort / onStreamStats diagnostics).
//   SIDE EFFECTS: calls meter(response, { latencyMs, truncated:false }) once on success, and
//     meter(snapshot, { truncated:true }) before throwing on a truncated tool input.
//   ERRORS: SDK errors propagate; truncation throws code 'output_truncated' (cause = the
//     SyntaxError); an idle abort surfaces as the SDK's abort error.
/**
 * @param {any} client
 * @param {{ systemPrompt: string, messages: any[], toolList: any[], model: string, max_tokens: number, temperature?: number, options?: any }} request
 * @param {{ meter: (response: any, info: { latencyMs: number, truncated: boolean }) => void }} hooks
 */
async function callTool(client, { systemPrompt, messages, toolList, model, max_tokens, temperature, options = {} }, { meter }) {
  const tool = toolList[0];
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

  // AUDIT: the timer wraps ONLY the network call. It is started after model
  // resolution so config work doesn't inflate the measurement.
  const startedAt = Date.now();
  /** @type {any} */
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
  // is UPSTREAM of the meter call below, so the spend vanished, and it is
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
      meter(snapshot, { latencyMs: Date.now() - startedAt, truncated: true });
      console.error(
        `[callModelWithTool] tool input truncated endpoint=${options.endpoint || tool.name}`
        + ` -- the model hit max_tokens (${max_tokens}) and its JSON did not close`,
      );
      const tagged = new Error(
        `output truncated: the tool input JSON did not parse (${err.message})`,
      );
      // @ts-ignore — a stable, documented code on a plain Error
      tagged.code = 'output_truncated';
      tagged.cause = err;
      throw tagged;
    }
  };

  let response;
  if (options.stream === true) {
    const stream = client.messages.stream(params);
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
    response = await client.messages.create(params);
  }

  meter(response, { latencyMs: Date.now() - startedAt, truncated: false });
  return response;
}

// ============================================================
// createMessage — one non-streaming request, body as built by the caller
// ============================================================
// The door for the call sites that build their own Anthropic-format body (A4
// scoring, admin score-test, the two summaries, the OCR page read). Sends exactly
// that body: ONE argument unless the caller passes request options, so the request
// is byte-identical to the `client.messages.create(body)` those sites used to make.
// PUBLIC (adapter interface) — createMessage(client, body, requestOptions?) -> Promise<Message>
//   PROMISES: client.messages.create(body) with ONE argument unless requestOptions is given.
function createMessage(client, body, requestOptions) {
  if (requestOptions === undefined) return client.messages.create(body);
  return client.messages.create(body, requestOptions);
}

// ============================================================
// renderPrompt — the vendor-phrasing hook (ruling #117)
// ============================================================
// Summit keeps ONE prompt per agent, the one Scott edits. An adapter may rewrite how
// that prompt and its private signals (the Prober's <mark> channel, the end_probe /
// end_intake / end_loop tools) are expressed for its vendor. Summit's prompts are
// written for Claude, so the Anthropic adapter returns them untouched — this is the
// identity, and must stay byte-identical.
// PUBLIC (adapter interface) — renderPrompt({ systemPrompt, tools }) -> { systemPrompt, tools }
//   PROMISES: identity for Anthropic (Summit's prompts are written for Claude).
function renderPrompt({ systemPrompt, tools }) {
  return { systemPrompt, tools };
}

module.exports = {
  NAME,
  ENABLED,
  // the adapter interface
  openStream,
  openTurn,
  callTool,
  createMessage,
  renderPrompt,
  // clients
  initSummitClient,
  summitClient,
  clientForKey,
  ANTHROPIC_CLIENT_OPTION_KEYS,
  __setSummitClient,
  __setSchoolClientForTest,
};
