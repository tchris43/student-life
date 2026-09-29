// Shared doubles for the model-stream contract tests.
//
// THE ONE RULE THESE FOLLOW: the stream a test feeds in is built by the REAL
// Anthropic SDK (`Stream.fromSSEResponse`, @anthropic-ai/sdk 0.80.0) over real
// server-sent-event text. Nothing here hand-writes what `toReadableStream()` emits
// or what the async iterator yields — the SDK does that, exactly as in production.
// A hand-rolled fake only encodes what we believed the SDK does, and that belief is
// what L19 (2026-09-22) proved wrong.
//
// The SSE text itself is either the RECORDED real response
// (tests/fixtures/anthropic-stream-text-and-tool.sse, one Haiku 4.5 call made
// 2026-09-26) or built by `sseOf()` in the same shape as that recording: `index` on
// every block event, a tool_use start carrying `id` and `input: {}`, a first
// input_json_delta with partial_json "", a ping after the first block start, and
// usage on both message_start and message_delta.
//
// WHAT THE REAL THING COULD SEND THAT THESE DO NOT (honest floor): real network
// framing splits SSE text across TCP reads at arbitrary byte offsets (the SDK's line
// decoder reassembles it, so consumers never see that), `thinking` blocks with
// signature deltas (built here by `sseOf`, but never recorded), server-side tool
// blocks, and `stop_reason: "pause_turn"` / `"refusal"`.
'use strict';

const fs = require('fs');
const path = require('path');
const { Stream } = require('@anthropic-ai/sdk/core/streaming');

const FIXTURE_PATH = path.join(__dirname, '..', '..', 'fixtures', 'anthropic-stream-text-and-tool.sse');

/** The recorded real response, byte for byte. */
function recordedSse() {
  return fs.readFileSync(FIXTURE_PATH, 'utf8');
}

/** Serialise event objects as SSE text, the way Anthropic's server frames them. */
function sseOf(events) {
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

const PING = { type: 'ping' };

/**
 * Build a realistic event list for one turn.
 *   text:     array of text chunks (a text block), or null
 *   thinking: array of thinking chunks, emitted as block 0 before anything else
 *   tools:    [{ name, id?, json: [chunks], stop?: false }]  stop:false = the block
 *             never receives content_block_stop (a stream that ended mid-tool)
 *   stop:     stop_reason on message_delta (null = omit message_delta entirely)
 *   usage:    { input, output, cacheCreate, cacheRead, model }
 *   endEarly: true = no message_delta / message_stop (the body just ends)
 */
function turnEvents({ text = null, thinking = null, tools = [], stop = 'end_turn', usage = {}, endEarly = false } = {}) {
  const model = usage.model || 'claude-haiku-4-5-20251001';
  const events = [{
    type: 'message_start',
    message: {
      model, id: 'msg_test', type: 'message', role: 'assistant', content: [],
      stop_reason: null, stop_sequence: null,
      usage: {
        input_tokens: usage.input ?? 604,
        cache_creation_input_tokens: usage.cacheCreate ?? 0,
        cache_read_input_tokens: usage.cacheRead ?? 0,
        output_tokens: 1,
      },
    },
  }];
  let index = 0;
  let pinged = false;
  const ping = () => { if (!pinged) { events.push(PING); pinged = true; } };
  if (thinking) {
    events.push({ type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } });
    ping();
    for (const t of thinking) events.push({ type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: t } });
    events.push({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: 'sig' } });
    events.push({ type: 'content_block_stop', index });
    index += 1;
  }
  if (text) {
    events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
    ping();
    for (const t of text) events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: t } });
    events.push({ type: 'content_block_stop', index });
    index += 1;
  }
  for (const tool of tools) {
    events.push({
      type: 'content_block_start', index,
      content_block: { type: 'tool_use', id: tool.id || `toolu_${tool.name}_${index}`, name: tool.name, input: {} },
    });
    ping();
    events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: '' } });
    for (const j of (tool.json || [])) events.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: j } });
    if (tool.stop === false) return events; // the body ends mid-tool
    events.push({ type: 'content_block_stop', index });
    index += 1;
  }
  if (endEarly) return events;
  if (stop !== null) {
    events.push({
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null },
      usage: { output_tokens: usage.output ?? 81 },
    });
  }
  events.push({ type: 'message_stop' });
  return events;
}

