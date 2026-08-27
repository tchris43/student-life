// Unit tests for the token-usage LATENCY + auto-capture additions.
//
// Two things are under test here, both new:
//   1. buildUsageRow() — the pure mapper from an Anthropic non-streaming
//      response + call metadata into a token_usage row. This is the seam that
//      lets callModelWithTool record usage for EVERY tool call without each
//      call site remembering to. Before this existed, 7 Anthropic call sites
//      (close-detector, probe-v2 decomposer + scorer, encoding-record A5,
//      fluency-cards judge, fluency-drill, curriculum-designer, probe-chat)
//      recorded nothing at all and were invisible in the cost table.
//   2. latency_ms — the speed axis. token_usage previously measured cost only,
//      so "make it faster" had no data behind it.
//
// Run: node --test tests/unit/token-usage-latency.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tokenUsage = require('../../token-usage.js');

// A minimal Anthropic non-streaming response, the shape callModelWithTool
// returns (messages.create with tool_choice forced).
function fakeResponse(overrides = {}) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-4-6',
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', id: 'tu_1', name: 'decompose_material', input: {} }],
    usage: {
      input_tokens: 1200,
      output_tokens: 340,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 8000,
    },
    ...overrides,
  };
}

// =====================================================================
// buildUsageRow — the auto-capture mapper
// =====================================================================

// Counter-example: fails if the mapper drops any of the four token buckets
// (a dropped cache_read would under-report the cheapest-but-largest bucket and
// make caching look like it isn't working), or if it fails to carry latencyMs.
test('buildUsageRow: maps all four token buckets + latency + endpoint', () => {
  const row = tokenUsage.buildUsageRow(fakeResponse(), {
    endpoint: 'decompose',
    sessionId: 'sess-1',
    latencyMs: 4200,
  });

  assert.strictEqual(row.endpoint, 'decompose');
  assert.strictEqual(row.sessionId, 'sess-1');
  assert.strictEqual(row.model, 'claude-sonnet-4-6');
  assert.strictEqual(row.inputTokens, 1200);
  assert.strictEqual(row.outputTokens, 340);
  assert.strictEqual(row.cacheCreationInputTokens, 0);
  assert.strictEqual(row.cacheReadInputTokens, 8000);
  assert.strictEqual(row.latencyMs, 4200);
});

// The whole point of auto-capture: a caller that forgets to pass an endpoint
// label still produces an ATTRIBUTABLE row rather than a silent nothing.
// Counter-example: fails if the fallback is dropped and the row lands as
// 'unknown', which would lump every un-labeled call site into one bucket and
// defeat the ranking the dashboard exists for.
test('buildUsageRow: falls back to the tool name when no endpoint given', () => {
  const row = tokenUsage.buildUsageRow(fakeResponse(), { latencyMs: 100 });
  assert.strictEqual(row.endpoint, 'decompose_material');
});

// Counter-example: fails if someone "simplifies" the model resolution to
// response.model only. A response without a model field would then record
// 'unknown' and its cost would silently compute to $0 (calcCost returns 0 for
// an unpriced model), making a real spend invisible.
test('buildUsageRow: falls back to the caller-supplied model', () => {
  const resp = fakeResponse();
  delete resp.model;
  const row = tokenUsage.buildUsageRow(resp, {
    endpoint: 'score',
    fallbackModel: 'claude-opus-4-6',
  });
  assert.strictEqual(row.model, 'claude-opus-4-6');
});

// Counter-example: fails if the mapper throws or returns a zero-filled row on
// a usage-less response. Recording zeros would be WORSE than recording nothing
// — it would look like a free call in the dashboard.
test('buildUsageRow: returns null when the response carries no usage', () => {
  assert.strictEqual(tokenUsage.buildUsageRow({ model: 'x' }, { endpoint: 'a' }), null);
  assert.strictEqual(tokenUsage.buildUsageRow(null, { endpoint: 'a' }), null);
  assert.strictEqual(tokenUsage.buildUsageRow(undefined, {}), null);
});

// latency is nullable on purpose — a caller with no timer must not poison the
// average with a 0. Counter-example: fails if latencyMs defaults to 0, which
// would drag every per-endpoint average toward zero and hide real slowness.
test('buildUsageRow: absent latency records as null, not 0', () => {
  const row = tokenUsage.buildUsageRow(fakeResponse(), { endpoint: 'score' });
  assert.strictEqual(row.latencyMs, null);
});

