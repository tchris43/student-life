// PINNED BEHAVIOR — the Probe's streamed turns (probe-chat + probe-v2).
//
// WHAT THIS PROTECTS. The model-stream border refactor (2026-09-26) moves every read of
// Anthropic's stream format out of the consumers and into lib/model-stream.js. These
// tests were written BEFORE that move, against the code as it stood, and pin what a
// learner and the database see from the outside — so the move can prove it changed
// nothing. They never look at how a consumer reads the stream, only at what comes out:
//
//   * what reaches the learner's screen (the SSE frames written to `res`)
//   * what gets written to the transcript (recordChatExchange / persist)
//   * what moves the session on (phase changes, the scoring trigger)
//   * what gets billed (token_usage rows)
//   * the two guards that sit on the stream itself: the neutral-opener buffer and
//     the supplied-content retry
//
// WHO DEPENDS ON THIS: /api/chat's Probe route (probe-chat.handleProbeChat) and the
// Probe v2 Gap-Finder / Prober (probe-v2.handleProbeV2Chat, which drains its stream
// through probe-chat.streamWithToolDetection).
//
// HOW THE STREAM IS FAKED: the real SDK builds it (see helpers/stream-fakes.js). Every
// test injects BOTH `callModel` (today's seam) and `streamModel` (the border's seam),
// built from the same fake SDK stream, so the same test runs unchanged before and after
// the migration.
//
// Run: node --test tests/contracts/stream-consumers-probe.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  recordedSse, sseOf, turnEvents, errorFrame, sdkStream, streamModelFrom,
  makeRes, tokensOf, captureTokenUsage, quietly,
} = require('./helpers/stream-fakes.js');

const probeChat = require('../../lib/probe-chat.js');
const probeV2 = require('../../lib/probe-v2.js');

const SID = 'probe-contract-session-0001';

// ── probe-chat harness ──────────────────────────────────────────────────────────────

function probeChatHarness({ phase = 'probe_triage', streams, probeReport = null, validReport = true, dropSchemas = false }) {
  const rec = { modelCalls: [], exchanges: [], phases: [], reports: [], events: [], failures: [] };
  const queue = streams.slice();
  const callModel = async (sys, messages, opts) => {
    rec.modelCalls.push({ sys, messages, opts });
    const next = queue.shift();
    return typeof next === 'function' ? next() : next;
  };
  const validate = Object.assign(() => validReport, { errors: validReport ? null : [{ message: 'bad' }] });
  const deps = {
    isValidSessionId: () => true,
    callModel,
    streamModel: streamModelFrom(callModel),
    // The REQUIRED lists mirror server.js's real schemas: ruling #64 decides whether a
    // truncated call may advance from exactly this field.
    PROBE_REPORT_TOOL_SCHEMA: dropSchemas ? undefined : { type: 'object', required: ['gaps'], properties: { gaps: { type: 'string' } } },
    MARK_GAP_CLOSED_TOOL_SCHEMA: dropSchemas ? undefined : { type: 'object', required: ['close_summary'], properties: { close_summary: { type: 'string' } } },
    validateProbeReportFn: validate,
    validateMarkGapClosedFn: validate,
    db: {
      isEnabled: () => true,
      getSessionMeta: async () => ({ phase, user_id: 'u1', probeReport }),
      getProfile: async () => ({ consentResearch: true }),
      recordChatExchange: (row) => { rec.exchanges.push(row); },
      setProbeReport: async (sid, report) => { rec.reports.push(report); },
      updateSessionPhase: async (a) => { rec.phases.push(a.phase); },
      recordExperimentEvent: async (e) => { rec.events.push(e); },
      insertGenerationFailure: async (row) => { rec.failures.push(row); },
    },
  };
  const req = { user_id: 'u1', body: { sessionId: SID, messages: [{ role: 'user', content: 'my answer' }] } };
  return { deps, rec, req };
}

