// @covers L19
//
// CONTRACT — the model-stream border (lib/model-stream.js).
//
// WHAT THE BORDER IS. The one place in Summit that knows Anthropic's streaming format.
// Hand it the SDK's streaming response; get back a turn whose read() yields Summit's own
// events: text, thinking, tool (once, complete, when its block ends), done.
//
// WHO DEPENDS ON IT. probe-chat (and probe-v2 through it), fluency-drill,
// curriculum-designer, probe-design-chat. /api/chat moves onto it in stage 2.
//
// WHAT EACH TEST PINS, in plain words:
//   * a REAL recorded Anthropic response decodes to exactly the right Summit events
//   * the border check: anything without toReadableStream() — the shape Sentry's
//     wrapper produced on 2026-09-22 — fails at once with a sentence naming the cause
//   * a tool call surfaces once, with its JSON assembled and parsed; a broken one says
//     "unparseable"; one cut off by the stream closing says "incomplete"
//   * usage is readable even after the stream throws (Anthropic bills what it sent)
//   * thinking is its own event and never counts as the first visible token
//   * the idle watchdog aborts a silent stream and throws, and never cuts off a slow
//     one that is still talking
//   * a new Anthropic delta type is logged once and ignored; a non-JSON frame fails loud
//
// WHAT THE STREAMS ARE: built by the real SDK (Stream.fromSSEResponse, 0.80.0) over
// real SSE text — see helpers/stream-fakes.js for what that still cannot reproduce.
// Two tests use hand-built objects ON PURPOSE, because they describe something the
// real SDK never produces (a wrapped SDK, and a changed framing).
//
// Run: node --test tests/contracts/model-stream-border.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Stream } = require('@anthropic-ai/sdk/core/streaming');

const {
  recordedSse, sseOf, turnEvents, errorFrame, sdkStream, quietly,
} = require('./helpers/stream-fakes.js');
const {
  openTurn, turnFromEvents, makeStreamModel, StreamIdleTimeoutError, NO_READABLE_STREAM, takesNoArguments,
} = require('../../lib/model-stream.js');

async function drain(turn) {
  const out = [];
  for (let ev = await turn.read(); ev !== null; ev = await turn.read()) out.push(ev);
  return out;
}

// ── the real thing ──────────────────────────────────────────────────────────────────

test('a REAL recorded Anthropic response decodes to exactly these Summit events', async () => {
  const turn = openTurn(sdkStream(recordedSse()));
  const events = await drain(turn);
  assert.deepEqual(events, [
    { type: 'text', text: 'I' },
    { type: 'text', text: ' will' },
    { type: 'text', text: ' record the answer for' },
    { type: 'text', text: ' you.' },
    { type: 'tool', id: 'toolu_01A949s5SoBzDdfLaSGYqVBN', name: 'record_answer', input: { answer: 'four', confidence: 0.9 } },
    {
      type: 'done',
      stopReason: 'tool_use',
      usage: {
        model: 'claude-haiku-4-5-20251001',
        inputTokens: 604,
        outputTokens: 81,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
      },
    },
  ]);
  assert.equal(await turn.read(), null, 'read() after done stays null');
  assert.equal(typeof turn.firstContentAt, 'number');
  // COUNTER-EXAMPLE: surface the tool at content_block_start and it arrives with an
  // empty input; read output_tokens from message_start and usage says 1.
});

test('the recorded response carries a ping, and it never becomes an event', async () => {
  assert.ok(recordedSse().includes('event: ping'), 'fixture sanity: the real stream has a ping');
  const events = await drain(openTurn(sdkStream(recordedSse())));
  assert.ok(events.every((e) => ['text', 'tool', 'done'].includes(e.type)));
});

// ── the border check (L19) ──────────────────────────────────────────────────────────