// Counter-example: fails if a non-finite latency (NaN from a bad subtraction,
// Infinity from a missing start time) reaches the DB column, which is an int.
test('buildUsageRow: rejects non-finite latency', () => {
  for (const bad of [NaN, Infinity, -Infinity, 'slow', {}]) {
    const row = tokenUsage.buildUsageRow(fakeResponse(), { endpoint: 'x', latencyMs: bad });
    assert.strictEqual(row.latencyMs, null, `expected null for ${String(bad)}`);
  }
});

// Counter-example: fails if fractional ms reach the int column (Postgres would
// reject or truncate inconsistently).
test('buildUsageRow: rounds fractional milliseconds', () => {
  const row = tokenUsage.buildUsageRow(fakeResponse(), { endpoint: 'x', latencyMs: 1234.7 });
  assert.strictEqual(row.latencyMs, 1235);
});

// =====================================================================
// aggregate — the latency half of the dashboard
// =====================================================================

const PRICES = {
  models: {
    'claude-sonnet-4-6': { input: 3.0, output: 15.0, cache_creation: 3.75, cache_read: 0.3 },
  },
};

function rowsWithLatency(latencies, endpoint = 'decompose') {
  return latencies.map((ms) => ({
    sessionId: 's1',
    endpoint,
    model: 'claude-sonnet-4-6',
    inputTokens: 100,
    outputTokens: 10,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    latencyMs: ms,
  }));
}

// Counter-example: fails if the average is computed over ALL rows rather than
// only the rows that actually carry a latency — legacy rows (every row written
// before migration 066) have null, and counting them as 0 would halve the
// reported average and make a slow endpoint look fine.
test('aggregate: latency average ignores rows with no latency', () => {
  const rows = [...rowsWithLatency([1000, 3000]), ...rowsWithLatency([null, null])];
  const agg = tokenUsage.aggregate(rows, PRICES);

  assert.strictEqual(agg.byEndpoint.decompose.latencyMsCount, 2);
  assert.strictEqual(agg.byEndpoint.decompose.latencyMsAvg, 2000);
});

// Counter-example: fails if p95 is implemented as a mean, or indexes off by
// one. p95 is the number that matters — the average hides the tail that users
// actually feel.
test('aggregate: p95 reports the tail, not the mean', () => {
  // 100 rows: ninety at 100ms, ten at 10_000ms. The slow decile is exactly the
  // shape a cost/latency audit needs to see — the mean flatters it badly.
  const rows = rowsWithLatency([...Array(90).fill(100), ...Array(10).fill(10_000)]);
  const agg = tokenUsage.aggregate(rows, PRICES);

  assert.strictEqual(agg.byEndpoint.decompose.latencyMsAvg, 1090); // mean looks tolerable
  assert.strictEqual(agg.byEndpoint.decompose.latencyMsP95, 10_000); // p95 tells the truth
});

// Nearest-rank means p95 always returns an OBSERVED value, never an
// interpolated one. Counter-example: fails if someone swaps in a linear
// interpolation, which on small samples invents a latency that never happened.
test('aggregate: p95 returns an observed sample, never an interpolated one', () => {
  const agg = tokenUsage.aggregate(rowsWithLatency([100, 200, 300]), PRICES);
  assert.ok(
    [100, 200, 300].includes(agg.byEndpoint.decompose.latencyMsP95),
    `p95 ${agg.byEndpoint.decompose.latencyMsP95} is not one of the observed samples`,
  );
});

// Counter-example: fails if an endpoint with zero timed rows reports 0 (which
// reads as "instant") instead of null (which reads as "not measured").
test('aggregate: an endpoint with no timed rows reports null, not 0', () => {
  const agg = tokenUsage.aggregate(rowsWithLatency([null, null]), PRICES);
  assert.strictEqual(agg.byEndpoint.decompose.latencyMsCount, 0);
  assert.strictEqual(agg.byEndpoint.decompose.latencyMsAvg, null);
  assert.strictEqual(agg.byEndpoint.decompose.latencyMsP95, null);
});

// Ranking by spend is the whole audit workflow — confirm per-endpoint split
// survives alongside the new latency fields.
// Counter-example: fails if the latency addition clobbers the cost aggregation.
test('aggregate: cost split by endpoint still works alongside latency', () => {
  const rows = [...rowsWithLatency([100], 'decompose'), ...rowsWithLatency([200], 'score')];
  const agg = tokenUsage.aggregate(rows, PRICES);

  assert.strictEqual(agg.byEndpoint.decompose.rowCount, 1);
  assert.strictEqual(agg.byEndpoint.score.rowCount, 1);
  assert.ok(agg.totals.totalCostUsd > 0);
});

