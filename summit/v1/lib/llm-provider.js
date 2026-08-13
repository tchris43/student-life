// ============================================================
// LLM provider shim — Anthropic (default) or a local Ollama
// ============================================================
// Purpose: let Summit run against a local Ollama model for free personal use,
// without any call site knowing which provider is live. Everything below
// translates an ALREADY-BUILT Anthropic request body into Ollama's /api/chat
// shape, and translates Ollama's response back into the Anthropic event shape
// the rest of the codebase consumes.
//
// AUDIT: This module NEVER activates unless LLM_PROVIDER === 'ollama' is set in
// the environment. Render does not set it, so production is untouched by
// construction — the default path calls the Anthropic SDK exactly as before.
//
// AUDIT: The streaming contract this must satisfy is NOT the Anthropic SDK's
// object API. Five call sites (server.js:3306, lib/probe-chat.js:244,
// lib/curriculum-designer.js:450, lib/fluency-drill.js:438, and the mock at
// server.js:827) all do `stream.toReadableStream().getReader()` and JSON.parse
// each chunk. So the contract is: return an object with toReadableStream(),
// whose chunks are JSON-stringified Anthropic event objects. Matching the
// server.js mock exactly is the safest spec — it is the shape already proven
// against those readers.
//
// AUDIT: Anthropic-only request fields are DROPPED, not translated, because
// Ollama has no equivalent: cache_control (prompt caching), thinking (adaptive
// reasoning), output_config (the effort knob). Dropping them costs speed and
// money-that-you-are-not-spending-anyway; it does not change semantics. Sending
// them through would make Ollama 400.

const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

// AUDIT: num_ctx is the single most dangerous Ollama default in this whole
// integration. Ollama defaults to a small context window (2k-4k depending on
// build) and SILENTLY TRUNCATES from the front rather than erroring. Summit
// sessions carry the entire prior transcript on every turn — a 68-turn session
// measured ~300k cumulative input tokens (session 192b8ff9, 2026-07-29). With a
// default window the model would quietly forget the gameplan and the early
// transcript, and the failure would look like "the local model is dumb" rather
// than "the request was cut in half". We set it explicitly and high; it is
// still a real ceiling, just a visible one.
const OLLAMA_NUM_CTX = Number(process.env.OLLAMA_NUM_CTX || 32768);

const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3:8b';

function isOllama() {
  return process.env.LLM_PROVIDER === 'ollama';
}

// Provider label written to messages.provider so a transcript is always
// traceable to what produced it. Anthropic turns stay NULL — that keeps every
// pre-existing row correct without a backfill, and makes "NULL means Claude"
// the same statement before and after this migration.
function providerTag() {
  return isOllama() ? 'ollama' : null;
}