async function runProbeChat(opts) {
  const h = probeChatHarness(opts);
  const res = makeRes();
  const usage = captureTokenUsage();
  try {
    const { logged } = await quietly(() => probeChat.handleProbeChat(h.req, res, h.deps));
    return { ...h, res, usage: usage.rows, logged };
  } finally { usage.restore(); }
}

// ── 1. the recorded real response ───────────────────────────────────────────────────

test('probe-chat: a real recorded turn reaches the learner, the transcript and the bill intact', async () => {
  const r = await runProbeChat({ streams: [sdkStream(recordedSse())] });

  // Screen: every text delta, in order, and nothing from the tool block.
  assert.equal(tokensOf(r.res), 'I will record the answer for you.');
  // The turn is shorter than the 60-char opener window, so it is held and flushed ONCE.
  assert.equal(r.res.sse.filter((e) => e.type === 'token').length, 1);
  assert.deepEqual(r.res.sse.map((e) => e.type), ['token', 'done']);
  // Transcript: exactly what the learner saw.
  assert.equal(r.rec.exchanges.length, 1);
  assert.equal(r.rec.exchanges[0].assistantContent, 'I will record the answer for you.');
  assert.equal(r.rec.exchanges[0].userContent, 'my answer');
  assert.equal(r.rec.exchanges[0].consent, true);
  // Session: record_answer is not this phase's tool, so nothing moves.
  assert.deepEqual(r.rec.phases, []);
  // Bill: one row, carrying the model and every bucket the real stream reported.
  assert.equal(r.usage.length, 1);
  const row = r.usage[0];
  assert.equal(row.endpoint, 'probe-chat');
  assert.equal(row.sessionId, SID);
  assert.equal(row.model, 'claude-haiku-4-5-20251001');
  assert.equal(row.inputTokens, 604);
  assert.equal(row.outputTokens, 81);
  assert.equal(row.cacheCreationInputTokens, 0);
  assert.equal(row.cacheReadInputTokens, 0);
  assert.equal(typeof row.ttftMs, 'number');
  assert.equal(typeof row.latencyMs, 'number');
  // COUNTER-EXAMPLE: forward input_json_delta text as tokens and the screen shows
  // '{"answer": "four"...'; read usage only from message_start and outputTokens is 1.
});

// ── 2. the phase tools ──────────────────────────────────────────────────────────────

test('probe-chat: a complete produce_probe_report ends triage and stores the report', async () => {
  const r = await runProbeChat({
    streams: [sdkStream(turnEvents({
      text: ['Here is what I found about your reasoning.'],
      tools: [{ name: 'produce_probe_report', json: ['{"gaps":', ' "elasticity"}'] }],
      stop: 'tool_use',
    }))],
  });
  assert.deepEqual(r.rec.reports, [{ gaps: 'elasticity' }]);
  assert.deepEqual(r.rec.phases, ['probe_report']);
  assert.deepEqual(r.res.sse.find((e) => e.type === 'probe_report_ready'), { type: 'probe_report_ready', gaps: 'elasticity' });
  assert.equal(r.rec.events[0].eventType, 'viewed_report');
  assert.equal(r.rec.exchanges[0].assistantContent, 'Here is what I found about your reasoning.');
  // COUNTER-EXAMPLE: drop the tool-input accumulation and the report is null → no phase change.
});

// RULING #64 (2026-09-27, refines #57) CHANGED THIS PIN. It used to assert "shows no
// error": the turn silently moved nothing. Now a truncated call to a tool that carries
// data fails the turn VISIBLY and still moves nothing.
test('probe-chat: a produce_probe_report whose JSON does not parse moves nothing and FAILS THE TURN visibly (#64)', async () => {
  const r = await runProbeChat({
    streams: [sdkStream(turnEvents({
      text: ['Let me put that together.'],
      tools: [{ name: 'produce_probe_report', json: ['{"gaps": "ela'] }],
      stop: 'tool_use',
    }))],
  });
  assert.deepEqual(r.rec.phases, []);
  assert.deepEqual(r.rec.reports, []);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'), 'the learner is told the turn failed');
  assert.equal(tokensOf(r.res), 'Let me put that together.');
  // COUNTER-EXAMPLE: treat a parse failure as {} and setProbeReport receives an empty
  // report; drop the #64 gate and the error frame disappears (verified 2026-09-27).
});

