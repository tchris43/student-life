// =====================================================================
// model-stream.js — THE border between Summit and Anthropic's stream format.
// =====================================================================
//
// IN ONE LINE: hand this the SDK's streaming response, get back a TURN whose
// `read()` yields Summit's own events — never Anthropic's.
//
// WHY THIS EXISTS. Until 2026-09-26 every streaming consumer (probe-chat,
// probe-v2, fluency-drill, curriculum-designer, probe-design-chat, /api/chat)
// unwrapped the SDK object itself and decoded Anthropic's event types itself:
// toReadableStream(), getReader(), TextDecoder, JSON.parse, content_block_start,
// input_json_delta, message_delta. So Anthropic's wire format was spread across
// six files. On 2026-09-22 Sentry's tracing integration swapped the SDK object
// for one without toReadableStream() and every streaming turn in the product died
// (risk register L19). Now exactly one file knows that format: this one.
//
// THE EVENTS (Taylor's rulings #56–#57, rulings ledger):
//   { type: 'text', text }                 one per text delta, in order
//   { type: 'thinking', text }             native extended thinking — never show it
//   { type: 'tool', id, name, input }      ONCE per tool call, when its block ENDS,
//                                          input already assembled and parsed
//        + error: 'unparseable'  the block closed but its JSON did not parse
//                                (input is null)
//        + error: 'incomplete'   the stream ENDED before the block closed
//                                (input is null) — see the AUDIT at finish()
//   { type: 'done', stopReason, usage }    last event; read() returns null after it
//
// ALSO ON THE TURN (read at any time, including after a throw):
//   turn.usage           { model, inputTokens, outputTokens, cacheCreationInputTokens,
//                          cacheReadInputTokens } — null fields until Anthropic reports
//                          them. Readable after a mid-stream throw, because Anthropic
//                          bills what it already generated.
//   turn.firstContentAt  ms timestamp of the first CONTENT-BEARING delta (text or
//                        tool JSON, never thinking), or null. Consumers turn it into
//                        ttft_ms (migration 067).
//   turn.stats           { events, maxGapMs, streamedMs, idleFired, aborted,
//                          thinkingBlocks, startOutputTokens } — the watchdog's
//                        numbers; `aborted` = the border cancelled the request itself
//                        (stall or bad frame): write NO cost row. thinkingBlocks =
//                        thinking blocks STARTED (even ones that streamed no text);
//                        startOutputTokens = message_start's early output count, the
//                        fallback when message_delta never arrives. Both added
//                        2026-10-06 so /api/chat keeps its empty-turn forensics and
//                        its output-token fallback behind the border (ruling #122).
//
// IDLE WATCHDOG (ruling #58): openTurn(sdkStream, { idleMs }). Re-armed on every raw
// frame that arrives — NOT on every Summit event, because a forced-tool carve streams
// minutes of tool JSON that surfaces as ONE event at the end.
// =====================================================================
'use strict';

const NO_READABLE_STREAM =
  'Anthropic stream has no toReadableStream() — something is wrapping the SDK';

// -----------------------------------------------------------------------------
// StreamIdleTimeoutError — the stream went quiet and the border gave up.
// -----------------------------------------------------------------------------
// A named class, not a bare Error: an aborted SDK stream ends CLEANLY (the SDK's
// iterator swallows its own abort — core/streaming.js: "If the user calls
// stream.controller.abort(), we should exit without throwing"), so without this
// throw a stall would read as a short answer with a half-assembled tool input.
// Carries the diagnostics a stall needs to be read correctly in the logs.
class StreamIdleTimeoutError extends Error {
  constructor({ idleMs, streamedMs, events, maxGapMs }) {
    super(`stream idle >${idleMs}ms after ${streamedMs}ms / ${events} events`);
    this.name = 'StreamIdleTimeoutError';
    this.idleMs = idleMs;
    this.streamedMs = streamedMs;
    this.events = events;
    this.maxGapMs = maxGapMs;
  }
}

// Anthropic event and delta types this border reads or deliberately ignores. Anything
// else is logged ONCE per type per turn and otherwise ignored — a new event type from
// Anthropic must never kill a learner's turn, but it must never be silent either.
const KNOWN_EVENTS = new Set([
  'message_start', 'message_delta', 'message_stop',
  'content_block_start', 'content_block_delta', 'content_block_stop', 'ping',
]);
const KNOWN_BLOCKS = new Set(['text', 'thinking', 'tool_use']);
const KNOWN_DELTAS = new Set(['text_delta', 'thinking_delta', 'input_json_delta', 'signature_delta']);

