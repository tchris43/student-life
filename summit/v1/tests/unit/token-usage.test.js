// Unit tests for token-usage.js — cost calculation + aggregation + CSV write.
// Pure-function tests where possible; the CSV-write test uses a temp file.
//
// Run: node --test tests/unit/token-usage.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');

const tokenUsage = require('../../token-usage.js');

// For the in-process integration test at the bottom. Mock Anthropic + (assumed)
// no Supabase env → recordTokenUsage takes the CSV path. Set before requiring
// server so the mock client is wired at load. Mirrors paywall-gate.test.js.
process.env.TEST_MOCK_ANTHROPIC = '1';
const db = require('../../db.js');
const { app } = require('../../server.js');

// Sample price table — matches the shape of model-prices.json. Tests pin
// specific numbers so a future price-table edit doesn't silently break the
// formula.
const PRICES = {
  _fallback_model: 'claude-opus-4-6',
  models: {
    'claude-opus-4-6': {
      input: 15.0,
      output: 75.0,
      cache_creation: 18.75,
      cache_read: 1.5,
    },
    'claude-sonnet-4-6': {
      input: 3.0,
      output: 15.0,
      cache_creation: 3.75,
      cache_read: 0.3,
    },
    'claude-haiku-4-5': {
      input: 1.0,
      output: 5.0,
      cache_creation: 1.25,
      cache_read: 0.1,
    },
  },
};

// =====================================================================
// calcCost — the load-bearing formula
// =====================================================================

// Test 1: known model, all four token types contribute.
// Counter-example: this fails if anyone forgets to divide by 1_000_000
// (would produce a number ~1M× too big), or forgets to add one of the
// four buckets (would produce a number missing that bucket's contribution).
test('calcCost: opus, all four token buckets non-zero', () => {
  const usage = {
    model: 'claude-opus-4-6',
    inputTokens: 1_000_000,        // → $15.00
    outputTokens: 1_000_000,       // → $75.00
    cacheCreationInputTokens: 1_000_000, // → $18.75
    cacheReadInputTokens: 1_000_000,     // → $1.50
  };
  const cost = tokenUsage.calcCost(usage, PRICES);
  // Sum: 15 + 75 + 18.75 + 1.50 = 110.25
  assert.strictEqual(Math.round(cost * 100) / 100, 110.25);
});

// Test 2: small realistic counts (a typical chat exchange).
// Counter-example: this fails if the formula uses chars-per-token instead
// of dividing by 1_000_000.
test('calcCost: realistic chat — 5k input, 500 output, opus', () => {
  const usage = {
    model: 'claude-opus-4-6',
    inputTokens: 5000,
    outputTokens: 500,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
  };
  const cost = tokenUsage.calcCost(usage, PRICES);
  // 5000 * 15 / 1e6 + 500 * 75 / 1e6 = 0.075 + 0.0375 = 0.1125
  assert.strictEqual(Math.round(cost * 10000) / 10000, 0.1125);
});

// Test 3: zero tokens → zero cost (first-call / cold-start case).
test('calcCost: zero tokens returns zero cost', () => {
  const usage = {
    model: 'claude-opus-4-6',
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
  };
  assert.strictEqual(tokenUsage.calcCost(usage, PRICES), 0);
});

// Test 4: unknown model falls back to default model in prices file.
// Counter-example: this fails if the fallback lookup is removed or if the
// fallback model name itself is not present in prices.models.
test('calcCost: unknown model falls back to _fallback_model rates', () => {
  const usage = {
    model: 'claude-totally-fake-9-0',
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
  };
  // Falls back to opus-4-6: 1e6 input * 15 / 1e6 = $15.00
  assert.strictEqual(tokenUsage.calcCost(usage, PRICES), 15);
});

// Test 4b: a DATED model id (the shape the Anthropic SDK actually returns,
// e.g. claude-haiku-4-5-20251001) must price at its own family's rate via a
// longest-prefix match -- NOT at the _fallback_model rate.
// Counter-example: this fails if calcCost resolves rates by exact key only;
// the dated id misses 'claude-haiku-4-5' and falls through to opus-4-6,
// returning $15.00 instead of $1.00 (15x overstatement). That was the live
// bug: 816 real token_usage rows carry the dated Haiku id.
test('calcCost: dated model id resolves to its family rate, not the fallback', () => {
  const usage = {
    model: 'claude-haiku-4-5-20251001',
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
  };
  // Haiku 4.5: 1e6 input * 1.00 / 1e6 = $1.00
  assert.strictEqual(tokenUsage.calcCost(usage, PRICES), 1);
});