// =====================================================================
// recordFromResponse — the chain callModelWithTool depends on
// =====================================================================

// Contract test for the shared surface. callModelWithTool calls
// recordFromResponse on every tool call; if that chain breaks, seven call sites
// go silently un-costed again with nothing failing loudly.
// Counter-example: fails if buildUsageRow stops feeding recordTokenUsage, or if
// the row shape drifts so the write produces a malformed line.
test('recordFromResponse: writes a parseable row end-to-end', () => {
  const csvPath = tokenUsage._csvPath;
  const before = fs.existsSync(csvPath) ? fs.readFileSync(csvPath, 'utf-8') : null;
  try {
    if (before !== null) fs.unlinkSync(csvPath);

    const wrote = tokenUsage.recordFromResponse(fakeResponse(), {
      endpoint: 'decompose',
      sessionId: 'contract-test-session',
      latencyMs: 4200,
    });
    assert.strictEqual(wrote, true);

    const rows = tokenUsage._parseCsvForTest(fs.readFileSync(csvPath, 'utf-8'));
    // Selected by the unique sessionId, NOT by position: every score-*/token-usage-*
    // test writes to this same global CSV and node runs test files in PARALLEL, so a
    // concurrent 'score' row lands between the write and the read and the last row is
    // not ours. Positional indexing made this a flake that blocked a real push
    // 2026-08-27. Assertions below are unchanged -- this removes the race, not the
    // coverage.
    const row = rows.find((r) => r.sessionId === 'contract-test-session');
    assert.ok(row, 'contract-test row not written');
    assert.strictEqual(row.endpoint, 'decompose');
    assert.strictEqual(row.sessionId, 'contract-test-session');
    assert.strictEqual(row.inputTokens, 1200);
    assert.strictEqual(row.cacheReadInputTokens, 8000);
    assert.strictEqual(row.latencyMs, 4200);
  } finally {
    // Restore whatever was there so a dev's local cost history isn't clobbered.
    if (before !== null) fs.writeFileSync(csvPath, before, 'utf-8');
    else if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
  }
});

// Counter-example: fails if a usage-less response starts writing a zero row,
// which would render a real billed call as free in the dashboard.
test('recordFromResponse: a usage-less response writes nothing', () => {
  assert.strictEqual(tokenUsage.recordFromResponse({ model: 'x' }, { endpoint: 'a' }), false);
});

// =====================================================================
// CSV round-trip + legacy backward compatibility
// =====================================================================

// The CSV is the local-dev / mock-mode path. A legacy file written before this
// change has 8 columns and no latency header.
// Counter-example: fails if readAllUsage assumes 9 columns — a legacy file
// would then parse latency out of nothing and either throw or produce NaN,
// breaking `/api/admin/token-usage` entirely on any dev machine with history.
test('readAllUsage: a legacy 8-column CSV row parses with latencyMs null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'summit-usage-'));
  const csvPath = path.join(dir, 'token-usage.csv');
  fs.writeFileSync(
    csvPath,
    'timestamp,session_id,endpoint,model,input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens\n'
      + '2026-08-01T00:00:00.000Z,sess-legacy,chat,claude-opus-4-6,100,20,0,50\n',
    'utf-8',
  );

  const rows = tokenUsage._parseCsvForTest(fs.readFileSync(csvPath, 'utf-8'));
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].endpoint, 'chat');
  assert.strictEqual(rows[0].inputTokens, 100);
  assert.strictEqual(rows[0].latencyMs, null);

  fs.rmSync(dir, { recursive: true, force: true });
});

// Counter-example: fails if the new column is appended to the header but not
// to the written line (or vice versa), which would shift every field by one on
// read — endpoint would be read as model, tokens as text, etc.
test('readAllUsage: a new 9-column CSV row round-trips latency', () => {
  const raw = tokenUsage._csvHeader
    + '2026-08-03T00:00:00.000Z,sess-new,decompose,claude-sonnet-4-6,1200,340,0,8000,4200\n';

  const rows = tokenUsage._parseCsvForTest(raw);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].endpoint, 'decompose');
  assert.strictEqual(rows[0].model, 'claude-sonnet-4-6');
  assert.strictEqual(rows[0].cacheReadInputTokens, 8000);
  assert.strictEqual(rows[0].latencyMs, 4200);
});