// ------------------------------------------------------------
// Request translation: Anthropic body -> Ollama /api/chat body
// ------------------------------------------------------------
// AUDIT: Anthropic takes `system` as a separate top-level field (here always an
// array of text blocks with cache_control attached). Ollama has no system field
// — it expects a system-role message at the head of `messages`. Flattening the
// blocks with \n\n preserves ordering; the cache_control keys are simply not
// copied.
function toOllamaRequest(body) {
  const systemText = Array.isArray(body.system)
    ? body.system.map((b) => (typeof b === 'string' ? b : b.text)).join('\n\n')
    : (body.system || '');

  const messages = [];
  if (systemText) messages.push({ role: 'system', content: systemText });

  for (const m of body.messages || []) {
    // AUDIT: Anthropic message content may be a string OR an array of blocks
    // (text / tool_use / tool_result). Ollama wants a plain string. We keep only
    // text blocks and drop the rest. This is lossy for a transcript that
    // contains tool_result blocks — acceptable here because the local path is
    // the A1/A3 conversational loop, where content is text. If a future caller
    // sends tool_result history through this shim, the tool output vanishes
    // silently, so revisit before pointing the Probe funnel at Ollama.
    const content = typeof m.content === 'string'
      ? m.content
      : (m.content || [])
          .filter((b) => b && b.type === 'text')
          .map((b) => b.text)
          .join('\n');
    messages.push({ role: m.role, content });
  }

  const req = {
    model: process.env.OLLAMA_MODEL || OLLAMA_MODEL,
    messages,
    stream: !!body.stream,
    options: {
      num_ctx: OLLAMA_NUM_CTX,
      // AUDIT: num_predict is Ollama's max_tokens. -1 means "no limit", which
      // would let a rambling local model run until the context fills. Mirror the
      // Anthropic cap so the two providers truncate at the same place.
      num_predict: body.max_tokens ?? 4096,
    },
  };
  if (body.temperature !== undefined) req.options.temperature = body.temperature;

  // AUDIT: Anthropic tools are {name, description, input_schema}; Ollama wraps
  // them as {type:'function', function:{name, description, parameters}}. Note
  // Ollama has NO tool_choice equivalent — a forced tool call (tool_choice on
  // the A2 synthesis path) CANNOT be enforced here, the model may just decline.
  // Callers that depend on a forced call must handle a missing tool_use; A2's
  // Ajv-validate-and-retry path (server.js:961) already does.
  if (Array.isArray(body.tools) && body.tools.length) {
    req.tools = body.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.input_schema,
      },
    }));
  }
  return req;
}