// RULING #64 (2026-09-27) CHANGED THIS PIN: it now also requires a visible error.
test('probe-chat: a stream that ENDS mid-way through produce_probe_report moves nothing and FAILS THE TURN (#64)', async () => {
  // The body closes cleanly after the tool block opened but before it finished — no
  // content_block_stop, no message_delta. produce_probe_report carries data (`gaps`
  // is required), so under #64 the turn fails visibly and nothing moves.
  const r = await runProbeChat({
    streams: [sdkStream(turnEvents({
      text: ['Summarizing now.'],
      tools: [{ name: 'produce_probe_report', json: ['{"gaps": "x"}'], stop: false }],
    }))],
  });
  assert.deepEqual(r.rec.phases, []);
  assert.deepEqual(r.rec.reports, []);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  assert.equal(r.rec.exchanges[0].assistantContent, 'Summarizing now.');
  // COUNTER-EXAMPLE: parse the half-received input at end-of-stream and this stores a report.
});

// RULING #64 (2026-09-27): the same rule on the taste loop's data-carrying tool. New pin.
test('probe-chat: a truncated mark_gap_closed fails the turn visibly and does NOT close the taste (#64)', async () => {
  const r = await runProbeChat({
    phase: 'taste_loop',
    probeReport: { gaps: 'elasticity' },
    streams: [sdkStream(turnEvents({
      text: ['You have it now.'],
      tools: [{ name: 'mark_gap_closed', json: ['{"close_summary": "built'], stop: false }],
    }))],
  });
  assert.deepEqual(r.rec.phases, []);
  assert.ok(!r.res.sse.some((e) => e.type === 'taste_complete'));
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
});

// 2026-09-29 [ASSUMED], coordinator default: a MISSING tool schema fails closed —
// it counts as data-carrying, so a truncated call still fails the turn visibly (#64).
test('probe-chat: with the tool schema NOT wired, a truncated report still fails the turn (fail closed)', async () => {
  const r = await runProbeChat({
    dropSchemas: true,
    streams: [sdkStream(turnEvents({
      text: ['Summarizing now.'],
      tools: [{ name: 'produce_probe_report', json: ['{"gaps": "x'], stop: false }],
    }))],
  });
  assert.deepEqual(r.rec.phases, []);
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'turn_truncated'));
  // COUNTER-EXAMPLE: treat a missing schema as "takes no arguments" and the turn
  // silently stops with no error — the gap #64 exists to close.
});

test('probe-chat: mark_gap_closed in the taste loop closes the taste and tells the client', async () => {
  const r = await runProbeChat({
    phase: 'taste_loop',
    probeReport: { gaps: 'elasticity' },
    streams: [sdkStream(turnEvents({
      text: ['You have it now.'],
      tools: [{ name: 'mark_gap_closed', json: ['{"close_summary": "built the demand curve"}'] }],
      stop: 'tool_use',
    }))],
  });
  assert.deepEqual(r.rec.phases, ['taste_closed']);
  assert.deepEqual(r.res.sse.find((e) => e.type === 'taste_complete'),
    { type: 'taste_complete', close_summary: 'built the demand curve' });
  assert.equal(r.usage[0].endpoint, 'probe-taste');
  // COUNTER-EXAMPLE: key detection on the wrong tool name and the taste never closes.
});

// ── 3. the opener buffer ────────────────────────────────────────────────────────────