test('the border check: a wrapped SDK object with no toReadableStream() fails at once, naming the cause', () => {
  // The shape Sentry's Anthropic_AI integration handed back on 2026-09-22: an object
  // you can for-await over, and nothing else.
  const wrapped = { async* [Symbol.asyncIterator]() { yield { type: 'message_start' }; } };
  assert.throws(() => openTurn(wrapped), { message: NO_READABLE_STREAM });
  assert.throws(() => openTurn(null), { message: NO_READABLE_STREAM });
  assert.match(NO_READABLE_STREAM, /something is wrapping the SDK/);
  // Anthropic has already accepted this request, so the border cancels it before
  // throwing — otherwise an L19-style outage bills every learner retry in full.
  // (Ruled 2026-09-27, same posture as the idle abort.)
  let aborted = false;
  const wrappedWithHandle = { controller: { abort() { aborted = true; } } };
  assert.throws(() => openTurn(wrappedWithHandle), { message: NO_READABLE_STREAM });
  assert.equal(aborted, true, 'the in-flight request is cancelled before the throw');
  // COUNTER-EXAMPLE: drop the check and this dies later as "Cannot read properties of
  // undefined (reading 'getReader')" — the L19 symptom nobody could read.
});

// ── tools ───────────────────────────────────────────────────────────────────────────

test('two tool calls in one turn surface as two events, in order, each with its own id', async () => {
  const events = await drain(openTurn(sdkStream(turnEvents({
    tools: [
      { name: 'log_rep', id: 'toolu_a', json: ['{"n":', '1}'] },
      { name: 'log_rep', id: 'toolu_b', json: ['{"n":2}'] },
    ],
    stop: 'tool_use',
  }))));
  const tools = events.filter((e) => e.type === 'tool');
  assert.deepEqual(tools, [
    { type: 'tool', id: 'toolu_a', name: 'log_rep', input: { n: 1 } },
    { type: 'tool', id: 'toolu_b', name: 'log_rep', input: { n: 2 } },
  ]);
  // COUNTER-EXAMPLE: keep one JSON buffer for the whole turn instead of one per block and
  // the second call's input becomes '{"n":1}{"n":2}' — unparseable.
});

test('a tool with no arguments parses to {}', async () => {
  const events = await drain(openTurn(sdkStream(turnEvents({ tools: [{ name: 'end_probe', json: [] }], stop: 'tool_use' }))));
  assert.deepEqual(events.find((e) => e.type === 'tool').input, {});
});

test('a tool whose JSON does not parse surfaces once, input null, error "unparseable"', async () => {
  const { value: events, logged } = await quietly(() => drain(openTurn(sdkStream(turnEvents({
    tools: [{ name: 'produce_probe_report', id: 'toolu_x', json: ['{"gaps": "the learner said sec'] }],
    stop: 'tool_use',
  })))));
  assert.deepEqual(events.filter((e) => e.type === 'tool'),
    [{ type: 'tool', id: 'toolu_x', name: 'produce_probe_report', input: null, error: 'unparseable' }]);
  assert.ok(!JSON.stringify(logged).includes('the learner said'), 'the raw tool JSON is never logged');
});

test('a tool block the stream ENDED inside surfaces once, flagged "incomplete", before done', async () => {
  const events = await drain(openTurn(sdkStream(turnEvents({
    text: ['Wrapping up.'], tools: [{ name: 'end_probe', id: 'toolu_cut', json: ['{'], stop: false }],
  }))));
  assert.deepEqual(events.map((e) => e.type), ['text', 'tool', 'done']);
  assert.deepEqual(events[1], { type: 'tool', id: 'toolu_cut', name: 'end_probe', input: null, error: 'incomplete' });
  assert.equal(events[2].stopReason, null, 'no message_delta arrived');
  // COUNTER-EXAMPLE: drop open blocks at end-of-stream and a Probe scan cut off inside
  // end_probe silently stops ending — a session-state change (see the consumer pins).
});

// ── usage, thinking, errors ─────────────────────────────────────────────────────────

