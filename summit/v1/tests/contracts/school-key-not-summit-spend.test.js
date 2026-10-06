// @covers M10, M5
//
// CONTRACT — rows with school_own_key = true never count as Summit spend.
//
// A school on its own AI key pays the subscription only (ruling #117); its usage
// landed on the school's account. Every place Summit sums its own spend must leave
// those rows out — and must never PRICE them (calcCost falls back to Opus rates for
// a model it does not know, e.g. an OpenAI model, which would invent a bill).
//
// PINS, in plain words:
//   1. the learner spend cap: the latest migration that (re)defines
//      subscription_period_spend excludes school_own_key rows (110 today), and
//      db.getPeriodSpendUsd reads exactly that function
//   2. the cost dashboard: readAllUsage maps school_own_key; aggregate() leaves those
//      rows out of totalCostUsd, avgCostPerSession, every traffic bucket, byModel and
//      byEndpoint, and reports them only as a separate unpriced token count
//   3. the class-cost script (scripts/cost_per_student.js) selects school_own_key and
//      drops those rows before projecting a bill
//
// COUNTER-EXAMPLES: a later migration that redefines subscription_period_spend without
// the clause; aggregate() pricing a school row; the script forgetting the column.
//
// Run: node --test tests/contracts/school-key-not-summit-spend.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const V1 = path.join(__dirname, '..', '..');
const tokenUsage = require('../../token-usage.js');
const db = require('../../db.js');

test('1a. the newest definition of subscription_period_spend excludes school-key rows', () => {
  const dir = path.join(V1, 'migrations');
  const defining = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
    .filter((f) => /CREATE OR REPLACE FUNCTION public\.subscription_period_spend/
      .test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.ok(defining.length > 0);
  const newest = defining[defining.length - 1];
  const sql = fs.readFileSync(path.join(dir, newest), 'utf8');
  assert.match(sql, /COALESCE\(t\.school_own_key, false\) = false/, `${newest} must exclude school_own_key rows`);
});

test('1b. getPeriodSpendUsd reads the cap through subscription_period_spend', async () => {
  const seen = [];
  db.__setMockClient({ rpc: async (name, args) => { seen.push({ name, args }); return { data: 1.5, error: null }; } });
  try {
    const v = await db.getPeriodSpendUsd('u1', '2026-10-01T00:00:00Z');
    assert.equal(v, 1.5);
    assert.equal(seen[0].name, 'subscription_period_spend');
  } finally { db.__setMockClient(null); }
});

const PRICES = { models: { 'claude-sonnet-4-6': { input: 3, output: 15, cache_write: 3.75, cache_read: 0.3 } }, _fallback_model: 'claude-sonnet-4-6' };
const row = (over) => ({
  sessionId: 's1', endpoint: 'chat', model: 'claude-sonnet-4-6',
  inputTokens: 1000, outputTokens: 1000, cacheCreationInputTokens: 0, cacheReadInputTokens: 0,
  latencyMs: 10, ttftMs: null, effort: null, isTest: false, isInternal: false, isAnonymous: false,
  createdAt: '2026-10-06', ...over,
});

test('2a. readAllUsage maps school_own_key', async () => {
  const original = db.listTokenUsage;
  const origEnabled = db.isEnabled;
  db.isEnabled = () => true;
  db.listTokenUsage = async () => [
    { session_id: 's1', endpoint: 'chat', model: 'm', school_own_key: true, is_test: false },
    { session_id: 's2', endpoint: 'chat', model: 'm', is_test: false },
  ];
  try {
    const rows = await tokenUsage.readAllUsage();
    assert.equal(rows[0].schoolOwnKey, true);
    assert.equal(rows[1].schoolOwnKey, false);
  } finally { db.listTokenUsage = original; db.isEnabled = origEnabled; }
});

test('2b. aggregate() never prices or counts a school-key row as Summit spend', () => {
  const summitOnly = tokenUsage.aggregate([row({ sessionId: 's1' })], PRICES);
  const withSchool = tokenUsage.aggregate([
    row({ sessionId: 's1' }),
    row({ sessionId: 's2', model: 'gpt-unknown-model', schoolOwnKey: true }),
  ], PRICES);
  assert.equal(withSchool.totals.totalCostUsd, summitOnly.totals.totalCostUsd);
  assert.equal(withSchool.avgCostPerSession, summitOnly.avgCostPerSession);
  assert.deepEqual(withSchool.traffic, summitOnly.traffic);
  assert.deepEqual(withSchool.byModel, summitOnly.byModel);
  assert.deepEqual(withSchool.byEndpoint, summitOnly.byEndpoint);
  assert.equal(withSchool.sessionCount, summitOnly.sessionCount);
  assert.deepEqual(withSchool.schoolKeyUsage, {
    rowCount: 1, inputTokens: 1000, outputTokens: 1000, cacheCreationInputTokens: 0, cacheReadInputTokens: 0,
  });
  assert.ok(!('costUsd' in withSchool.schoolKeyUsage), 'school-key usage is never priced');
});

test('3. the class-cost script selects school_own_key and drops those rows', () => {
  const src = fs.readFileSync(path.join(V1, 'scripts', 'cost_per_student.js'), 'utf8');
  assert.match(src, /'session_id,endpoint,model,[^']*school_own_key[^']*'/);
  assert.match(src, /r\.school_own_key !== true/);
});