// Test 4c: a bare known id is unaffected by the prefix rung.
// Counter-example: fails if the exact-key rung is dropped AND the prefix rung
// is written to require a non-empty suffix. (Note: exact-vs-prefix ORDER is
// unobservable -- an exact key is its own longest prefix -- so this pins the
// result, not the order.)
test('calcCost: bare known model id still prices exactly', () => {
  const usage = {
    model: 'claude-haiku-4-5',
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
  };
  assert.strictEqual(tokenUsage.calcCost(usage, PRICES), 1);
});

// Test 4d: CONTRACT TEST on calcCost's rate resolution. Consumers
// (token-usage.js aggregate + aggregateForSession, and the admin
// /api/admin/token-usage endpoint that renders both) all assume:
// exact key -> longest `-`-bounded prefix -> _fallback_model.
// Counter-example: fails if the prefix pick is not the LONGEST match, if the
// `-` boundary is dropped (a longer digit-suffixed id would wrongly inherit),
// if a null/undefined model throws instead of falling back, or if the
// fallback rung is removed.
test('calcCost: contract -- exact, then longest prefix, then _fallback_model', () => {
  const prices = {
    _fallback_model: 'fb',
    models: {
      fb: { input: 100 },
      'a-1': { input: 2 },
      'a-1-2': { input: 3 },
      'a-1-2-3': { input: 4 },
    },
  };
  const at = (model) =>
    tokenUsage.calcCost({ model, inputTokens: 1_000_000 }, prices);

  // rung 1 -- an exact key prices at its own rate, not a neighbour's
  assert.strictEqual(at('a-1'), 2, 'exact key must price exactly');
  // rung 2 -- longest prefix wins over shorter prefixes
  assert.strictEqual(at('a-1-2-3-9'), 4, 'longest prefix must win');
  assert.strictEqual(at('a-1-2-9'), 3, 'next-longest prefix must win');
  // the `-` boundary -- a longer id that merely shares characters must NOT
  // inherit the shorter key's rate
  assert.strictEqual(at('a-12'), 100, 'prefix must end at a - boundary');
  // rung 3 -- no prefix at all falls back
  assert.strictEqual(at('zzz'), 100, 'unknown model must hit _fallback_model');
  // a missing/null model must not throw; it falls back
  assert.strictEqual(at(undefined), 100, 'missing model must fall back, not throw');
  assert.strictEqual(at(null), 100, 'null model must fall back, not throw');
});

// Test 5: snake_case input keys (DB rows) work too.
// Counter-example: this fails if calcCost only reads camelCase fields.
test('calcCost: accepts snake_case fields (DB shape)', () => {
  const usage = {
    model: 'claude-opus-4-6',
    input_tokens: 1_000_000,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };
  assert.strictEqual(tokenUsage.calcCost(usage, PRICES), 15);
});

// Test 6: cache_read is much cheaper than input — proves we're not just
// adding all four buckets at the same rate.
// Counter-example: if cache_read used the input price instead, this would
// produce $15 instead of $1.50.
test('calcCost: cache_read is priced separately from input', () => {
  const usage = {
    model: 'claude-opus-4-6',
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 1_000_000,
  };
  assert.strictEqual(tokenUsage.calcCost(usage, PRICES), 1.5);
});

// =====================================================================
// aggregate — admin endpoint summaries
// =====================================================================

test('aggregate: empty rows produce zeroes everywhere', () => {
  const agg = tokenUsage.aggregate([], PRICES);
  assert.strictEqual(agg.totals.rowCount, 0);
  assert.strictEqual(agg.totals.totalCostUsd, 0);
  assert.strictEqual(agg.sessionCount, 0);
  assert.strictEqual(agg.avgCostPerSession, 0);
});

test('aggregate: per-model + per-endpoint + session counts', () => {
  const rows = [
    {
      sessionId: 's1',
      endpoint: 'chat',
      model: 'claude-opus-4-6',
      inputTokens: 1_000_000,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    },
    {
      sessionId: 's1',
      endpoint: 'audit',
      model: 'claude-opus-4-6',
      inputTokens: 0,
      outputTokens: 1_000_000,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    },
    {
      sessionId: 's2',
      endpoint: 'chat',
      model: 'claude-sonnet-4-6',
      inputTokens: 1_000_000,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    },
  ];
  const agg = tokenUsage.aggregate(rows, PRICES);

  // Total cost: 15 (opus 1M input) + 75 (opus 1M output) + 3 (sonnet 1M input) = $93
  assert.strictEqual(agg.totals.totalCostUsd, 93);
  assert.strictEqual(agg.totals.rowCount, 3);
  assert.strictEqual(agg.sessionCount, 2);

  // Per-model: opus has 2 rows + $90, sonnet has 1 row + $3.
  assert.strictEqual(agg.byModel['claude-opus-4-6'].rowCount, 2);
  assert.strictEqual(agg.byModel['claude-opus-4-6'].costUsd, 90);
  assert.strictEqual(agg.byModel['claude-sonnet-4-6'].costUsd, 3);

  // Per-endpoint: chat 2 rows ($18), audit 1 row ($75).
  assert.strictEqual(agg.byEndpoint.chat.rowCount, 2);
  assert.strictEqual(agg.byEndpoint.chat.costUsd, 18);
  assert.strictEqual(agg.byEndpoint.audit.costUsd, 75);
});