test('thinking is its own event, and the first-content clock waits for visible text', async () => {
  const turn = openTurn(sdkStream(turnEvents({ thinking: ['let me think'], text: ['Answer.'] })));
  const first = await turn.read();
  assert.deepEqual(first, { type: 'thinking', text: 'let me think' });
  assert.equal(turn.firstContentAt, null, 'thinking is not the first token');
  const second = await turn.read();
  assert.deepEqual(second, { type: 'text', text: 'Answer.' });
  assert.equal(typeof turn.firstContentAt, 'number');
});

test('a mid-stream API error throws from read(), and the usage so far is still readable', async () => {
  const turn = openTurn(sdkStream(sseOf(turnEvents({ text: ['Half'], endEarly: true })) + errorFrame()));
  assert.deepEqual(await turn.read(), { type: 'text', text: 'Half' });
  // The SDK's own APIError, passed through untouched — callers classify it (retryable, 529...).
  await assert.rejects(() => turn.read(), (err) => err.constructor.name === 'APIError' && /overloaded_error/.test(err.message));
  await assert.rejects(() => turn.read(), 'a failed turn keeps failing — it never pretends to be done');
  assert.equal(turn.usage.inputTokens, 604);
  assert.equal(turn.usage.model, 'claude-haiku-4-5-20251001');
  assert.equal(turn.usage.outputTokens, null, 'no message_delta arrived');
  // COUNTER-EXAMPLE: catch the error inside read() and return null — the turn then looks
  // like a short, successful answer and the learner is shown half a sentence.
});

test('an empty turn is just done, with its stop reason and usage', async () => {
  const events = await drain(openTurn(sdkStream(turnEvents({ text: null, usage: { output: 3 } }))));
  assert.deepEqual(events.map((e) => e.type), ['done']);
  assert.equal(events[0].stopReason, 'end_turn');
  assert.equal(events[0].usage.outputTokens, 3);
});

// ── the idle watchdog (ruling #58) ──────────────────────────────────────────────────

test('idle watchdog: a stream that goes silent is aborted and read() throws StreamIdleTimeoutError', { timeout: 5000 }, async () => {
  const stream = sdkStream(turnEvents({ text: ['Starting'], tools: [{ name: 'decompose_source', json: ['{"a":'], stop: false }] }), { stall: true });
  const turn = openTurn(stream, { idleMs: 50, label: 'test-carve' });
  const { value: err, logged } = await quietly(async () => {
    try { await drain(turn); return null; } catch (e) { return e; }
  });
  assert.ok(err instanceof StreamIdleTimeoutError, `expected a stall, got ${err}`);
  assert.equal(err.idleMs, 50);
  assert.ok(err.events > 0);
  assert.equal(stream.wasAborted(), true, 'the request itself is cancelled');
  assert.equal(turn.stats.idleFired, true);
  assert.ok(logged.some(([, line]) => /stream idle >50ms label=test-carve/.test(line)));
  // COUNTER-EXAMPLE: abort without throwing and the stall reads as a clean end carrying a
  // half-assembled tool input.
});

test('idle watchdog: a slow stream that keeps talking is never cut short', { timeout: 10000 }, async () => {
  // ~45 frames 10ms apart against a 250ms budget: every frame re-arms the timer, and
  // the whole turn (~450ms, well past one budget) completes. The tool JSON arrives as
  // 40 frames but surfaces as ONE event — liveness must be counted per frame, not per
  // event. (Generous budget vs. gap so a loaded CI box cannot fake a stall.)
  const digits = Array.from({ length: 40 }, (_, i) => String(i % 10));
  const json = ['{"n":"', ...digits, '"}'];
  const text = sseOf(turnEvents({ tools: [{ name: 'decompose_source', json }], stop: 'tool_use' }));
  const frames = text.split('\n\n').filter(Boolean).map((f) => `${f}\n\n`);
  const controller = new AbortController();
  const body = new ReadableStream({
    async start(c) {
      for (const f of frames) {
        await new Promise((r) => setTimeout(r, 10));
        c.enqueue(new TextEncoder().encode(f));
      }
      c.close();
    },
  });
  const turn = openTurn(Stream.fromSSEResponse(new Response(body), controller), { idleMs: 250 });
  const events = await drain(turn);
  assert.deepEqual(events.find((e) => e.type === 'tool').input, { n: digits.join('') });
  assert.equal(turn.stats.idleFired, false);
  assert.ok(turn.stats.streamedMs > 250, `the turn outlived one idle window (${turn.stats.streamedMs}ms)`);
  // COUNTER-EXAMPLE: arm the timer once per turn (or once per Summit event) and this
  // healthy carve is killed at 250ms.
});

