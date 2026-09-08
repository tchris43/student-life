// Contract test for callModelWithTool's opt-in streaming branch (server.js).
//
// WHY THIS EXISTS: the Anthropic SDK refuses a NON-streaming request whose projected
// duration exceeds its 10-minute default timeout — it throws client-side, before any
// network call, when 3600 * max_tokens / 128000 > 600 (i.e. above 21,333 max_tokens;
// node_modules/@anthropic-ai/sdk/client.js, _calculateNonstreamingTimeout). The
// headless Decomposer shipped at 32000 without streaming and therefore never completed
// a single call for two weeks, reporting only the generic reason 'model_failed'
// (#256 → fixed 2026-08-12). Streaming is the escape hatch, and it is only useful if
// three things hold, which is exactly what this file pins:
//
//   1. `stream: true` actually routes to messages.stream — not messages.create.
//   2. The default (no flag) still routes to messages.create — seven other call sites
//      share this wrapper and must not silently change transport.
//   3. The streamed result is the SAME assembled Message shape, so extractToolInput,
//      the token-usage wrapper, and stop_reason checks are untouched.
//
// These are all mock-level assertions on purpose: they verify the WIRING. They cannot
// prove the live API accepts a forced tool_choice over a stream — that is the
// manual/live tier, and the honest floor here.
//
// Run: node --test tests/unit/call-model-with-tool-streaming.test.js
'use strict';

// Must be cleared BEFORE the call: callModelWithTool short-circuits to a canned mock
// response when this is set, which would bypass the real-API branch under test.
// (The deploy gate sets it process-wide — see tests/run-gate.js.)
delete process.env.TEST_MOCK_ANTHROPIC;

const test = require('node:test');
const assert = require('node:assert/strict');

const server = require('../../server.js');
const { callModelWithTool, __setMockAnthropicClient } = server;

const TOOL = { name: 'decompose_source', description: 'test', input_schema: { type: 'object' } };

// An Anthropic-shaped assembled message — what BOTH transports return.
function finishedMessage() {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-4-5',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 'toolu_test', name: TOOL.name, input: { ok: true } }],
    usage: { input_tokens: 10, output_tokens: 20 },
  };
}

// Records which transport was used. `stream()` returns the SDK's shape: an object with
// finalMessage(), NOT a promise for the message itself.
function makeMockClient(seen) {
  return {
    messages: {
      async create(params) {
        seen.push({ via: 'create', params });
        return finishedMessage();
      },
      stream(params) {
        seen.push({ via: 'stream', params });
        return { finalMessage: async () => finishedMessage() };
      },
    },
  };
}

test('stream: true routes to messages.stream and returns the assembled message', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    const response = await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      stream: true,
      max_tokens: 64000,
      endpoint: 'decompose-runner',
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].via, 'stream');
    // The whole point: the caller gets a finished Message, never a stream handle.
    assert.equal(response.stop_reason, 'tool_use');
    assert.equal(response.content[0].type, 'tool_use');
    assert.deepEqual(response.content[0].input, { ok: true });
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if someone makes streaming the default. Seven other call sites share this
// wrapper; flipping their transport is a change none of them asked for.
test('no stream flag keeps the non-streaming transport (every other call site)', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      max_tokens: 8192,
      endpoint: 'synthesis',
    });
    assert.equal(seen[0].via, 'create');
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if the streaming branch drops the forced tool_choice or the tool list —
// without tool_choice the model may answer in prose and extractToolInput returns null,
// which the runner reports as 'no_tool_call' rather than anything diagnosable.
test('the streaming branch still forces the tool', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      stream: true,
      max_tokens: 64000,
    });
    const { params } = seen[0];
    assert.deepEqual(params.tool_choice, { type: 'tool', name: TOOL.name });
    assert.equal(params.tools.length, 1);
    assert.equal(params.tools[0].name, TOOL.name);
    assert.equal(params.max_tokens, 64000);
    // `stream` is our own option, not an SDK param — messages.stream() sets the wire
    // flag itself. Passing it through would be harmless but is not the contract.
    assert.equal(params.stream, undefined);
  } finally {
    __setMockAnthropicClient(null);
  }
});

// ---------------------------------------------------------------------------
// Sampling-parameter gate (2026-08-13, added when the Master Decomposer moved to
// Opus 5). `temperature` is REMOVED from the API on Opus 4.7 and everything after
// it — sending it is a hard 400, not a warning. This wrapper attached
// AGENT_CONFIG.synthesis.temperature unconditionally, so the model swap would have
// broken the carve on its first call.
//
// Both directions are pinned because both regress silently in one direction and
// loudly in the other, and the quiet one is the expensive one:
//   - Sending temperature to a new model  → 400 on every call (loud, but total).
//   - Dropping it for a 4.6-family model  → structured output gets less
//     reproducible with nothing in the logs to say why.
//
// HONEST FLOOR: these are mock-level assertions on the request body. They prove
// which params we build, not that the live API accepts or rejects them.

