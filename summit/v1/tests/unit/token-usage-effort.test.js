// Contract tests for `effort` on token_usage (migration 068).
//
// WHY THIS FILE EXISTS: the whole point of the column is to make a
// high-vs-lower scoring comparison SEPARABLE later. Every failure mode is
// silent — a wrong or missing value still writes a row, nothing throws, no
// existing test goes red, and you don't discover it until weeks of data turn
// out to be an undifferentiated pile. That is exactly the outcome the column
// was added to prevent, so the invariants get pinned here.
//
// Two specific traps:
//
//   1. THE SCORING PATH GOES THROUGH buildUsageRow. A4 scoring records via
//      recordFromResponse → buildUsageRow, NOT via recordTokenUsage directly.
//      ttft_ms is deliberately hardcoded null in that mapper, so it is a very
//      easy mistake to give `effort` the same treatment — which would make the
//      ONE endpoint this column exists for record null forever.
//
//   2. EMPTY STRING IS NOT NULL. An '' effort would read as a real (blank)
//      level in a GROUP BY and silently split the comparison into three
//      buckets instead of two.
//
// Run: node --test tests/unit/token-usage-effort.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tokenUsage = require('../../token-usage.js');

// Own temp CSV — `node --test` runs files concurrently and the other
// token-usage suites drive the same module. See token-usage-ttft.test.js.
function roundTrip(rows) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'summit-effort-'));
  const csvPath = path.join(dir, 'token-usage.csv');
  const prevMock = process.env.TEST_MOCK_ANTHROPIC;
  try {
    process.env.TEST_MOCK_ANTHROPIC = '1';
    tokenUsage._setCsvPathForTest(csvPath);
    for (const r of rows) tokenUsage.recordTokenUsage(r);
    return tokenUsage._parseCsvForTest(fs.readFileSync(csvPath, 'utf-8'));
  } finally {
    tokenUsage._setCsvPathForTest();
    fs.rmSync(dir, { recursive: true, force: true });
    if (prevMock === undefined) delete process.env.TEST_MOCK_ANTHROPIC;
    else process.env.TEST_MOCK_ANTHROPIC = prevMock;
  }
}

// =====================================================================
// Trap 1 — the scoring path
// =====================================================================

// Counter-example: fails if buildUsageRow hardcodes `effort: null` the way it
// (correctly) does for ttftMs. A4 scoring is the only reason this column
// exists and it records through this mapper — so that one-character
// "consistency" fix would silently defeat the entire feature while every other
// test stayed green.
test('buildUsageRow: carries meta.effort — the A4 scoring path depends on it', () => {
  const response = {
    model: 'claude-sonnet-4-6',
    content: [{ type: 'tool_use', id: 'tu_1', name: 'record_score', input: {} }],
    usage: { input_tokens: 10658, output_tokens: 1921 },
  };

  const row = tokenUsage.buildUsageRow(response, {
    endpoint: 'score',
    latencyMs: 82000,
    effort: 'medium',
  });
  assert.strictEqual(row.effort, 'medium');

  // And absent meta.effort stays null rather than inventing a default — most
  // call sites never set the parameter and must not be recorded as 'high'.
  const unset = tokenUsage.buildUsageRow(response, { endpoint: 'score' });
  assert.strictEqual(unset.effort, null);
});

// =====================================================================
// Trap 2 — blank is not a level
// =====================================================================

// Counter-example: fails if the trim-to-null is dropped. An '' or '  ' value
// would survive into the table and GROUP BY effort would report a third
// phantom bucket, splitting the very comparison this column enables.
test('blank / whitespace effort normalizes to null, not an empty string', () => {
  for (const blank of ['', '   ', '\t']) {
    const [row] = roundTrip([
      { endpoint: 'score', model: 'claude-sonnet-4-6', effort: blank },
    ]);
    assert.strictEqual(row.effort, null, `effort=${JSON.stringify(blank)} must be null`);
  }

  // Non-string junk must not survive either.
  for (const junk of [123, {}, [], true]) {
    const [row] = roundTrip([
      { endpoint: 'score', model: 'claude-sonnet-4-6', effort: junk },
    ]);
    assert.strictEqual(row.effort, null, `effort=${JSON.stringify(junk)} must be null`);
  }
});