test('probe-chat: a verdict opener is removed BEFORE any of it reaches the screen', async () => {
  const r = await runProbeChat({
    streams: [sdkStream(turnEvents({
      text: ['Good', ' — so what happens to the price', ' when supply shifts left and demand holds?', ' Walk me through it.'],
    }))],
  });
  const shown = tokensOf(r.res);
  assert.ok(!/^good/i.test(shown), `opener leaked: ${shown}`);
  assert.ok(shown.startsWith('So what happens to the price'), shown);
  assert.ok(shown.endsWith('Walk me through it.'));
  assert.ok(!r.res.sse.some((e) => e.type === 'token' && /good/i.test(e.content)), 'no frame may carry the verdict');
  assert.equal(r.rec.exchanges[0].assistantContent, shown, 'the transcript is what the learner saw');
  // COUNTER-EXAMPLE: forward each text delta straight to the socket and the first
  // frame is "Good" — too late to strip.
});

// ── 4. unhappy paths ────────────────────────────────────────────────────────────────

test('probe-chat: an empty turn writes an empty transcript row and bills the call', async () => {
  const r = await runProbeChat({ streams: [sdkStream(turnEvents({ text: null, usage: { output: 3 } }))] });
  assert.equal(tokensOf(r.res), '');
  assert.equal(r.rec.exchanges[0].assistantContent, '');
  assert.equal(r.usage.length, 1);
  assert.equal(r.usage[0].outputTokens, 3);
  assert.equal(r.usage[0].ttftMs, null, 'no content arrived, so there is no first token');
});

test('probe-chat: thinking never reaches the screen, the transcript, or the first-token clock', async () => {
  const r = await runProbeChat({
    streams: [sdkStream(turnEvents({ thinking: ['secret reasoning'], text: ['Visible answer.'] }))],
  });
  assert.equal(tokensOf(r.res), 'Visible answer.');
  assert.ok(!JSON.stringify(r.res.sse).includes('secret reasoning'));
  assert.equal(r.rec.exchanges[0].assistantContent, 'Visible answer.');
});

test('probe-chat: a mid-stream API error fails the turn loudly and STILL bills what was generated', async () => {
  const events = turnEvents({ text: ['Partial answer'], endEarly: true });
  const r = await runProbeChat({ streams: [sdkStream(sseOf(events) + errorFrame())] });
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'handler_failed'));
  assert.equal(r.res.sse[r.res.sse.length - 1].type, 'done');
  assert.equal(r.rec.exchanges.length, 0, 'a failed turn is not written as a normal exchange');
  assert.equal(r.usage.length, 1, 'message_start arrived, so the partial call is billed');
  assert.equal(r.usage[0].inputTokens, 604);
  assert.equal(r.usage[0].outputTokens, 0);
  assert.equal(r.rec.failures.length, 1, 'the failed turn is recorded');
  // COUNTER-EXAMPLE: record usage only after a clean drain and this row disappears.
});

// Ruled 2026-09-27 (same posture as the idle abort): a frame the border cannot parse
// cancels the request and writes NO cost row — the output count never arrived.
// Hand-built stream on purpose: SDK 0.80 never emits a non-JSON frame.
test('probe-chat: a stream frame that is not JSON fails the turn and writes NO token_usage row', async () => {
  let aborted = false;
  const odd = {
    controller: { abort() { aborted = true; } },
    toReadableStream: () => new ReadableStream({
      start(c) {
        const enc = new TextEncoder();
        c.enqueue(enc.encode(JSON.stringify({ type: 'message_start', message: { model: 'claude-x', usage: { input_tokens: 50 } } }) + '\n'));
        c.enqueue(enc.encode(JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } }) + '\n'));
        c.enqueue(enc.encode('not json at all\n'));
      },
    }),
  };
  const r = await runProbeChat({ streams: [odd] });
  assert.ok(r.res.sse.some((e) => e.type === 'error' && e.error === 'handler_failed'));
  assert.equal(aborted, true, 'the request is cancelled');
  assert.equal(r.usage.length, 0, 'no cost row for a turn the border aborted');
  // COUNTER-EXAMPLE: drop the stats.aborted guard in recordStreamUsage and a row with
  // output_tokens 0 appears — a cheap-looking success for a broken call.
});