test('idle watchdog: not armed unless asked for — a silent stream just waits', { timeout: 5000 }, async () => {
  // The intake and propose turns deliberately run unwatched (curriculum-designer); a
  // default timer here would start cutting them off.
  const stream = sdkStream(turnEvents({ text: ['a'], endEarly: true }), { stall: true });
  const turn = openTurn(stream);
  assert.equal((await turn.read()).type, 'text');
  const outcome = await Promise.race([
    turn.read().then(() => 'resolved', () => 'rejected'),
    new Promise((r) => setTimeout(() => r('still waiting'), 150)),
  ]);
  assert.equal(outcome, 'still waiting');
  stream.controller.abort(); // release the stalled body
  // COUNTER-EXAMPLE: default idleMs to any number and this read rejects.
});

// ── the unknown and the malformed ───────────────────────────────────────────────────

test('a delta type the border does not know is logged ONCE and ignored — the turn survives', async () => {
  const events = turnEvents({ text: ['Cited answer.'] });
  const at = events.findIndex((e) => e.type === 'content_block_stop');
  const cite = { type: 'content_block_delta', index: 0, delta: { type: 'citations_delta', citation: {} } };
  events.splice(at, 0, cite, cite);
  const { value: out, logged } = await quietly(() => drain(openTurn(sdkStream(events))));
  assert.deepEqual(out.map((e) => e.type), ['text', 'done']);
  const warns = logged.filter(([, l]) => l.includes('citations_delta'));
  assert.equal(warns.length, 1, 'one line per unknown type per turn, not one per frame');
});

test('a frame that is not JSON fails the turn loudly instead of being skipped', async () => {
  // Hand-built on purpose: SDK 0.80 never emits this. It stands for a future SDK whose
  // toReadableStream() framing changed.
  const odd = {
    toReadableStream: () => new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('event: message_start\n')); c.close(); },
    }),
  };
  await assert.rejects(() => openTurn(odd).read(), /stream frame was not JSON .* framing changed/);
});

test('a stream with NO usable .controller: one loud line naming the turn, then the same throw', async () => {
  // 2026-09-29 [ASSUMED], coordinator default: the border cannot cancel what it has no
  // handle on, and must never skip that silently — the request keeps billing.
  const { value: err, logged } = await quietly(async () => {
    try { openTurn({ async* [Symbol.asyncIterator]() {} }, { label: 'probe-prober' }); return null; } catch (e) { return e; }
  });
  assert.equal(err && err.message, NO_READABLE_STREAM, 'still throws exactly as before');
  const loud = logged.filter(([level, line]) => level === 'error' && /CANNOT CANCEL/.test(line));
  assert.equal(loud.length, 1, 'exactly one loud line');
  assert.match(loud[0][1], /label=probe-prober/);
  // COUNTER-EXAMPLE: `if (ctl) ctl.abort()` with no else — nothing is logged and the
  // un-cancellable request bills in silence.
});