// Test: aggregateForSession returns the per-call list AND filters correctly.
// Counter-example: this fails if aggregateForSession returns ALL rows instead
// of filtering to the session_id.
test('aggregateForSession: filters to one session and exposes per-call list', () => {
  const rows = [
    {
      sessionId: 's1',
      endpoint: 'chat',
      model: 'claude-opus-4-6',
      inputTokens: 1000,
      outputTokens: 100,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    },
    {
      sessionId: 's2',
      endpoint: 'chat',
      model: 'claude-opus-4-6',
      inputTokens: 999_999_999,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    },
  ];
  const agg = tokenUsage.aggregateForSession(rows, 's1', PRICES);
  assert.strictEqual(agg.totals.rowCount, 1);
  assert.strictEqual(agg.calls.length, 1);
  assert.strictEqual(agg.calls[0].endpoint, 'chat');
  // s2's cost ($14,999.99...) must NOT contribute to s1's totals.
  assert.ok(agg.totals.totalCostUsd < 1, 'session s1 should be way under $1');
});

// =====================================================================
// recordTokenUsage — CSV fallback path
// =====================================================================
//
// We can't easily redirect the module's TOKEN_USAGE_CSV constant from the
// outside, so we exercise the CSV fallback by deleting the existing file
// (if any), running a write, and reading it back. This is the same pattern
// used in production when SUPABASE_URL is unset (deploy-gate test environment).

test('recordTokenUsage: writes header + row to CSV when DB is disabled', () => {
  // Precondition: the deploy-gate test environment has SUPABASE_URL unset.
  // If a real env is in play, skip — we don't want to write to a real DB.
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) {
    return; // skip — DB is enabled, this test path doesn't apply
  }

  const csvPath = tokenUsage._csvPath;
  // Snapshot existing content (if any) so we restore after.
  let snapshot = null;
  if (fs.existsSync(csvPath)) {
    snapshot = fs.readFileSync(csvPath, 'utf-8');
    fs.unlinkSync(csvPath);
  }

  try {
    tokenUsage.recordTokenUsage({
      sessionId: 'test-session-abc',
      endpoint: 'chat',
      model: 'claude-opus-4-6',
      inputTokens: 1234,
      outputTokens: 567,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 89,
    });

    assert.ok(fs.existsSync(csvPath), 'CSV file should be created');
    const content = fs.readFileSync(csvPath, 'utf-8');
    const lines = content.split('\n').filter((l) => l.trim());
    assert.strictEqual(lines.length, 2, 'header + one data row');
    assert.strictEqual(lines[0], tokenUsage._csvHeader.trim());
    // Data row should contain our values.
    assert.ok(lines[1].includes('test-session-abc'));
    assert.ok(lines[1].includes('chat'));
    assert.ok(lines[1].includes('claude-opus-4-6'));
    assert.ok(lines[1].includes('1234'));
    assert.ok(lines[1].includes('567'));
    assert.ok(lines[1].includes('89'));
  } finally {
    // Restore prior content so we don't leave test data behind.
    if (snapshot !== null) {
      fs.writeFileSync(csvPath, snapshot, 'utf-8');
    } else if (fs.existsSync(csvPath)) {
      fs.unlinkSync(csvPath);
    }
  }
});

// =====================================================================
// CONTRACT TESTS — the two invariants the 2026-08-03 cost-leak fix pins
// (#227 mock-mode never touches the DB, #229 synthetic rows are excluded
// from the dashboard by default). These guard a shared surface that more
// than one consumer reads, against a future edit that never re-runs the
// blast-radius grep. Both stub db.* directly so they hold regardless of
// whether a real Supabase env is present.
// =====================================================================