async function postOllama(body) {
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Ollama ${res.status}: ${detail.slice(0, 400)}`);
  }
  return res;
}

// ------------------------------------------------------------
// Streaming: Ollama NDJSON -> Anthropic event objects
// ------------------------------------------------------------
// AUDIT: Ollama streams newline-delimited JSON, one object per chunk, and a
// chunk can arrive split across TCP reads — so we buffer and only parse on a
// complete line. Parsing per-read without buffering is the classic bug here and
// produces intermittent JSON.parse crashes under load.
async function streamOllamaAsAnthropic(ollamaBody, controller, enc) {
  const res = await postOllama(ollamaBody);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let sawToolCall = false;
  let emittedTextStart = false;

  const emit = (e) => controller.enqueue(enc.encode(JSON.stringify(e)));

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });

    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;

      let chunk;
      try {
        chunk = JSON.parse(line);
      } catch {
        // AUDIT: Skip an unparseable line rather than killing the stream. A
        // malformed chunk loses one token; a throw loses the learner's turn.
        continue;
      }

      const msg = chunk.message || {};

      if (msg.content) {
        if (!emittedTextStart) {
          emit({ type: 'content_block_start', content_block: { type: 'text' } });
          emittedTextStart = true;
        }
        emit({ type: 'content_block_delta', delta: { type: 'text_delta', text: msg.content } });
      }

      // AUDIT: Ollama delivers tool calls whole (arguments already a parsed
      // object), not as streamed JSON deltas the way Anthropic does. We re-emit
      // them in Anthropic's three-event shape — start / input_json_delta with
      // the full stringified args / stop — so the existing tool-detection
      // readers need no special case for the local provider.
      for (const call of msg.tool_calls || []) {
        sawToolCall = true;
        const fn = call.function || {};
        emit({ type: 'content_block_start', content_block: { type: 'tool_use', name: fn.name } });
        emit({
          type: 'content_block_delta',
          delta: { type: 'input_json_delta', partial_json: JSON.stringify(fn.arguments ?? {}) },
        });
        emit({ type: 'content_block_stop' });
      }

      if (chunk.done) {
        if (emittedTextStart) emit({ type: 'content_block_stop' });
        emit({
          type: 'message_delta',
          delta: { stop_reason: sawToolCall ? 'tool_use' : 'end_turn' },
          // AUDIT: Ollama reports prompt_eval_count / eval_count instead of
          // Anthropic's input_tokens / output_tokens. Mapped so token_usage
          // rows stay populated (and so a local session is visible as costing
          // zero dollars rather than as missing data).
          usage: {
            input_tokens: chunk.prompt_eval_count || 0,
            output_tokens: chunk.eval_count || 0,
          },
        });
      }
    }
  }
  controller.close();
}

// Anthropic-SDK-shaped stream object: the only method any consumer calls.
function ollamaStream(anthropicBody) {
  const ollamaBody = toOllamaRequest(anthropicBody);
  return {
    toReadableStream() {
      const enc = new TextEncoder();
      return new ReadableStream({
        start(controller) {
          streamOllamaAsAnthropic(ollamaBody, controller, enc).catch((err) => {
            controller.error(err);
          });
        },
      });
    },
  };
}

// ------------------------------------------------------------
// Non-streaming: Ollama response -> Anthropic message object
// ------------------------------------------------------------
// AUDIT: Shape must match what callModelWithTool's callers read — a message
// object with a `content` array of blocks and a `usage` object. The mock at
// server.js:1113 is the reference shape.
async function ollamaMessage(anthropicBody) {
  const res = await postOllama({ ...toOllamaRequest(anthropicBody), stream: false });
  const data = await res.json();
  const msg = data.message || {};
  const content = [];

  if (msg.content) content.push({ type: 'text', text: msg.content });
  for (const call of msg.tool_calls || []) {
    const fn = call.function || {};
    content.push({
      type: 'tool_use',
      id: `ollama_tool_${content.length}`,
      name: fn.name,
      // AUDIT: Ollama returns arguments as an object already. Anthropic's
      // `input` is likewise an object, so no parse step — but a model that
      // returns a JSON *string* here would break downstream Ajv validation, so
      // normalize defensively.
      input: typeof fn.arguments === 'string'
        ? JSON.parse(fn.arguments)
        : (fn.arguments ?? {}),
    });
  }

  return {
    id: data.id || 'ollama_msg',
    type: 'message',
    role: 'assistant',
    model: data.model || OLLAMA_MODEL,
    stop_reason: (msg.tool_calls || []).length ? 'tool_use' : 'end_turn',
    content,
    usage: {
      input_tokens: data.prompt_eval_count || 0,
      output_tokens: data.eval_count || 0,
    },
  };
}

// ------------------------------------------------------------
// Drop-in replacement for the Anthropic SDK client
// ------------------------------------------------------------
// AUDIT: This is the SINGLE seam for the whole integration. Routing at the
// client — rather than branching inside callModel / callModelWithTool — covers
// every direct `anthropicClient.messages.create` call site at once (scoring,
// session summary, continuation summary, score-test) AND any call site added
// later, which cannot forget to opt in. The alternative, a branch per call
// site, is four edits today and a silent Anthropic charge the next time someone
// adds a fifth.
//
// AUDIT: Only the two methods this codebase actually uses are implemented:
// messages.create (streaming and not) and messages.stream (whose only consumer
// calls .finalMessage()). Anything else throws loudly rather than returning
// undefined — a missing method must not look like an empty model response.
function ollamaClient() {
  return {
    messages: {
      create(body) {
        // Mirrors the SDK: stream:true yields a stream object, otherwise a
        // resolved Message. Callers already branch on which they asked for.
        return body && body.stream ? ollamaStream(body) : ollamaMessage(body);
      },
      stream(body) {
        // AUDIT: The SDK's .stream() returns a rich object; the one consumer
        // here (callModelWithTool's big-max_tokens path) only ever awaits
        // .finalMessage(). Ollama has no equivalent timeout heuristic to dodge,
        // so we just resolve the assembled message.
        return {
          finalMessage: () => ollamaMessage({ ...body, stream: false }),
        };
      },
    },
  };
}

module.exports = {
  isOllama,
  providerTag,
  ollamaStream,
  ollamaMessage,
  ollamaClient,
  toOllamaRequest, // exported for unit tests
  OLLAMA_MODEL,
};