// ── probe-v2 harness (drains through the REAL streamWithToolDetection) ──────────────

function probeV2Harness({ streams, mode = null }) {
  const rec = { modelCalls: [], persisted: [], triggered: [] };
  const queue = streams.slice();
  const callModel = async (sys, messages, opts) => {
    rec.modelCalls.push({ sys, messages, opts });
    const next = queue.shift();
    return typeof next === 'function' ? next() : next;
  };
  const deps = {
    isValidSessionId: () => true,
    getSessionMeta: async () => ({ userId: 'u1', phase: 'probe_v2_active', materialId: 'm1' }),
    getPayload: async () => ({ seeds: [{ problem: 'P', answer: 'A' }] }),
    getProbeConfig: async () => (mode ? { mode } : null),
    loadProberPrompt: () => 'PROBER PROMPT',
    callModel,
    streamModel: streamModelFrom(callModel),
    streamTokens: probeChat.streamWithToolDetection,
    persist: async (args) => { rec.persisted.push(args); },
    runScoringTrigger: async (sd, args) => { rec.triggered.push(args); return { scored: true }; },
    scoringDeps: {},
    newEndId: () => 'end-1',
  };
  const req = { user_id: 'u1', body: { sessionId: SID, messages: [{ role: 'user', content: 'my answer' }] } };
  return { deps, rec, req };
}

async function runProbeV2(opts) {
  const h = probeV2Harness(opts);
  const res = makeRes();
  const usage = captureTokenUsage();
  try {
    const { logged } = await quietly(() => probeV2.handleProbeV2Chat(h.req, res, h.deps));
    return { ...h, res, usage: usage.rows, logged };
  } finally { usage.restore(); }
}