// #227. THE invariant: with Supabase fully configured (db.isEnabled() true —
// the exact condition that caused the leak, because the unit tests spawn the
// app in-process under a .env pointing at PRODUCTION), mock mode must still
// never hand a row to the DB.
// Counter-example: drop the `&& process.env.TEST_MOCK_ANTHROPIC !== '1'`
// clause from token-usage.js recordTokenUsage → dbWrites becomes 1 → fails.
test('CONTRACT #227: mock mode never writes token usage to the DB, even when Supabase is enabled', () => {
  const originalIsEnabled = db.isEnabled;
  const originalRecord = db.recordTokenUsage;
  let dbWrites = 0;

  db.isEnabled = () => true;
  db.recordTokenUsage = () => { dbWrites++; return true; };

  const csvPath = tokenUsage._csvPath;
  let snapshot = fs.existsSync(csvPath) ? fs.readFileSync(csvPath, 'utf-8') : null;

  try {
    assert.strictEqual(process.env.TEST_MOCK_ANTHROPIC, '1', 'precondition: mock mode on');
    tokenUsage.recordTokenUsage({
      sessionId: 'rs-contract-227',
      endpoint: 'chat',
      model: 'claude-sonnet-4-6',
      inputTokens: 12455,
      outputTokens: 4,
    });
    assert.strictEqual(dbWrites, 0, 'mock-mode row must NOT reach the DB');
  } finally {
    db.isEnabled = originalIsEnabled;
    db.recordTokenUsage = originalRecord;
    // The row fell through to the CSV; restore so we leave nothing behind.
    if (snapshot !== null) fs.writeFileSync(csvPath, snapshot, 'utf-8');
    else if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
  }
});

// #229. The dashboard's default must be REAL USAGE ONLY — a synthetic batch
// must not be able to read as a user surge again. The opt-in must still expose
// everything, so the true all-in bill is never unreachable.
// Counter-example: flip readAllUsage's default to includeTest = true, or drop
// the .filter → the first assertion sees 2 rows → fails.
test('CONTRACT #229: readAllUsage excludes is_test rows by default, includes them on opt-in', async () => {
  const originalIsEnabled = db.isEnabled;
  const originalList = db.listTokenUsage;

  db.isEnabled = () => true;
  db.listTokenUsage = async () => ([
    { session_id: 'real-1', endpoint: 'chat', model: 'claude-sonnet-4-6',
      input_tokens: 5000, output_tokens: 400, cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0, is_test: false, created_at: '2026-08-01T00:00:00Z' },
    { session_id: 'rs-synthetic-1', endpoint: 'chat', model: 'claude-sonnet-4-6',
      input_tokens: 12455, output_tokens: 4, cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0, is_test: true, created_at: '2026-08-01T00:00:01Z' },
  ]);

  try {
    const real = await tokenUsage.readAllUsage();
    assert.strictEqual(real.length, 1, 'default read must exclude synthetic rows');
    assert.strictEqual(real[0].sessionId, 'real-1');

    const all = await tokenUsage.readAllUsage({ includeTest: true });
    assert.strictEqual(all.length, 2, 'opt-in must expose synthetic rows');
    assert.strictEqual(all[1].isTest, true, 'is_test must survive the camelCase mapping');
  } finally {
    db.isEnabled = originalIsEnabled;
    db.listTokenUsage = originalList;
  }
});