// CE: fails if anyone re-adds an unconditional `temperature` to the params object.
test('temperature is omitted for models that reject sampling params', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      model: 'claude-opus-5',
      stream: true,
      max_tokens: 128000,
    });
    assert.equal(seen[0].params.temperature, undefined);
    assert.equal(seen[0].params.model, 'claude-opus-5');
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if the allow-list regex is tightened so far that the 4.6-family call
// sites (A2 synthesis on claude-haiku-4-5, and the process.env.MODEL default) stop
// receiving the low temperature they rely on for reproducible structured output.
test('temperature is still sent for the 4.6-family models', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    for (const model of ['claude-haiku-4-5', 'claude-sonnet-4-6', 'claude-opus-4-6']) {
      await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, { model });
    }
    for (const call of seen) {
      assert.equal(typeof call.params.temperature, 'number', `${call.params.model} lost temperature`);
    }
  } finally {
    __setMockAnthropicClient(null);
  }
});

// CE: fails if thinking/output_config stop being opt-in — a default-on `thinking`
// would change the request for all seven existing call sites, and on a model where
// thinking shares the max_tokens budget that silently truncates their output.
test('thinking and output_config stay opt-in', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {});
    assert.equal(seen[0].params.thinking, undefined);
    assert.equal(seen[0].params.output_config, undefined);

    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      output_config: { effort: 'medium' },
    });
    assert.deepEqual(seen[1].params.output_config, { effort: 'medium' });
    assert.equal(seen[1].params.effort, undefined, 'effort must not be hoisted top-level');
  } finally {
    __setMockAnthropicClient(null);
  }
});

// ---------------------------------------------------------------------------
// cache opt-out (2026-08-14)
// ---------------------------------------------------------------------------
// A cache WRITE costs 1.25x normal input and only pays for itself on a read inside
// the 5-minute ephemeral TTL. The headless carve runs once per project, minutes or
// hours apart, so it wrote the cache on every run and never read it back — measured
// 10,534 cache_creation / 0 cache_read on a real carve. That is a 25% surcharge on
// input for a benefit that cannot arrive.
//
// The DIRECTION is the load-bearing half: opt-OUT, not opt-in. Eight call sites share
// this wrapper and most are conversational and do hit the TTL, so a default flip
// would raise cost everywhere to fix one caller.

test('cache: false omits cache_control from the system block', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, { cache: false });
  assert.equal(seen[0].params.system[0].cache_control, undefined,
    'cache: false must send no cache_control — otherwise the carve keeps paying the write premium');
  assert.equal(seen[0].params.system[0].text, 'system');
});

test('the default still caches — the other seven call sites must be untouched', async () => {
  // COUNTER-EXAMPLE: this fails if anyone "simplifies" the opt-out by deleting
  // cache_control outright, which would silently raise input cost on every
  // conversational caller that currently benefits from the TTL.
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {});
  assert.deepEqual(seen[0].params.system[0].cache_control, { type: 'ephemeral' });
});

test('cache: true is explicit and also caches', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, { cache: true });
  assert.deepEqual(seen[0].params.system[0].cache_control, { type: 'ephemeral' });
});

// ---------------------------------------------------------------------------
// The stream idle watchdog (2026-09-04) — the fix for the hang, and the fix that
// is easiest to write in a form that does nothing.
// ---------------------------------------------------------------------------
// On 2026-09-04 a carve wrote 'running', spent an attempt, produced no token_usage row
// and was never heard from again. The obvious fix — pass the SDK a `timeout` — is a
// no-op TWICE OVER, and this block exists to keep anyone (including a future rewrite of
// this file) from shipping it:
//
//   1. BaseAnthropic.DEFAULT_TIMEOUT is already 600000ms, so a 10-minute ceiling passes
//      the default back to the SDK.
//   2. That timer is armed around `await fetch(...)` and cleared in its `finally`
//      (client.js fetchWithTimeout) — which runs when RESPONSE HEADERS arrive, before a
//      single byte of the SSE body. A stream that opens and then STALLS is unbounded
//      under it, whatever the value.
//
// So the watchdog has to sit on the events. These tests drive it with tiny timers.

// An emitter-shaped stream double, matching the SDK's MessageStream surface as far as
// this wrapper touches it: .on('streamEvent'), .abort(), .finalMessage().
function makeStallingStream({ eventsBeforeStalling = 0, eventGapMs = 5 }) {
  const listeners = [];
  let aborted = false;
  let settle;
  const done = new Promise((_, reject) => { settle = reject; });
  const stream = {
    aborted: () => aborted,
    on(name, fn) { if (name === 'streamEvent') listeners.push(fn); return stream; },
    abort() {
      aborted = true;
      // What the real SDK rejects finalMessage() with once abort() lands.
      const Anthropic = require('@anthropic-ai/sdk');
      settle(new Anthropic.APIUserAbortError({}));
    },
    finalMessage: () => done,
  };
  // Emit a few events, then go silent forever — the stall.
  let emitted = 0;
  const tick = setInterval(() => {
    if (emitted >= eventsBeforeStalling || aborted) { clearInterval(tick); return; }
    emitted += 1;
    listeners.forEach((fn) => fn({ type: 'ping' }));
  }, eventGapMs);
  if (typeof tick.unref === 'function') tick.unref();
  return stream;
}