/** An SSE `error` frame — what Anthropic sends when it fails mid-stream. */
function errorFrame(type = 'overloaded_error', message = 'Overloaded') {
  return `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type, message } })}\n\n`;
}

/**
 * A REAL SDK Stream over the given SSE text (or event list).
 *   stall: true = deliver the text, then never close the body (a model gone quiet).
 * The body honours the abort signal the way fetch does: aborting errors it with an
 * AbortError, which the SDK's iterator swallows and turns into a clean end.
 */
function sdkStream(input, { stall = false } = {}) {
  const text = typeof input === 'string' ? input : sseOf(input);
  const controller = new AbortController();
  let bodyCtrl = null;
  const body = new ReadableStream({
    start(c) {
      bodyCtrl = c;
      c.enqueue(new TextEncoder().encode(text));
      if (!stall) c.close();
    },
  });
  controller.signal.addEventListener('abort', () => {
    try { bodyCtrl.error(new DOMException('This operation was aborted', 'AbortError')); } catch (_) { /* closed */ }
  });
  const stream = Stream.fromSSEResponse(new Response(body), controller);
  // Test-only probe, not part of the SDK surface.
  Object.defineProperty(stream, 'wasAborted', { value: () => controller.signal.aborted });
  return stream;
}

/**
 * The `streamModel` a consumer is given in production, built from a fake callModel.
 * Required LAZILY so the pinned tests can run against code that predates the border
 * (commit 2 pins behavior before lib/model-stream.js exists; before the migration
 * nothing calls this).
 */
function streamModelFrom(callModel) {
  return (...args) => require('../../../lib/model-stream.js').makeStreamModel(callModel)(...args);
}

/** A `res` double that records every SSE payload written to it. */
function makeRes() {
  const res = {
    sse: [],
    statusCode: null,
    body: null,
    ended: false,
    writableEnded: false,
    writeHead(code) { res.statusCode = code; return res; },
    setHeader() {},
    flushHeaders() {},
    write(chunk) {
      const m = /^data: ([\s\S]*)\n\n$/.exec(String(chunk));
      if (m) { try { res.sse.push(JSON.parse(m[1])); } catch (_) { /* non-JSON frame */ } }
      return true;
    },
    end() { res.ended = true; res.writableEnded = true; return res; },
    status(c) { res.statusCode = c; return res; },
    json(b) { res.body = b; return res; },
    on() { return res; },
  };
  return res;
}

/** Concatenated text of every SSE frame of the given type (default 'token'). */
function tokensOf(res, type = 'token', field = 'content') {
  return res.sse.filter((e) => e.type === type).map((e) => e[field]).join('');
}

/**
 * Capture token_usage writes. Every consumer calls tokenUsage.recordTokenUsage
 * through the module object, so swapping the property intercepts all of them.
 */
function captureTokenUsage() {
  const tokenUsage = require('../../../token-usage.js');
  const original = tokenUsage.recordTokenUsage;
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
  return { rows, restore: () => { tokenUsage.recordTokenUsage = original; } };
}

/** Silence console for a noisy call, keeping what was logged for assertions. */
async function quietly(fn) {
  const logged = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...a) => logged.push(['log', a.join(' ')]);
  console.warn = (...a) => logged.push(['warn', a.join(' ')]);
  console.error = (...a) => logged.push(['error', a.join(' ')]);
  try { return { value: await fn(), logged }; } finally { Object.assign(console, orig); }
}

module.exports = {
  recordedSse, sseOf, turnEvents, errorFrame, sdkStream, streamModelFrom,
  makeRes, tokensOf, captureTokenUsage, quietly,
};
