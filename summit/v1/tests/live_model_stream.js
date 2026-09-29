'use strict';
// =====================================================================
// Live check — the model-stream border against the REAL Anthropic API.
// =====================================================================
// WHAT IT PROVES that the gate cannot: the gate runs with a mock model and Sentry
// off, so it never sees a real SDK object (risk register L19). This makes ONE small
// real streaming call through the same client construction and the same border the
// product uses, and checks that Summit's events come out whole:
//   * the border check passes (the object really has toReadableStream())
//   * text arrives as text events
//   * the tool call arrives ONCE, parsed, with an id
//   * done carries a stop reason and real usage (model, input and output tokens)
//
// Run it after: an @anthropic-ai/sdk upgrade, any change to instrument.js or any
// other monitoring/APM integration, or any change to lib/model-stream.js.
//
// With SENTRY_ENABLED=1 and a DSN in .env it loads instrument.js first, so it also
// proves Sentry is not wrapping the SDK stream (the exact L19 failure).
//
// NOT in the deploy gate: hits the paid API (~800 tokens on Haiku, max_tokens 200).
//   ALLOW_LIVE_TESTS=1 node tests/live_model_stream.js
//   (optionally MODEL=claude-sonnet-4-6 to test the Prober's model)
// Exit 0 = pass (or skipped), 1 = fail.
// =====================================================================
require('dotenv').config();

if (process.env.ALLOW_LIVE_TESTS !== '1') {
  console.log('SKIP: set ALLOW_LIVE_TESTS=1 to run (hits the paid Anthropic API).');
  process.exit(0);
}
if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'your-api-key-here') {
  console.error('Missing ANTHROPIC_API_KEY in .env');
  process.exit(1);
}
// Same load order as server.js: instrumentation BEFORE the SDK is required.
if (process.env.SENTRY_ENABLED === '1') {
  try { require('../instrument.js'); console.log('(instrument.js loaded — Sentry on)'); }
  catch (e) { console.log(`(instrument.js not loaded: ${e.message})`); }
}

const Anthropic = require('@anthropic-ai/sdk').default;
const { openTurn } = require('../lib/model-stream.js');

(async () => {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const model = process.env.MODEL_STREAM_LIVE_MODEL || process.env.MODEL || 'claude-haiku-4-5';
  const sdkStream = await client.messages.create({
    model,
    max_tokens: 200,
    stream: true,
    tools: [{
      name: 'record_answer',
      description: 'Record the final answer.',
      input_schema: {
        type: 'object',
        properties: { answer: { type: 'string' }, confidence: { type: 'number' } },
        required: ['answer', 'confidence'],
      },
    }],
    messages: [{
      role: 'user',
      content: 'First write one short sentence saying you will record the answer. '
        + 'Then call record_answer with answer "four" and confidence 0.9. What is 2+2?',
    }],
  });

  const turn = openTurn(sdkStream, { idleMs: 60000, label: 'live-model-stream' });
  const events = [];
  for (let ev = await turn.read(); ev !== null; ev = await turn.read()) events.push(ev);

  const failures = [];
  const check = (ok, what) => { if (!ok) failures.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); };
  const text = events.filter((e) => e.type === 'text').map((e) => e.text).join('');
  const tools = events.filter((e) => e.type === 'tool');
  const done = events[events.length - 1];

  check(text.trim().length > 0, `text arrived as text events (${JSON.stringify(text.slice(0, 60))})`);
  check(tools.length === 1, `exactly one tool event (got ${tools.length})`);
  check(tools[0] && tools[0].name === 'record_answer' && !tools[0].error, 'the tool is record_answer, parsed cleanly');
  check(tools[0] && tools[0].input && typeof tools[0].input.answer === 'string', `tool input parsed: ${JSON.stringify(tools[0] && tools[0].input)}`);
  check(tools[0] && typeof tools[0].id === 'string' && tools[0].id.length > 0, 'the tool carries its id');
  check(done && done.type === 'done', 'the last event is done');
  check(done && done.stopReason === 'tool_use', `stop reason tool_use (got ${done && done.stopReason})`);
  check(done && typeof done.usage.model === 'string', `usage.model reported (${done && done.usage.model})`);
  check(done && done.usage.inputTokens > 0 && done.usage.outputTokens > 0,
    `usage tokens reported (in ${done && done.usage.inputTokens}, out ${done && done.usage.outputTokens})`);
  check(typeof turn.firstContentAt === 'number', 'first-content time stamped');
  check(events.every((e) => ['text', 'thinking', 'tool', 'done'].includes(e.type)), 'only Summit event types came out');

  if (failures.length) {
    console.error(`\nFAILED ${failures.length} check(s).`);
    process.exit(1);
  }
  console.log('\nPASS — the border reads the real Anthropic stream correctly.');
})().catch((err) => {
  console.error(`FAIL — ${err && err.name}: ${err && err.message}`);
  process.exit(1);
});
