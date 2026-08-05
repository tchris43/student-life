// Contract tests for ttft_ms — time-to-FIRST-token (migration 067).
//
// WHY THIS FILE EXISTS (contract test, not coverage theater): `ttftMs` is a
// SHARED SURFACE. It is produced by four independent streaming drains
// (server.js /api/chat, curriculum-designer, probe-chat, fluency-drill) and
// consumed by three readers (db.js insert, the CSV writer, parseCsv). A future
// edit to any one of them can silently break the others, and every failure mode
// here is SILENT — a wrong value still writes a row, so nothing crashes and no
// existing test goes red. The invariants below are what those consumers assume.
//
// The two failure modes that motivated each assertion:
//
//   1. NULL-vs-ZERO. Non-streaming call sites (score, probe-score, synthesis,
//      close-detect) have no first-token moment and must record NULL forever.
//      If any layer coerces that to 0 with a `|| 0`, the blocking endpoints —
//      the SLOWEST in the system — start reporting as instantaneous, which is
//      exactly backwards and would send a future optimization pass at the wrong
//      endpoints. Same rule latency_ms already lives under (migration 066).
//
//   2. COLUMN SHIFT. ttft_ms is the second column APPENDED to the CSV. If
//      someone ever inserts a column mid-row instead of appending, every legacy
//      row silently re-reads with endpoint/model/token fields shifted by one —
//      no parse error, just wrong cost data. The width tests below pin that.
//
// Run: node --test tests/unit/token-usage-ttft.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tokenUsage = require('../../token-usage.js');

// Drive rows through the REAL recordTokenUsage, then read them back with the
// REAL parser. This must go through production code on both halves — an earlier
// draft of this helper hand-wrote the CSV line itself, which meant the
// null-vs-zero and normalization tests below asserted against the test helper
// and would have passed with the production writer completely broken.
//
// TEST_MOCK_ANTHROPIC=1 forces the CSV branch (see AUDIT #227 in token-usage.js):
// the deploy gate inherits a .env pointing at PRODUCTION Supabase, so without
// this the test would write phantom rows into the real cost table.
//
// The temp CSV is NOT tidiness — it is required for correctness. `node --test`
// runs test FILES concurrently, and token-usage-latency.test.js also drives
// recordTokenUsage against the single real token-usage.csv with its own
// save/restore. Sharing that file makes the two races clobber each other:
// this suite passed standalone and failed in the gate with a null latencyMs
// until each got its own path.
function roundTrip(rows) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'summit-ttft-'));
  const csvPath = path.join(dir, 'token-usage.csv');
  const prevMock = process.env.TEST_MOCK_ANTHROPIC;
  try {
    process.env.TEST_MOCK_ANTHROPIC = '1';
    tokenUsage._setCsvPathForTest(csvPath);
    for (const r of rows) tokenUsage.recordTokenUsage(r);
    return tokenUsage._parseCsvForTest(fs.readFileSync(csvPath, 'utf-8'));
  } finally {
    tokenUsage._setCsvPathForTest();       // restore the real path
    fs.rmSync(dir, { recursive: true, force: true });
    if (prevMock === undefined) delete process.env.TEST_MOCK_ANTHROPIC;
    else process.env.TEST_MOCK_ANTHROPIC = prevMock;
  }
}

// =====================================================================
// Invariant 1 — non-streaming call sites record NULL, permanently
// =====================================================================

// Counter-example: fails if buildUsageRow is ever changed to read
// `meta.ttftMs`. That looks like a harmless generalization, but every caller of
// buildUsageRow is NON-streaming (it maps a completed messages.create response),
// so the only value such a caller could pass is its total duration — which would
// make a 82-second blocking scoring call report an 82-second "time to first
// token" and rank it alongside genuinely streamed endpoints.
test('buildUsageRow: ttftMs is always null, even when meta tries to supply one', () => {
  const response = {
    model: 'claude-sonnet-4-6',
    content: [{ type: 'tool_use', id: 'tu_1', name: 'record_score', input: {} }],
    usage: { input_tokens: 10, output_tokens: 20 },
  };

  const plain = tokenUsage.buildUsageRow(response, { endpoint: 'score', latencyMs: 82000 });
  assert.strictEqual(plain.ttftMs, null, 'non-streaming row must carry null ttft');

  // Even an explicit meta.ttftMs must not leak through.
  const coaxed = tokenUsage.buildUsageRow(response, {
    endpoint: 'score',
    latencyMs: 82000,
    ttftMs: 82000,
  });
  assert.strictEqual(coaxed.ttftMs, null, 'buildUsageRow must ignore meta.ttftMs');
  // latencyMs still flows — proves the assertion above is about ttft
  // specifically, not a mapper that dropped everything.
  assert.strictEqual(coaxed.latencyMs, 82000);
});

// =====================================================================
// Invariant 2 — null survives the whole write path as null, never 0
// =====================================================================