/**
 * Open one model turn over the SDK's streaming response.
 * @param {object} sdkStream  what messages.create({ stream: true }) resolved to
 * @param {{ idleMs?: number|null, label?: string, skipBadFrames?: boolean }} [options]
 *   skipBadFrames: a frame that is not JSON is SKIPPED (logged once) instead of
 *   failing the turn. /api/chat ONLY — it is what that route always did, kept when it
 *   moved behind the border (2026-10-06). Default false: loud is right everywhere else.
 */
function openTurn(sdkStream, options = {}) {
  // AUDIT: THE BORDER CHECK, on every production call. This is the exact shape L19
  // broke. Failing HERE, with a sentence that names the cause, is the whole point —
  // the old failure was "Cannot read properties of undefined" five frames deep in
  // whichever consumer happened to run first.
  if (!sdkStream || typeof sdkStream.toReadableStream !== 'function') {
    // AUDIT: by now Anthropic has ACCEPTED the request (callModel resolved), so it
    // is generating and billing. Cancel it before throwing — the same posture as the
    // idle abort — so an outage like L19 does not bill every learner retry in full.
    // No turn exists, so no consumer can write a cost row for it (ruled 2026-09-27,
    // same as the idle abort: no row beats a wrong row).
    cancelRequest(sdkStream, options.label, 'wrapped SDK object');
    throw new Error(NO_READABLE_STREAM);
  }
  const idleMs = Number.isFinite(options.idleMs) && options.idleMs > 0 ? options.idleMs : null;
  const label = options.label || 'model-stream';
  const reader = sdkStream.toReadableStream().getReader();
  const decoder = new TextDecoder();

  const ready = [];                // Summit events decoded but not yet handed out
  const openTools = new Map();     // content block index -> { id, name, raw }
  const warned = new Set();        // unknown types already logged this turn
  let stopReason = null;
  let finished = false;            // 'done' queued (or the turn threw)
  let failed = null;               // the error a failed turn keeps re-throwing

  const usage = {
    model: null,
    inputTokens: null,
    outputTokens: null,
    cacheCreationInputTokens: null,
    cacheReadInputTokens: null,
  };
  // `aborted`: the border cancelled this request itself (idle stall, or a frame
  // that was not JSON). Consumers write NO token_usage row for an aborted turn — the
  // output count never arrived, so a row would read as a cheap success.
  const stats = {
    events: 0, maxGapMs: 0, streamedMs: 0, idleFired: false, aborted: false,
    thinkingBlocks: 0, startOutputTokens: null,
  };
  const startedMs = Date.now();
  let lastFrameMs = startedMs;
  let firstContentAt = null;
  const stampContent = () => { if (firstContentAt === null) firstContentAt = Date.now(); };

  function warnOnce(kind) {
    if (warned.has(kind)) return;
    warned.add(kind);
    console.warn(`[model-stream] ignoring unknown Anthropic ${kind} label=${label}`);
  }

  // One raw reader.read(), wrapped in the idle timer when armed. Re-armed per read,
  // never once per turn: an overall deadline would kill a healthy long generation.
  function readFrame() {
    if (!idleMs) return reader.read();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        stats.idleFired = true;
        stats.aborted = true;
        stats.streamedMs = lastFrameMs - startedMs;
        console.error(
          `[model-stream] stream idle >${idleMs}ms label=${label}`
          + ` after ${stats.streamedMs}ms / ${stats.events} events (max_gap=${stats.maxGapMs}ms) — aborting`,
        );
        // AUDIT: cancel the REQUEST, not just our read of it — an abandoned Opus turn
        // otherwise keeps generating (and billing) behind a caller that gave up.
        // Both are attempted: controller.abort() is the SDK's own handle, and
        // reader.cancel() drives the iterator's return(), whose finally aborts too.
        try { if (sdkStream.controller) sdkStream.controller.abort(); } catch (_) { /* settled */ }
        try {
          const c = reader.cancel();
          if (c && typeof c.catch === 'function') c.catch(() => {});
        } catch (_) { /* released */ }
        reject(new StreamIdleTimeoutError({
          idleMs, streamedMs: stats.streamedMs, events: stats.events, maxGapMs: stats.maxGapMs,
        }));
      }, idleMs);
      // Never hold the process open on a watchdog.
      if (typeof timer.unref === 'function') timer.unref();
      reader.read().then(
        (r) => { clearTimeout(timer); resolve(r); },
        (e) => { clearTimeout(timer); reject(e); },
      );
    });
  }

  // Decode one Anthropic event into zero or more Summit events.
  function take(evt) {
    const t = evt && evt.type;
    if (t === 'content_block_delta') {
      const d = evt.delta || {};
      if (d.type === 'text_delta') {
        stampContent();
        ready.push({ type: 'text', text: d.text || '' });
      } else if (d.type === 'thinking_delta') {
        // NOT stamped: thinking never reaches the learner, so it is not when their
        // wait ended.
        ready.push({ type: 'thinking', text: d.thinking || '' });
      } else if (d.type === 'input_json_delta') {
        // Stamped: on a forced-tool turn the tool JSON is the ONLY content there is.
        stampContent();
        const tool = openTools.get(evt.index);
        if (tool) tool.raw += d.partial_json || '';
      } else if (!KNOWN_DELTAS.has(d.type)) {
        warnOnce(`delta type "${d.type}"`);
      }
    } else if (t === 'content_block_start') {
      const b = evt.content_block || {};
      if (b.type === 'tool_use') {
        openTools.set(evt.index, { id: b.id || null, name: b.name || null, raw: '' });
      } else if (b.type === 'thinking') {
        stats.thinkingBlocks += 1;
      } else if (!KNOWN_BLOCKS.has(b.type)) {
        warnOnce(`content block "${b.type}"`);
      }
    } else if (t === 'content_block_stop') {
      const tool = openTools.get(evt.index);
      if (tool) {
        openTools.delete(evt.index);
        ready.push(toolEvent(tool));
      }
    } else if (t === 'message_start') {
      const m = evt.message || {};
      if (m.usage) {
        if (m.model) usage.model = m.model;
        if (m.usage.input_tokens != null) usage.inputTokens = m.usage.input_tokens;
        usage.cacheCreationInputTokens = m.usage.cache_creation_input_tokens || 0;
        usage.cacheReadInputTokens = m.usage.cache_read_input_tokens || 0;
        if (typeof m.usage.output_tokens === 'number') stats.startOutputTokens = m.usage.output_tokens;
      }
    } else if (t === 'message_delta') {
      // AUDIT: stop_reason and output_tokens are read INDEPENDENTLY. Coupling them
      // once wrote 0 output tokens for the most expensive call in the system
      // (curriculum-designer, 2026-08) whenever a usage frame had no stop_reason.
      if (evt.delta && evt.delta.stop_reason) stopReason = evt.delta.stop_reason;
      if (evt.usage && typeof evt.usage.output_tokens === 'number') usage.outputTokens = evt.usage.output_tokens;
    } else if (!KNOWN_EVENTS.has(t)) {
      warnOnce(`event "${t}"`);
    }
  }

  function toolEvent(tool, error = null) {
    if (error) return { type: 'tool', id: tool.id, name: tool.name, input: null, error };
    try {
      // `raw || '{}'`: a tool with no arguments streams an empty string.
      return { type: 'tool', id: tool.id, name: tool.name, input: JSON.parse(tool.raw || '{}') };
    } catch (_) {
      // AUDIT: the raw JSON is NOT logged or carried here. It is model output about
      // the learner's answer, and log lines are forwarded to Sentry.
      return { type: 'tool', id: tool.id, name: tool.name, input: null, error: 'unparseable' };
    }
  }

  function finish() {
    // AUDIT (ruling #57, session-state): a tool block the stream ENDED inside of is
    // still surfaced — once, flagged 'incomplete', input null — rather than dropped.
    // Before the border every consumer counted a tool from the moment its block
    // STARTED, so the Probe ended a scan and the Designer flipped to the Architect on
    // a block cut off by the connection closing. Dropping it here would silently
    // change that; surfacing it flagged lets each consumer keep its own behavior and
    // makes the question visible (it is on Taylor's decision list, 2026-09-26).
    for (const tool of openTools.values()) ready.push(toolEvent(tool, 'incomplete'));
    openTools.clear();
    ready.push({ type: 'done', stopReason, usage: { ...usage } });
    finished = true;
  }

  async function read() {
    if (failed) throw failed;
    while (ready.length === 0) {
      if (finished) return null;
      let frame;
      try {
        frame = await readFrame();
      } catch (err) {
        finished = true;
        failed = err;
        throw err;
      }
      if (frame.done) { finish(); break; }
      // Liveness is stamped on every raw frame, before parsing.
      const nowMs = Date.now();
      const gap = nowMs - lastFrameMs;
      if (gap > stats.maxGapMs) stats.maxGapMs = gap;
      lastFrameMs = nowMs;
      stats.events += 1;
      stats.streamedMs = lastFrameMs - startedMs;
      // AUDIT: SDK 0.80's toReadableStream() frames each event as JSON + '\n', one
      // event per chunk (core/streaming.js). Split on newlines PER CHUNK rather than
      // assuming one event: a future SDK that batches frames keeps working. A partial
      // line carried ACROSS chunks is not reassembled — 0.80 never produces one, and
      // if a later SDK does, the throw below names it instead of dropping text.
      const text = decoder.decode(frame.value, { stream: true });
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        let evt;
        try {
          evt = JSON.parse(line);
        } catch (_) {
          if (options.skipBadFrames === true) {
            // /api/chat's long-standing behavior (see the param doc): skip the frame.
            // AUDIT: a skipped frame can be a silently lost piece of the answer — that
            // is why this is opt-in and logged.
            warnOnce('non-JSON frame (skipped)');
            continue;
          }
          // AUDIT: a frame that is not JSON means the SDK's framing changed. Fail the
          // turn LOUDLY rather than skipping — a skipped frame is a silently lost
          // piece of the answer. The line itself is not echoed (learner content).
          const err = new Error(`model-stream: a stream frame was not JSON (${line.length} chars) — has the SDK's toReadableStream() framing changed?`);
          // Cancel the request before throwing, like the idle abort: nothing will
          // read the rest of this stream, so letting it generate only bills.
          stats.aborted = true;
          cancelRequest(sdkStream, label, 'non-JSON frame');
          try {
            const c = reader.cancel();
            if (c && typeof c.catch === 'function') c.catch(() => {});
          } catch (_) { /* released */ }
          finished = true;
          failed = err;
          throw err;
        }
        take(evt);
      }
    }
    return ready.shift();
  }

  return {
    read,
    get usage() { return { ...usage }; },
    get firstContentAt() { return firstContentAt; },
    get stats() { return { ...stats }; },
  };
}

