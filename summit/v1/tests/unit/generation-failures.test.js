// @covers L12 (seeded from risk_register.md — claim not yet confirmed by a human)
// Tests for lib/generation-failures.js — recording the turns that didn't happen (#282).
//
// This runs inside catch blocks, on requests that are ALREADY failing, with a
// learner staring at an error. So the properties that matter are not "does it write
// the right row" — they are "can it ever make things worse". It must not throw, must
// not reject, and must not care that the migration is unapplied.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { recordGenerationFailure, describeError, PHASE } = require('../../lib/generation-failures.js');

// Silence the deliberate console.error this module emits; the log line is a
// feature (Render's log is what people read during an incident) but not here.
function quietly(fn) {
  const real = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = real; }
}

function fakeDb() {
  const rows = [];
  return {
    rows,
    insertGenerationFailure: async (row) => { rows.push(row); return true; },
  };
}

// --- it must never make a failing request worse ---------------------------------

test('a throwing db never propagates', async () => {
  // Counter-example: awaiting the insert without a catch — a DB outage would turn
  // every failed generation into a crashed handler, on the exact requests least
  // able to absorb it.
  const db = { insertGenerationFailure: async () => { throw new Error('db down'); } };
  const r = await quietly(() => recordGenerationFailure({ db }, { endpoint: 'chat', error: new Error('x') }));
  assert.strictEqual(r, false);
});

test('a synchronously throwing db never propagates', async () => {
  const db = { insertGenerationFailure: () => { throw new Error('sync boom'); } };
  const r = await quietly(() => recordGenerationFailure({ db }, { endpoint: 'chat' }));
  assert.strictEqual(r, false);
});

test('a missing db, missing deps, or missing method is a silent no-op', async () => {
  // The unapplied-migration and no-Supabase cases. Neither should be an error.
  for (const deps of [undefined, null, {}, { db: null }, { db: {} }]) {
    // eslint-disable-next-line no-await-in-loop
    const r = await quietly(() => recordGenerationFailure(deps, { endpoint: 'chat' }));
    assert.strictEqual(r, false, JSON.stringify(deps));
  }
});

test('called with no arguments at all, it still resolves', async () => {
  assert.strictEqual(await quietly(() => recordGenerationFailure()), false);
});

// --- the row carries what a diagnosis needs ---------------------------------------

test('the row carries endpoint, phase, model and the error', async () => {
  const db = fakeDb();
  const err = new Error('Overloaded');
  err.name = 'APIError';
  err.status = 529;
  await quietly(() => recordGenerationFailure({ db }, {
    sessionId: 's1',
    endpoint: 'fluency-drill',
    agent: 'agent_fluency_drill',
    model: 'claude-opus-5',
    phase: PHASE.STREAM,
    error: err,
    systemPromptChars: 24600,
  }));
  const row = db.rows[0];
  assert.strictEqual(row.sessionId, 's1');
  assert.strictEqual(row.endpoint, 'fluency-drill');
  assert.strictEqual(row.phase, 'stream');
  assert.strictEqual(row.errorName, 'APIError');
  assert.strictEqual(row.errorMessage, 'Overloaded');
  assert.strictEqual(row.statusCode, 529);
  // Scott's first hypothesis on #282 was context overflow, and the numbers ruled it
  // out by hand. The row should let the next person rule it out from the row.
  assert.strictEqual(row.systemPromptChars, 24600);
});

test('the error message is NOT truncated', () => {
  // The provider's own words are the entire point of the row. Counter-example:
  // slicing to 200 chars "to keep rows small", which is exactly the frugality that
  // makes the next incident undiagnosable all over again.
  const long = 'x'.repeat(5000);
  assert.strictEqual(describeError(new Error(long)).errorMessage.length, 5000);
});

test('provider follows migration 077 — NULL means Anthropic', async () => {
  // Scott read "provider is NULL on every row" as missing instrumentation. It is
  // the convention: NULL IS the record that Anthropic served the turn.
  const db = fakeDb();
  await quietly(() => recordGenerationFailure({ db }, { endpoint: 'chat' }));
  assert.strictEqual(db.rows[0].provider, null);
});

// --- describeError, on the unhappy path where `err` is anything at all -------------

test('describeError survives whatever was actually thrown', () => {
  assert.deepStrictEqual(describeError(null), { errorName: null, errorMessage: null, statusCode: null });
  assert.deepStrictEqual(describeError(undefined), { errorName: null, errorMessage: null, statusCode: null });
  assert.strictEqual(describeError('just a string').errorMessage, 'just a string');
  assert.strictEqual(describeError({ message: 'no name' }).errorMessage, 'no name');
  assert.strictEqual(describeError(42).errorMessage, '42');
});

test('describeError finds a status wherever the SDK put it', () => {
  assert.strictEqual(describeError({ status: 429 }).statusCode, 429);
  assert.strictEqual(describeError({ statusCode: 500 }).statusCode, 500);
  assert.strictEqual(describeError({ response: { status: 503 } }).statusCode, 503);
  assert.strictEqual(describeError({ status: 'nope' }).statusCode, null, 'a non-number is not a status');
});

// --- it is actually wired to the surface the report came from -----------------------

test('the fluency drill and probe chat both record on failure', () => {
  // #282 came from the drill's full-screen error. A recorder nothing calls is
  // exactly the invisible-failure problem it was built to end.
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'lib', f), 'utf8');
  // probe-v2.js is the FALL PILOT's path and was the last one still recording
  // nothing (pilot_hub.md, 2026-08-26). Its turn handler moved to
  // lib/probe/engine.js in refactor step 2 (2026-10-06), so that is the file read.
  for (const f of ['fluency-drill.js', 'probe-chat.js', 'probe/engine.js']) {
    assert.ok(read(f).includes('recordGenerationFailure('), `${f} must record failures`);
  }
});

test('the recorder is NOT awaited on the request path', () => {
  // The learner is already looking at an error; logging must not add latency to it.
  // Counter-example: `await recordGenerationFailure(...)` in a catch block.
  const fs = require('node:fs');
  const path = require('node:path');
  for (const f of ['fluency-drill.js', 'probe-chat.js', 'probe/engine.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', f), 'utf8');
    assert.ok(!/await\s+recordGenerationFailure\(/.test(src), `${f} must not await the recorder`);
  }
});
