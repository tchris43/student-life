// @covers L19
//
// BUG (Taylor, 2026-09-22): every streaming model turn dies before a word reaches the
// learner — "anthropicStream.toReadableStream is not a function". Four real turns
// failed in generation_failures on 2026-09-22 and 2026-09-24 (session
// probe-v2-da71aafe, pretest mode). Nothing was wrong with the model or the prompt.
//
// THE CAUSE, in plain words: with tracing on, Sentry's default integrations include
// `Anthropic_AI`, which quietly swaps the stream the Anthropic SDK returns for a bare
// async generator so it can count tokens. That generator only supports `for await`.
// Every stream reader in this codebase calls `.toReadableStream()` instead, because
// for-await stalls inside Express on Node 24 — so the first line of every reader throws.
//
// The contract this test pins:
//   1. with tracing ON, Sentry's own defaults really do include Anthropic_AI (the
//      counter-example: if this ever stops being true the test says so, instead of
//      passing vacuously).
//   2. the integration list Summit hands Sentry does NOT include it.
//   3. the rest of tracing survives — Http and Express spans are the reason tracing is
//      on at all, and a fix that dropped them would trade one blind spot for another.
//   4. Sentry.init actually uses that list.
//
// Why no test caught it the first time: the gate runs with SENTRY_ENABLED=0 AND a mock
// model, so the wrapper and the real SDK object never met in any test. This file reads
// the REAL default list from @sentry/node, which is the one thing a mock cannot fake.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Sentry = require('@sentry/node');

const { sentryIntegrations } = require('../../instrument.js');

const names = (list) => list.map((i) => i && i.name);
const tracingDefaults = () => Sentry.getDefaultIntegrations({ tracesSampleRate: 1.0 });

test('counter-example: with tracing on, Sentry defaults DO wrap the Anthropic SDK', () => {
  assert.ok(names(tracingDefaults()).includes('Anthropic_AI'),
    'Sentry no longer ships Anthropic_AI by default — re-check whether this guard is still needed');
});

test('Summit hands Sentry an integration list WITHOUT Anthropic_AI', () => {
  const kept = names(sentryIntegrations(tracingDefaults()));
  assert.ok(!kept.includes('Anthropic_AI'),
    'Anthropic_AI is still enabled — it replaces the SDK stream and every streaming turn dies');
});

test('the rest of tracing survives the filter', () => {
  const kept = names(sentryIntegrations(tracingDefaults()));
  for (const n of ['Http', 'Express']) assert.ok(kept.includes(n), `${n} tracing was dropped`);
});

test('Sentry.init is actually given that list', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'instrument.js'), 'utf8');
  assert.match(src, /integrations:\s*sentryIntegrations\b/);
});