/**
 * A turn over a fixed list of Summit events — the TEST MOCK's shape (server.js
 * TEST_MOCK_ANTHROPIC). Same interface as openTurn(), no SDK anywhere.
 */
function turnFromEvents(events, { usage = null } = {}) {
  const queue = events.slice();
  const u = usage || { model: null, inputTokens: null, outputTokens: null, cacheCreationInputTokens: null, cacheReadInputTokens: null };
  let firstContentAt = null;
  return {
    async read() {
      const ev = queue.shift();
      if (!ev) return null;
      if (firstContentAt === null && (ev.type === 'text' || ev.type === 'tool')) firstContentAt = Date.now();
      return ev;
    },
    get usage() { return { ...u }; },
    get firstContentAt() { return firstContentAt; },
    get stats() {
      return {
        events: 0, maxGapMs: 0, streamedMs: 0, idleFired: false, aborted: false,
        thinkingBlocks: 0, startOutputTokens: null,
      };
    },
  };
}

/**
 * The entry point consumers are handed: same arguments as server.js callModel, but it
 * resolves to a TURN. `options.idleTimeoutMs` arms the watchdog; `options.endpoint`
 * labels its log line. callModel itself ignores both.
 */
function makeStreamModel(callModel) {
  return async function streamModel(systemPrompt, messages, options = {}) {
    const sdkStream = await callModel(systemPrompt, messages, options);
    return openTurn(sdkStream, { idleMs: options.idleTimeoutMs, label: options.endpoint });
  };
}