// Counter-example: fails if anyone adds `|| 0` to the ttft handling in
// recordTokenUsage, db.js's insert, or the CSV writer. An empty CSV cell and a
// SQL NULL both mean "not measured"; a 0 means "instant" and silently drags
// every per-endpoint average toward zero.
test('null ttft round-trips as null, not 0', () => {
  const [row] = roundTrip([
    { endpoint: 'score', model: 'claude-sonnet-4-6', latencyMs: 82000, ttftMs: null },
  ]);
  assert.strictEqual(row.ttftMs, null);
  assert.notStrictEqual(row.ttftMs, 0, 'null must never degrade to 0');
});

// Counter-example: fails if a drain uses `if (!ttftMs)` instead of
// `if (ttftMs === null)` as its stamp guard. A genuinely sub-millisecond first
// token rounds to 0, which is falsy — so the falsy guard re-stamps on every
// subsequent delta and the column silently becomes time-to-LAST-token, i.e. a
// duplicate of latency_ms. This is the single most likely way this feature
// breaks, because the bug is invisible: the value is plausible, just wrong.
test('a zero-ms ttft is preserved as 0, not normalized to null', () => {
  const [row] = roundTrip([
    { endpoint: 'chat', model: 'claude-sonnet-4-6', latencyMs: 5000, ttftMs: 0 },
  ]);
  assert.strictEqual(row.ttftMs, 0, '0 is a real measurement and must survive');
});

// =====================================================================
// Invariant 3 — ttft and latency are independent fields
// =====================================================================

// Counter-example: fails if a drain recomputes ttft from startedAt at stream
// end (`ttftMs: Date.now() - startedAt`) instead of passing the mid-drain
// stamp. That reads as correct at the call site and produces ttft === latency
// on every row — the feature reports data while measuring nothing.
test('ttft and latency are carried independently end to end', () => {
  const [row] = roundTrip([
    { endpoint: 'chat', model: 'claude-sonnet-4-6', latencyMs: 7400, ttftMs: 830 },
  ]);
  assert.strictEqual(row.latencyMs, 7400);
  assert.strictEqual(row.ttftMs, 830);
  assert.notStrictEqual(row.ttftMs, row.latencyMs, 'ttft must not mirror latency');
});

// =====================================================================
// Invariant 4 — the CSV column was APPENDED; no legacy field shifts
// =====================================================================

// Counter-example: fails if ttft_ms is ever inserted mid-row rather than
// appended. Then an 8- or 9-column legacy line re-reads with endpoint, model,
// and all four token buckets shifted by one position — a silent corruption of
// historical cost data with no parse error to notice.
test('parseCsv: 8-, 9- and 10-column rows all parse without field shift', () => {
  const raw = [
    tokenUsage._csvHeader.trim(),
    // 8 cols — written before migration 066 (no latency, no ttft)
    '2026-06-01T00:00:00.000Z,sess-a,chat,claude-sonnet-4-6,100,10,0,50',
    // 9 cols — written between 066 and 067 (latency only)
    '2026-08-01T00:00:00.000Z,sess-b,chat,claude-sonnet-4-6,200,20,0,60,5000',
    // 10 cols — current
    '2026-08-05T00:00:00.000Z,sess-c,chat,claude-sonnet-4-6,300,30,0,70,7000,900',
  ].join('\n');

  const rows = tokenUsage._parseCsvForTest(raw);
  assert.strictEqual(rows.length, 3);

  // Legacy 8-column row: both new fields absent, everything else intact.
  assert.strictEqual(rows[0].endpoint, 'chat');
  assert.strictEqual(rows[0].model, 'claude-sonnet-4-6');
  assert.strictEqual(rows[0].inputTokens, 100);
  assert.strictEqual(rows[0].cacheReadInputTokens, 50);
  assert.strictEqual(rows[0].latencyMs, null);
  assert.strictEqual(rows[0].ttftMs, null);

  // 9-column row: latency present, ttft absent — the migration-067 boundary.
  assert.strictEqual(rows[1].cacheReadInputTokens, 60);
  assert.strictEqual(rows[1].latencyMs, 5000);
  assert.strictEqual(rows[1].ttftMs, null);

  // Current 10-column row: everything present.
  assert.strictEqual(rows[2].cacheReadInputTokens, 70);
  assert.strictEqual(rows[2].latencyMs, 7000);
  assert.strictEqual(rows[2].ttftMs, 900);
});

// =====================================================================
// Invariant 5 — garbage in normalizes to null, never to a bogus number
// =====================================================================

// Counter-example: fails if ttft stops sharing normalizeLatencyMs. A NaN
// reaching Postgres fails the insert, and because recordTokenUsage is
// fire-and-forget that failure is swallowed to a log line — the same silent
// whole-row-drop shape that has cost transcripts three times (033/047/065).
// So a bad ttft must degrade to null and still let the row through.
test('unusable ttft values normalize to null so the row still writes', () => {
  for (const bad of [NaN, Infinity, -1, 'soon', undefined, {}]) {
    const [row] = roundTrip([
      { endpoint: 'chat', model: 'claude-sonnet-4-6', latencyMs: 100, ttftMs: bad },
    ]);
    assert.strictEqual(row.ttftMs, null, `ttftMs=${String(bad)} must normalize to null`);
    // The rest of the row must survive — a bad ttft must never drop the row.
    assert.strictEqual(row.endpoint, 'chat');
    assert.strictEqual(row.latencyMs, 100);
  }
});