test('a stream that goes silent is ABORTED, not awaited forever', async () => {
  const stalling = makeStallingStream({ eventsBeforeStalling: 0 });
  __setMockAnthropicClient({ messages: { stream: () => stalling, async create() { throw new Error('wrong transport'); } } });
  try {
    await assert.rejects(
      callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
        stream: true, max_tokens: 1000, endpoint: 'decompose-runner', idleTimeoutMs: 20,
      }),
      (e) => e.constructor.name === 'APIUserAbortError',
    );
    assert.equal(stalling.aborted(), true, 'the underlying request must actually be cancelled');
  } finally {
    __setMockAnthropicClient(null);
  }
  // COUNTER-EXAMPLE: replace the watchdog with `{ timeout: idleTimeoutMs }` passed to
  // messages.stream() and this hangs until the test runner gives up — the SDK's request
  // timer is long gone by the time the body stalls. That is the exact change that looks
  // like a fix and is not one.
});

test('a slow but LIVE stream is never cut short — every event re-arms the watchdog', async () => {
  // Events at 5ms against a 40ms idle budget: far more total elapsed time than the
  // budget, but never 40ms of silence. This is the healthy-slow carve (296 seconds of
  // generation, punctuated by pings) and it must survive.
  const listeners = [];
  let aborted = false;
  const finished = {
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 't', name: TOOL.name, input: { ok: true } }],
    usage: { input_tokens: 1, output_tokens: 1 },
  };
  const stream = {
    on(name, fn) { if (name === 'streamEvent') listeners.push(fn); return stream; },
    abort() { aborted = true; },
    finalMessage: async () => {
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
        listeners.forEach((fn) => fn({ type: 'ping' }));
      }
      return finished;
    },
  };
  __setMockAnthropicClient({ messages: { stream: () => stream, async create() { throw new Error('wrong transport'); } } });
  try {
    const response = await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      stream: true, max_tokens: 1000, endpoint: 'decompose-runner', idleTimeoutMs: 40,
    });
    assert.equal(response.stop_reason, 'tool_use');
    assert.equal(aborted, false, 'a stream that keeps talking must never be aborted');
  } finally {
    __setMockAnthropicClient(null);
  }
  // COUNTER-EXAMPLE: arm the timer once instead of re-arming on each event (an overall
  // deadline rather than an idle one) and this aborts a perfectly healthy generation at
  // 40ms — which at production values means killing every carve longer than the budget.
});

test('a caller that asks for no watchdog gets the old behavior exactly', async () => {
  const seen = [];
  __setMockAnthropicClient(makeMockClient(seen));
  try {
    await callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
      stream: true, max_tokens: 8192, endpoint: 'architect-decompose',
    });
    assert.equal(seen[0].via, 'stream');
    // The mock's stream() has no .on() at all — proving the wrapper does not require an
    // emitter when no watchdog was asked for. Seven other call sites depend on that, and
    // so does the Ollama shim, whose stream() returns a bare { finalMessage }.
  } finally {
    __setMockAnthropicClient(null);
  }
  // COUNTER-EXAMPLE: make the watchdog unconditional and this call site starts paying
  // for a timer it never asked for.
});

test('a stream with no event emitter still runs when a watchdog was requested', () => {
  // THE OLLAMA SHIM'S SHAPE. lib/llm-provider.js returns a bare { finalMessage } from
  // stream() — no .on(), no .abort(). The decompose runner passes idleTimeoutMs
  // unconditionally, so under LLM_PROVIDER=ollama the wrapper meets a watchdog request
  // and a stream that cannot be watched, on every single carve.
  const bare = { finalMessage: async () => finishedMessage() };
  __setMockAnthropicClient({ messages: { stream: () => bare, async create() { throw new Error('wrong transport'); } } });
  return callModelWithTool('system', [{ role: 'user', content: 'go' }], TOOL, {
    stream: true, max_tokens: 1000, endpoint: 'decompose-runner', idleTimeoutMs: 20,
  }).then((response) => {
    assert.equal(response.stop_reason, 'tool_use',
      'an unwatchable stream must degrade to the old unwatched behavior, not throw');
  }).finally(() => __setMockAnthropicClient(null));
  // COUNTER-EXAMPLE: drop the `typeof stream.on === 'function'` guard and this throws
  // TypeError — which under LLM_PROVIDER=ollama would break every local carve, and the
  // symptom (reason 'model_failed') would point at the model rather than at the wiring.
});

// NOT A TEST, ON PURPOSE — the third counter-example for the stall test above.
// Removing `stream.abort()` from the watchdog does not make a test go red: it makes the
// suite HANG, because finalMessage() then never settles. Verified 2026-09-04 by removing
// it and watching the run stop dead. That is the same failure the learner experienced,
// which is why the abort is the load-bearing half — firing a timer that does not cancel
// anything changes nothing at all.