/**
 * Cancel an in-flight SDK request through the SDK's own abort handle.
 *
 * AUDIT (2026-09-29 [ASSUMED], coordinator default): a stream object with NO usable
 * `.controller` — e.g. a monitoring wrapper that hides it — cannot be cancelled from
 * here, and the request keeps generating and billing. That is logged LOUDLY, naming
 * the turn, and the caller still throws as before. Never skipped silently.
 */
function cancelRequest(sdkStream, label, why) {
  const ctl = sdkStream && sdkStream.controller;
  if (!ctl || typeof ctl.abort !== 'function') {
    console.error(
      `[model-stream] CANNOT CANCEL the in-flight request (${why}) label=${label || 'model-stream'}`
      + ' — the stream object has no usable .controller; it will keep generating and billing until it ends',
    );
    return false;
  }
  try { ctl.abort(); } catch (_) { /* already settled */ }
  return true;
}

/**
 * Ruling #64 (refines #57): may a tool call that arrived TRUNCATED — the border
 * flagged it 'incomplete' or 'unparseable' — still move session state? Only when the
 * tool takes no arguments, i.e. it is a pure signal like end_probe. Decided from the
 * tool's own input_schema (no required properties), never from a list of names, so a
 * tool that later gains a required field stops advancing on a truncation by itself.
 * A truncated call to any tool whose input carries data must fail the turn visibly.
 */
function takesNoArguments(inputSchema) {
  // FAIL CLOSED (2026-09-29 [ASSUMED], coordinator default for probe-chat, applied
  // here so every consumer shares it): a MISSING schema — a tool whose definition was
  // not wired through — counts as data-carrying, so a truncated call fails the turn
  // rather than slipping through as a "pure signal". Matches fluency-drill's
  // drillToolSchema. Every real tool passes its schema.
  if (!inputSchema || typeof inputSchema !== 'object') return false;
  return !Array.isArray(inputSchema.required) || inputSchema.required.length === 0;
}

module.exports = {
  openTurn,
  takesNoArguments,
  turnFromEvents,
  makeStreamModel,
  StreamIdleTimeoutError,
  NO_READABLE_STREAM,
};