// #229 / migration 073. CONTRACT ON THE TRAFFIC SPLIT — the invariant every
// consumer of aggregate().traffic relies on, pinned at creation time.
//
// The whole point of the split is that "how many outside users" and "what did we
// spend" are DIFFERENT numbers off DIFFERENT buckets. Three rules make that true,
// and each has its own counter-example:
//   1. is_internal NULL is `unknown`, NEVER `real`. Counter-example: map it with
//      `=== true` (so null becomes false) in readAllUsage, or fold unknown into
//      real in trafficBucketOf → realBucket.rowCount becomes 2 → fails.
//   2. Synthetic WINS over the internal axis. Counter-example: reorder
//      trafficBucketOf to test isInternal before isTest → the synthetic row
//      lands in `internal` → fails.
//   3. totals stay ALL-IN over the rows read, so pre-073 consumers are unmoved.
//      Counter-example: "fix" totals to count only traffic.real → 45332-style
//      undercount → the totals assertion fails.
test('CONTRACT #229: aggregate splits traffic and never counts unknown as real', async () => {
  const originalIsEnabled = db.isEnabled;
  const originalList = db.listTokenUsage;

  const base = {
    endpoint: 'chat', model: 'claude-sonnet-4-6',
    input_tokens: 1000, output_tokens: 100,
    cache_creation_input_tokens: 0, cache_read_input_tokens: 0,
    created_at: '2026-08-01T00:00:00Z',
  };

  db.isEnabled = () => true;
  db.listTokenUsage = async () => ([
    { ...base, session_id: 'outside-1', is_test: false, is_internal: false },
    { ...base, session_id: 'ours-1', is_test: false, is_internal: true },
    // Unattributable — a pre-auth session. The row that #229 must not launder.
    { ...base, session_id: 'may-legacy-1', is_test: false, is_internal: null },
    // Migration 074 — signed-out Demo Mode. Its own bucket, NOT real: Taylor's
    // own demo runs take the same path, so folding it into real re-creates #227.
    { ...base, session_id: 'demo-anon-1', is_test: false, is_internal: null, is_anonymous: true },
    // Synthetic AND flagged internal: rule 2 says synthetic wins anyway.
    { ...base, session_id: 'rs-1', is_test: true, is_internal: true },
  ]);

  try {
    const prices = tokenUsage.loadPrices();

    const rows = await tokenUsage.readAllUsage();
    assert.strictEqual(rows.length, 4, 'default read still drops synthetic (063 contract)');

    const agg = tokenUsage.aggregate(rows, prices);

    // Rule 1 — unknown and anonymous are each their own bucket.
    assert.strictEqual(agg.traffic.real.rowCount, 1, 'only the confirmed outside row is real');
    assert.strictEqual(agg.traffic.real.sessionCount, 1);
    assert.strictEqual(agg.traffic.internal.rowCount, 1);
    assert.strictEqual(agg.traffic.unknown.rowCount, 1, 'null is_internal must stay unknown');
    // Migration 074. Counter-example: drop the isAnonymous branch from
    // trafficBucketOf → the demo row falls through to unknown → this fails.
    assert.strictEqual(agg.traffic.anonymous.rowCount, 1, 'signed-out Demo Mode is its own bucket');
    assert.strictEqual(agg.traffic.anonymous.sessionCount, 1);

    // Rule 3 — the spend number covers every counted row, not just the real one.
    assert.strictEqual(agg.totals.rowCount, 4, 'totals stay all-in over the rows read');
    assert.strictEqual(agg.totals.inputTokens, 4000);
    assert.ok(
      agg.totals.totalCostUsd > agg.traffic.real.costUsd,
      'spend must exceed the outside-user slice — that gap IS the #227 finding'
    );

    // Rule 2 — synthetic wins, and only shows up on the opt-in read.
    assert.strictEqual(agg.traffic.synthetic.rowCount, 0, 'no synthetic row in a default read');
    const allAgg = tokenUsage.aggregate(
      await tokenUsage.readAllUsage({ includeTest: true }), prices
    );
    assert.strictEqual(allAgg.traffic.synthetic.rowCount, 1, 'is_test beats is_internal=true');
    assert.strictEqual(allAgg.traffic.internal.rowCount, 1, 'the synthetic row must not double-count');

    // The raw Set must never survive into the JSON response.
    assert.strictEqual(agg.traffic.real._sessionIds, undefined, 'session Set must be stripped');
  } finally {
    db.isEnabled = originalIsEnabled;
    db.listTokenUsage = originalList;
  }
});

// =====================================================================
// readAllUsage — round-trip via CSV
// =====================================================================

test('readAllUsage: round-trips written rows when DB is disabled', async () => {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) {
    return; // skip — DB is enabled
  }
  const csvPath = tokenUsage._csvPath;
  let snapshot = null;
  if (fs.existsSync(csvPath)) {
    snapshot = fs.readFileSync(csvPath, 'utf-8');
    fs.unlinkSync(csvPath);
  }

  try {
    tokenUsage.recordTokenUsage({
      sessionId: 'roundtrip-1',
      endpoint: 'chat',
      model: 'claude-opus-4-6',
      inputTokens: 10,
      outputTokens: 20,
      cacheCreationInputTokens: 30,
      cacheReadInputTokens: 40,
    });
    tokenUsage.recordTokenUsage({
      sessionId: 'roundtrip-2',
      endpoint: 'audit',
      model: 'claude-sonnet-4-6',
      inputTokens: 100,
      outputTokens: 200,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    });

    const rows = await tokenUsage.readAllUsage();
    assert.strictEqual(rows.length, 2);
    assert.strictEqual(rows[0].sessionId, 'roundtrip-1');
    assert.strictEqual(rows[0].inputTokens, 10);
    assert.strictEqual(rows[0].cacheReadInputTokens, 40);
    assert.strictEqual(rows[1].endpoint, 'audit');
    assert.strictEqual(rows[1].model, 'claude-sonnet-4-6');
  } finally {
    if (snapshot !== null) {
      fs.writeFileSync(csvPath, snapshot, 'utf-8');
    } else if (fs.existsSync(csvPath)) {
      fs.unlinkSync(csvPath);
    }
  }
});

// =====================================================================
// Mock-mode integration: chat call records a token-usage row
// =====================================================================
//
// This verifies the wiring in server.js — when a /api/chat request lands,
// a token-usage row is written. Uses the real mock server already started
// by run-gate.js (TEST_MOCK_ANTHROPIC=1), and the CSV fallback path since
// the gate environment has SUPABASE_URL unset.