test('probe-v2: prose then end_probe persists the turn and hands off to scoring', async () => {
  const r = await runProbeV2({
    streams: [sdkStream(turnEvents({
      text: ["That's everything I need; results coming."],
      tools: [{ name: 'end_probe', json: ['{}'] }],
      stop: 'tool_use',
    }))],
  });
  assert.equal(tokensOf(r.res), "That's everything I need; results coming.");
  assert.equal(r.rec.persisted.length, 1);
  assert.equal(r.rec.persisted[0].fullResponse, "That's everything I need; results coming.");
  assert.ok(r.res.sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'));
  assert.equal(r.rec.triggered.length, 1, 'end_probe → the scoring trigger');
  assert.equal(r.rec.modelCalls.length, 1);
  assert.equal(r.usage[0].endpoint, 'probe-prober');
  // COUNTER-EXAMPLE: detect end_probe by a text marker instead of the tool block → no scoring.
});

test('probe-v2: an end_probe with unparseable input STILL ends the scan', async () => {
  // end_probe carries no data the handler reads, so today "the tool was called" is
  // enough — its input is never inspected.
  const r = await runProbeV2({
    streams: [sdkStream(turnEvents({
      text: ['Wrapping up.'],
      tools: [{ name: 'end_probe', json: ['{"reason": '] }],
      stop: 'tool_use',
    }))],
  });
  assert.equal(r.rec.triggered.length, 1);
  // COUNTER-EXAMPLE: require a parsed input before counting the tool and this scan never ends.
});

// RULING #64 (2026-09-27) CONFIRMS THIS PIN: end_probe takes no arguments (its schema
// requires nothing), so it is a pure signal and a truncated one may still end the scan.
test('probe-v2: a stream that ends mid-way through end_probe STILL ends the scan (#64: no-argument tool)', async () => {
  // SESSION-STATE PIN. The body closes cleanly after end_probe's block opened, with no
  // content_block_stop. Today the tool counts from the moment its block STARTS, so the
  // scan ends and scoring runs. Ruling #57 says a tool surfaces once, when its block
  // ends — if the border reads "ended by the stream closing" as "never happened", this
  // test goes red, and that is a mandatory stop (session state), not a test to adjust.
  const r = await runProbeV2({
    streams: [sdkStream(turnEvents({
      text: ['Wrapping up.'],
      tools: [{ name: 'end_probe', json: ['{'], stop: false }],
    }))],
  });
  assert.equal(r.rec.triggered.length, 1);
  assert.ok(r.res.sse.some((e) => e.type === 'phase_transition' && e.to === 'scoring'));
});

test('probe-v2: an empty turn is retried once, and the retry is what the learner sees', async () => {
  const r = await runProbeV2({
    streams: [
      sdkStream(turnEvents({ text: null })),
      sdkStream(turnEvents({ text: ['Second try: what drives the shift?'] })),
    ],
  });
  assert.equal(r.rec.modelCalls.length, 2);
  assert.equal(tokensOf(r.res), 'Second try: what drives the shift?');
  assert.equal(r.rec.persisted[0].fullResponse, 'Second try: what drives the shift?');
  assert.deepEqual(r.usage.map((u) => u.endpoint), ['probe-prober', 'probe-prober-retry']);
  assert.equal(r.rec.triggered.length, 0);
});

test('probe-v2: an empty turn twice is a failed turn — marker persisted, error shown, no scoring', async () => {
  const r = await runProbeV2({
    streams: [sdkStream(turnEvents({ text: null })), sdkStream(turnEvents({ text: null }))],
  });
  assert.equal(r.rec.persisted.length, 1);
  assert.equal(r.rec.persisted[0].fullResponse, require('../../lib/generation-failures.js').TURN_FAILED_MARKER);
  assert.ok(r.res.sse.some((e) => e.type === 'error'));
  assert.equal(r.rec.triggered.length, 0);
});

test('probe-v2 (gapfinder): a turn that supplies the answer is suppressed and regenerated', async () => {
  const r = await runProbeV2({
    mode: 'gapfinder',
    streams: [
      sdkStream(turnEvents({ text: ['The technique is shadow mode', ', which you run before any cutover happens in production.'] })),
      sdkStream(turnEvents({ text: ['What would you check before switching traffic over?'] })),
    ],
  });
  assert.equal(r.rec.modelCalls.length, 2);
  const shown = tokensOf(r.res);
  assert.equal(shown, 'What would you check before switching traffic over?');
  assert.ok(!shown.includes('shadow mode'), 'not one byte of the suppressed turn reaches the screen');
  // The retry sees the discarded turn and a regenerate note.
  const retryMsgs = r.rec.modelCalls[1].messages;
  assert.equal(retryMsgs[retryMsgs.length - 2].role, 'assistant');
  assert.ok(retryMsgs[retryMsgs.length - 2].content.startsWith('The technique is shadow mode'));
  assert.deepEqual(r.usage.map((u) => u.endpoint), ['probe-prober', 'probe-prober-supplied-retry']);
  assert.equal(r.rec.persisted[0].fullResponse, shown);
  // COUNTER-EXAMPLE: stream text through before the 60-char window is checked and the
  // screen shows "The technique is shadow mode".
});

test('probe-v2: a mid-stream API error persists the failed-turn marker and shows an error', async () => {
  const events = turnEvents({ text: ['Half a question'], endEarly: true });
  const r = await runProbeV2({ streams: [sdkStream(sseOf(events) + errorFrame())] });
  assert.ok(r.res.sse.some((e) => e.type === 'error'));
  assert.equal(r.rec.persisted.length, 1);
  assert.equal(r.rec.persisted[0].fullResponse, require('../../lib/generation-failures.js').TURN_FAILED_MARKER);
  assert.equal(r.rec.triggered.length, 0);
  assert.equal(r.usage.length, 1, 'the partial call is still billed');
});