test('a non-JSON frame CANCELS the request and marks the turn aborted, so no cost row is written', async () => {
  // Ruled 2026-09-27 (same posture as the idle abort): nothing will read the rest of
  // this stream, so it must stop generating; and its output count never arrives, so
  // consumers skip the token_usage row when turn.stats.aborted is true.
  let aborted = false;
  const odd = {
    controller: { abort() { aborted = true; } },
    toReadableStream: () => new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(JSON.stringify({ type: 'message_start', message: { model: 'm', usage: { input_tokens: 9 } } }) + '\n'));
        c.enqueue(new TextEncoder().encode('garbage\n'));
      },
    }),
  };
  const turn = openTurn(odd);
  await assert.rejects(() => turn.read(), /not JSON/);
  assert.equal(aborted, true, 'the request is cancelled');
  assert.equal(turn.stats.aborted, true, 'consumers can see the border aborted it');
  assert.equal(turn.usage.inputTokens, 9, 'usage so far stays readable for diagnostics');
  // COUNTER-EXAMPLE: throw without cancelling and `aborted` stays false — the model
  // keeps generating, billed, behind a turn nobody is reading.
});

test('the idle abort also marks the turn aborted', { timeout: 5000 }, async () => {
  const turn = openTurn(sdkStream(turnEvents({ text: ['a'], endEarly: true }), { stall: true }), { idleMs: 40 });
  await quietly(async () => { try { for (;;) { if ((await turn.read()) === null) break; } } catch (_) { /* expected */ } });
  assert.equal(turn.stats.aborted, true);
});

// ── ruling #64 ──────────────────────────────────────────────────────────────────────

test('takesNoArguments (#64): only a tool whose schema requires nothing may advance on a truncated call', () => {
  // Pure signals — a truncated call may still move session state.
  assert.equal(takesNoArguments({ type: 'object', required: [], properties: { note: { type: 'string' } } }), true, 'end_probe');
  assert.equal(takesNoArguments({ type: 'object', properties: {} }), true, "the designer's intake_complete");
  // FAIL CLOSED (2026-09-29 [ASSUMED]): a missing schema counts as data-carrying.
  assert.equal(takesNoArguments(undefined), false);
  // Data-carrying — a truncated call must fail the turn.
  assert.equal(takesNoArguments({ type: 'object', required: ['gaps'] }), false, 'produce_probe_report');
  assert.equal(takesNoArguments({ type: 'object', required: ['probe_mode', 'coverage', 'minutes_estimate'] }), false, "probe-design's intake_complete");
  // COUNTER-EXAMPLE: decide by tool NAME (e.g. name === 'intake_complete') and the two
  // intake_complete tools — one a pure signal, one carrying the plan — get the same
  // answer, which is wrong for one of them.
});

test('several events batched into ONE chunk all decode', async () => {
  const lines = turnEvents({ text: ['a', 'b'] }).map((e) => JSON.stringify(e)).join('\n') + '\n';
  const batched = {
    toReadableStream: () => new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(lines)); c.close(); } }),
  };
  const events = await drain(openTurn(batched));
  assert.deepEqual(events.filter((e) => e.type === 'text').map((e) => e.text), ['a', 'b']);
});

// ── the entry point and the mock ────────────────────────────────────────────────────

test('makeStreamModel passes callModel its arguments untouched and arms the watchdog from options', async () => {
  const seen = [];
  const streamModel = makeStreamModel(async (sys, messages, opts) => { seen.push({ sys, messages, opts }); return sdkStream(recordedSse()); });
  const opts = { tools: [], max_tokens: 10, idleTimeoutMs: 5000, endpoint: 'probe-chat' };
  const turn = await streamModel('SYS', [{ role: 'user', content: 'hi' }], opts);
  assert.deepEqual(seen, [{ sys: 'SYS', messages: [{ role: 'user', content: 'hi' }], opts }]);
  assert.equal((await drain(turn)).length, 6);
});

test('turnFromEvents (the test mock) has the same read() / usage / firstContentAt shape', async () => {
  const turn = turnFromEvents([{ type: 'text', text: 'hi' }, { type: 'done', stopReason: 'end_turn', usage: null }]);
  assert.equal(turn.firstContentAt, null);
  assert.deepEqual(await turn.read(), { type: 'text', text: 'hi' });
  assert.equal(typeof turn.firstContentAt, 'number');
  assert.equal((await turn.read()).type, 'done');
  assert.equal(await turn.read(), null);
  assert.equal(turn.usage.model, null);
});