test('integration: mock /api/chat writes a token-usage CSV row', async () => {
  // CSV is only written when Supabase is unconfigured (else recordTokenUsage
  // routes to the DB — nothing to assert on disk). Skip in a DB-configured env.
  if (db.isEnabled()) return;

  // HERMETIC: spawn the app on an ephemeral port. The old version fetched
  // localhost:3000 and trusted whatever answered — so a stray dev server (DB mode)
  // made it false-fail. Spawning our own mock-mode instance removes that coupling.
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const port = server.address().port;
  try {
    const csvPath = tokenUsage._csvPath;
    const priorLines = fs.existsSync(csvPath)
      ? fs.readFileSync(csvPath, 'utf-8').split('\n').filter((l) => l.trim()).length
      : 0;

    const sessionId = 'token-test-' + Date.now();
    const res = await fetch(`http://localhost:${port}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], sessionId }),
    });
    const body = await res.text();
    assert.ok(body.includes('"type":"done"'), 'mock chat should complete');

    // The CSV write is fire-and-forget — POLL for the row instead of a fixed
    // sleep. The old `setTimeout(100)` raced under suite load (real flake source).
    let after = '';
    for (let i = 0; i < 100; i += 1) {
      after = fs.existsSync(csvPath) ? fs.readFileSync(csvPath, 'utf-8') : '';
      if (after.includes(sessionId)) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const afterLines = after.split('\n').filter((l) => l.trim()).length;
    assert.ok(afterLines > priorLines, 'a new row should be appended');
    assert.ok(after.includes(sessionId), 'the new row should reference our session id');
    assert.ok(after.includes('chat'), 'endpoint should be chat');
  } finally {
    server.close();
  }
});

// #350. THE invariant this file did not have: mock mode is NOT the only way a
// unit test reaches recordTokenUsage. A test that deliberately CLEARS
// TEST_MOCK_ANTHROPIC to exercise a real branch behind a mocked Anthropic
// client (tests/unit/call-model-with-tool-streaming.test.js does exactly this,
// by design) still runs under a .env pointing at PRODUCTION Supabase — so
// before this contract every gate run inserted its stub usage into the real
// cost table as is_test=false. 7,410 such rows accumulated between 2026-08-12
// and 2026-09-01, all carrying the stub's fixed 10-in/20-out token counts.
//
// The fix is two-layered on purpose. THIS test covers layer 1 (the row never
// reaches the DB) and asserts layer 2 only through isSyntheticTraffic(), because
// the CSV a harness run actually falls through to has no is_test column to read
// (see CSV_HEADER in token-usage.js). Layer 2 is asserted on a real built row by
// the third #350 test below, which is DB-bound and can inspect it.
//
// Counter-example: drop `isTestHarness()` from either the DB-routing guard or
// isSyntheticTraffic() in token-usage.js → the matching assertion fails.
test('CONTRACT #350: a usage write under the test harness never reaches the DB and is flagged is_test', () => {
  const originalIsEnabled = db.isEnabled;
  const originalRecord = db.recordTokenUsage;
  const originalMock = process.env.TEST_MOCK_ANTHROPIC;
  const rowsHandedToDb = [];

  db.isEnabled = () => true;
  db.recordTokenUsage = (row) => { rowsHandedToDb.push(row); return true; };

  // Reproduce the real condition: the app's mock-response short-circuit is OFF
  // (that is the whole reason the streaming test clears it), yet we are still
  // inside `node --test`.
  delete process.env.TEST_MOCK_ANTHROPIC;

  const csvPath = tokenUsage._csvPath;
  const snapshot = fs.existsSync(csvPath) ? fs.readFileSync(csvPath, 'utf-8') : null;

  try {
    assert.ok(
      tokenUsage.isSyntheticTraffic(),
      'a run under the test harness must count as synthetic even with mock mode off'
    );
    tokenUsage.recordTokenUsage({
      sessionId: null,
      endpoint: 'decompose-runner',
      model: 'claude-haiku-4-5',
      inputTokens: 10,
      outputTokens: 20,
    });
    assert.strictEqual(rowsHandedToDb.length, 0, 'harness row must NOT reach the DB');
  } finally {
    if (originalMock === undefined) delete process.env.TEST_MOCK_ANTHROPIC;
    else process.env.TEST_MOCK_ANTHROPIC = originalMock;
    db.isEnabled = originalIsEnabled;
    db.recordTokenUsage = originalRecord;
    if (snapshot !== null) fs.writeFileSync(csvPath, snapshot, 'utf-8');
    else if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
  }
});

// The counter-invariant, and the reason the routing guard checks isTestHarness()
// rather than isSyntheticTraffic(): SUMMIT_SYNTHETIC_TRAFFIC marks an eval that
// makes REAL, BILLED Anthropic calls. That spend MUST keep reaching the DB —
// flagged is_test=true so it stays out of the dashboard's default, but present
// so the true all-in bill is reachable via { includeTest: true }.
//
// Counter-example: widen the #350 guard to `!isSyntheticTraffic()` → dbWrites
// becomes 0 and every eval's real spend silently stops being recorded.
test('CONTRACT #350: a real-spend synthetic eval still writes to the DB, flagged is_test', () => {
  const originalIsEnabled = db.isEnabled;
  const originalRecord = db.recordTokenUsage;
  const originalMock = process.env.TEST_MOCK_ANTHROPIC;
  const originalHarness = process.env.SUMMIT_TEST_HARNESS;
  const originalNodeTest = process.env.NODE_TEST_CONTEXT;
  // Snapshotted like the rest: an eval workflow legitimately exports this in the
  // shell, and deleting it unconditionally would strip it for every later test
  // in this process.
  const originalSynthetic = process.env.SUMMIT_SYNTHETIC_TRAFFIC;
  const rowsHandedToDb = [];

  db.isEnabled = () => true;
  db.recordTokenUsage = (row) => { rowsHandedToDb.push(row); return true; };

  // An eval script: real calls (mock off), not a test runner (harness signals
  // cleared), explicitly opted into the synthetic label.
  delete process.env.TEST_MOCK_ANTHROPIC;
  delete process.env.SUMMIT_TEST_HARNESS;
  delete process.env.NODE_TEST_CONTEXT;
  process.env.SUMMIT_SYNTHETIC_TRAFFIC = '1';

  try {
    tokenUsage.recordTokenUsage({
      sessionId: null,
      endpoint: 'eval-fluency-card-judge',
      model: 'claude-sonnet-4-6',
      inputTokens: 4210,
      outputTokens: 380,
    });
    assert.strictEqual(rowsHandedToDb.length, 1, 'billed eval spend must still be recorded');
    assert.strictEqual(rowsHandedToDb[0].isTest, true, 'and must be flagged synthetic');
  } finally {
    if (originalSynthetic === undefined) delete process.env.SUMMIT_SYNTHETIC_TRAFFIC;
    else process.env.SUMMIT_SYNTHETIC_TRAFFIC = originalSynthetic;
    if (originalMock === undefined) delete process.env.TEST_MOCK_ANTHROPIC;
    else process.env.TEST_MOCK_ANTHROPIC = originalMock;
    if (originalHarness === undefined) delete process.env.SUMMIT_TEST_HARNESS;
    else process.env.SUMMIT_TEST_HARNESS = originalHarness;
    if (originalNodeTest === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = originalNodeTest;
    db.isEnabled = originalIsEnabled;
    db.recordTokenUsage = originalRecord;
  }
});

// ---------------------------------------------------------------------------
// The third door: a test file run as a PLAIN SCRIPT.
// ---------------------------------------------------------------------------
// #350 closed two doors into the production cost table and named this one open
// in its own AUDIT: NODE_TEST_CONTEXT "is NOT set when a test file is run as a
// plain script". `node summit/v1/tests/unit/foo.test.js` still executes every
// test in the file -- node's test API works outside the runner -- but neither
// harness signal fires, so the row routes to the DB as learner traffic.
//
// This is not hypothetical. 216 stub rows (10 in / 20 out, latency 1ms) landed
// in production token_usage as is_test=false between 2026-09-03 and 2026-09-08,
// across decompose_source, synthesis and decompose-runner, in 18 bursts of 12 --
// the signature of one test file run 18 times by hand while the decompose
// streaming work was being debugged. #350's fix had already shipped on 09-01;
// every one of those runs went around it through this door.
//
// The signal is the ENTRY POINT, not an env var, because an env var is the thing
// a hand-run has no opportunity to set. A file under a `tests/` directory is
// never production's entry point: Render starts summit/v1/server.js.
//
// Counter-example: delete the entryPointIsATestFile() clause from isTestHarness()
// in token-usage.js -> this test fails, because the row reaches the DB.
test('CONTRACT: a test file run as a plain script never writes to production token_usage', () => {
  const originalIsEnabled = db.isEnabled;
  const originalRecord = db.recordTokenUsage;
  const originalMock = process.env.TEST_MOCK_ANTHROPIC;
  const originalHarness = process.env.SUMMIT_TEST_HARNESS;
  const originalNodeTest = process.env.NODE_TEST_CONTEXT;
  const rowsHandedToDb = [];

  db.isEnabled = () => true;
  db.recordTokenUsage = (row) => { rowsHandedToDb.push(row); return true; };

  // Reproduce a hand-run exactly: mock mode off (the streaming test clears it),
  // and NEITHER harness signal present, because nothing set them.
  delete process.env.TEST_MOCK_ANTHROPIC;
  delete process.env.SUMMIT_TEST_HARNESS;
  delete process.env.NODE_TEST_CONTEXT;

  const csvPath = tokenUsage._csvPath;
  const snapshot = fs.existsSync(csvPath) ? fs.readFileSync(csvPath, 'utf-8') : null;

  try {
    assert.ok(
      tokenUsage.isTestHarness(),
      'a file under tests/ as the entry point must read as the test harness'
    );
    tokenUsage.recordTokenUsage({
      sessionId: null,
      endpoint: 'decompose-runner',
      model: 'claude-haiku-4-5',
      inputTokens: 10,
      outputTokens: 20,
    });
    assert.strictEqual(
      rowsHandedToDb.length, 0,
      'a hand-run test row must NOT reach the production cost table'
    );
  } finally {
    if (originalMock === undefined) delete process.env.TEST_MOCK_ANTHROPIC;
    else process.env.TEST_MOCK_ANTHROPIC = originalMock;
    if (originalHarness === undefined) delete process.env.SUMMIT_TEST_HARNESS;
    else process.env.SUMMIT_TEST_HARNESS = originalHarness;
    if (originalNodeTest === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = originalNodeTest;
    db.isEnabled = originalIsEnabled;
    db.recordTokenUsage = originalRecord;
    if (snapshot !== null) fs.writeFileSync(csvPath, snapshot, 'utf-8');
    else if (fs.existsSync(csvPath)) fs.unlinkSync(csvPath);
  }
});

// The counter-invariant, and the reason the signal is scoped to `tests/` rather
// than to "is there a .test.js anywhere in argv": PRODUCTION must keep recording.
// server.js is the entry point on Render, and a row from it has to reach the DB
// or real learner spend silently stops being billed -- the #350 AUDIT's own worry
// about NODE_ENV, pointed at this signal instead.
//
// Counter-example: widen entryPointIsATestFile() to match any path containing
// 'test' -> a deploy from a checkout under any such directory stops recording.
test('CONTRACT: a production entry point still records to the DB', () => {
  const originalIsEnabled = db.isEnabled;
  const originalRecord = db.recordTokenUsage;
  const originalMock = process.env.TEST_MOCK_ANTHROPIC;
  const originalHarness = process.env.SUMMIT_TEST_HARNESS;
  const originalNodeTest = process.env.NODE_TEST_CONTEXT;
  const rowsHandedToDb = [];

  db.isEnabled = () => true;
  db.recordTokenUsage = (row) => { rowsHandedToDb.push(row); return true; };
  delete process.env.TEST_MOCK_ANTHROPIC;
  delete process.env.SUMMIT_TEST_HARNESS;
  delete process.env.NODE_TEST_CONTEXT;

  try {
    assert.strictEqual(
      tokenUsage._entryPointIsATestFile('/opt/render/project/src/summit/v1/server.js'),
      false,
      "Render's entry point must never read as a test file"
    );
    assert.strictEqual(
      tokenUsage._entryPointIsATestFile('C:\\Users\\taych\\projects\\student-life\\summit\\v1\\server.js'),
      false,
      'a Windows production path must not read as a test file either'
    );
    assert.strictEqual(
      tokenUsage._entryPointIsATestFile('/app/summit/v1/tests/unit/call-model-with-tool-streaming.test.js'),
      true,
      'a file under tests/ must read as a test file'
    );
    assert.strictEqual(
      tokenUsage._entryPointIsATestFile('C:\\repo\\summit\\v1\\tests\\unit\\foo.test.js'),
      true,
      'and so must the Windows-separator form -- this is where it is actually run'
    );
    assert.strictEqual(
      tokenUsage._entryPointIsATestFile('/app/summit/v1/lib/latest-tests-report.js'),
      false,
      "a path merely CONTAINING 'tests' is not under a tests/ directory"
    );
  } finally {
    if (originalMock === undefined) delete process.env.TEST_MOCK_ANTHROPIC;
    else process.env.TEST_MOCK_ANTHROPIC = originalMock;
    if (originalHarness === undefined) delete process.env.SUMMIT_TEST_HARNESS;
    else process.env.SUMMIT_TEST_HARNESS = originalHarness;
    if (originalNodeTest === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = originalNodeTest;
    db.isEnabled = originalIsEnabled;
    db.recordTokenUsage = originalRecord;
  }
});