// Counter-example: fails if a real level stops round-tripping — e.g. the CSV
// column is written but not read, or read from the wrong index.
test('a real effort level round-trips intact', () => {
  const [row] = roundTrip([
    {
      endpoint: 'score',
      model: 'claude-sonnet-4-6',
      latencyMs: 52000,
      effort: 'medium',
    },
  ]);
  assert.strictEqual(row.effort, 'medium');
  // Neighbouring fields must be unharmed — catches an off-by-one column index.
  assert.strictEqual(row.endpoint, 'score');
  assert.strictEqual(row.latencyMs, 52000);
});

// =====================================================================
// CSV width compatibility — effort is the FOURTH appended column
// =====================================================================

// Counter-example: fails if effort is ever inserted mid-row instead of
// appended. Then every legacy row re-reads with its fields shifted — silent
// corruption of historical cost data, with no parse error to notice.
test('parseCsv: 8-, 9-, 10- and 11-column rows all parse without field shift', () => {
  const raw = [
    tokenUsage._csvHeader.trim(),
    '2026-06-01T00:00:00.000Z,sess-a,chat,claude-sonnet-4-6,100,10,0,50',
    '2026-08-01T00:00:00.000Z,sess-b,chat,claude-sonnet-4-6,200,20,0,60,5000',
    '2026-08-05T00:00:00.000Z,sess-c,chat,claude-sonnet-4-6,300,30,0,70,7000,900',
    '2026-08-06T00:00:00.000Z,sess-d,score,claude-sonnet-4-6,400,40,0,80,52000,,medium',
  ].join('\n');

  const rows = tokenUsage._parseCsvForTest(raw);
  assert.strictEqual(rows.length, 4);

  // Every pre-068 width: effort absent, everything else intact.
  for (const i of [0, 1, 2]) {
    assert.strictEqual(rows[i].effort, null, `row ${i} must have null effort`);
    assert.strictEqual(rows[i].endpoint, 'chat', `row ${i} endpoint must not shift`);
    assert.strictEqual(rows[i].model, 'claude-sonnet-4-6');
  }
  assert.strictEqual(rows[0].inputTokens, 100);
  assert.strictEqual(rows[1].latencyMs, 5000);
  assert.strictEqual(rows[2].ttftMs, 900);

  // Current width. Note ttft is EMPTY here on purpose: scoring is a blocking
  // call, so it legitimately has an effort but no time-to-first-token. That
  // combination must parse — it is the single most common real row shape this
  // column will ever see.
  assert.strictEqual(rows[3].endpoint, 'score');
  assert.strictEqual(rows[3].latencyMs, 52000);
  assert.strictEqual(rows[3].ttftMs, null);
  assert.strictEqual(rows[3].effort, 'medium');
});

// =====================================================================
// The config guard — a typo must never reach Anthropic
// =====================================================================

// Counter-example: fails if resolveAgent4Effort passes unknown values through.
// An unrecognized effort is a 400 from Anthropic, and a 400 here is not
// cosmetic: it burns BOTH scoring attempts, so the learner's session ends with
// no score card. A config typo must degrade to the shipped default instead.
test('resolveAgent4Effort: unknown values fall back to high, never pass through', () => {
  const server = require('../../server.js');
  const prev = process.env.AGENT4_EFFORT;
  try {
    // Unset → the shipped default. Leaving AGENT4_EFFORT alone changes nothing.
    delete process.env.AGENT4_EFFORT;
    assert.strictEqual(server.resolveAgent4Effort(), 'high');

    // Every accepted level, including case/whitespace tolerance.
    for (const [input, want] of [
      ['low', 'low'], ['medium', 'medium'], ['high', 'high'], ['max', 'max'],
      ['  MEDIUM  ', 'medium'], ['Low', 'low'],
    ]) {
      process.env.AGENT4_EFFORT = input;
      assert.strictEqual(server.resolveAgent4Effort(), want, `input=${input}`);
    }

    // Typos, junk, and — critically — 'xhigh', which is a REAL Anthropic level
    // but only on Opus 4.7+; on the Sonnet 4.6 model A4 uses it is a 400.
    for (const bad of ['xhigh', 'higher', 'HIGHEST', 'true', '9', 'medium-ish']) {
      process.env.AGENT4_EFFORT = bad;
      assert.strictEqual(
        server.resolveAgent4Effort(), 'high',
        `AGENT4_EFFORT='${bad}' must fall back to high, not reach Anthropic`,
      );
    }
  } finally {
    if (prev === undefined) delete process.env.AGENT4_EFFORT;
    else process.env.AGENT4_EFFORT = prev;
  }
});
