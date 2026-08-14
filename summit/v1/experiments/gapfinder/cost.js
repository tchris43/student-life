// cost.js — price a run from its recorded `usage`, and keep a spend ledger.
//
// Every replay run prints its own cost and appends to results/_ledger.json, so
// spend against a budget is visible without anyone reconstructing it later.
// Prices are per MTok. Cache writes bill at 1.25x input, cache reads at 0.1x.
// AUDIT: these rates are hardcoded. If Anthropic repricing lands, update here —
// a stale rate silently under-reports the ledger rather than erroring.
const fs = require('fs');
const path = require('path');

const PRICES = {
  'claude-haiku-4-5': { in: 1, out: 5 },
  'claude-sonnet-4-6': { in: 3, out: 15 },
  'claude-sonnet-5': { in: 3, out: 15 },
  // Agent 1 and Agent 3 run on Opus 4.6 (agent_models, verified 2026-08-12).
  // It was missing here, so every A1/A3 replay priced at exactly $0.00 — the
  // two most expensive agents billed as free against the spend ceiling.
  'claude-opus-4-6': { in: 5, out: 25 },
  'claude-opus-4-8': { in: 5, out: 25 },
  // The Master Decomposer moved here 2026-08-13 (ecd5dc0). Added when the
  // decompose-diff rig started routing through this ledger — without it every
  // decompose comparison would have thrown at pricing time, which is the loud
  // failure priceFor is designed for, but it would have thrown AFTER the Opus
  // call was already paid for.
  'claude-opus-5': { in: 5, out: 25 },
};

// AUDIT: an unknown model MUST throw, never price at zero. Returning 0 for a
// model we don't have a rate for is silent under-reporting in the one direction
// that matters: it makes the ledger — and any budget built on it — believe an
// expensive run was free. A loud failure at the moment a model is added is the
// whole point; a stale rate is a bug, a missing rate must not be survivable.
function priceFor(model) {
  const p = PRICES[model];
  if (!p) {
    throw new Error(
      `cost.js: no price for model "${model}". Add it to PRICES — do not let it bill as $0. `
      + `Known: ${Object.keys(PRICES).join(', ')}`,
    );
  }
  return p;
}

function rowCost(row) {
  const u = row.usage;
  if (!u) return 0; // no call was made — genuinely free, unlike an unknown model
  const p = priceFor(row.model);
  // Chained variants pay for a second, tiny classifier call. Bill it, or the
  // ledger under-reports exactly the variant whose cost question was asked.
  let extra = 0;
  if (row.chainUsage) {
    const cp = row.chainModel ? priceFor(row.chainModel) : p;
    const cu = row.chainUsage;
    extra = ((cu.input_tokens || 0) * cp.in
      + (cu.cache_creation_input_tokens || 0) * cp.in * 1.25
      + (cu.cache_read_input_tokens || 0) * cp.in * 0.1
      + (cu.output_tokens || 0) * cp.out) / 1e6;
  }
  // Batch API bills at 50% of standard rates.
  const discount = row.viaBatch ? 0.5 : 1;
  return extra + discount * (
    (u.input_tokens || 0) * p.in
    + (u.cache_creation_input_tokens || 0) * p.in * 1.25
    + (u.cache_read_input_tokens || 0) * p.in * 0.1
    + (u.output_tokens || 0) * p.out
  ) / 1e6;
}

function summarize(run) {
  let total = 0;
  let calls = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  const perVariant = {};
  for (const row of run.results) {
    if (!row.usage) continue;
    const c = rowCost(row);
    total += c;
    calls += 1;
    cacheRead += row.usage.cache_read_input_tokens || 0;
    cacheWrite += row.usage.cache_creation_input_tokens || 0;
    perVariant[row.variant] = (perVariant[row.variant] || 0) + c;
  }
  const hitRate = (cacheRead + cacheWrite) ? cacheRead / (cacheRead + cacheWrite) : 0;
  return { total, calls, perVariant, cacheHitRate: hitRate, viaBatch: run.viaBatch };
}

// Append to the ledger and report spend inside the trailing budget window.
function record(resultsDir, run, budget = { dollars: 3, days: 14 }) {
  const s = summarize(run);
  const file = path.join(resultsDir, '_ledger.json');
  const ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { budget, entries: [] };
  ledger.budget = budget;
  ledger.entries.push({
    runId: run.runId,
    at: run.finishedAt || run.startedAt,
    label: run.label || null,
    calls: s.calls,
    cost: Number(s.total.toFixed(4)),
    viaBatch: !!run.viaBatch,
    cacheHitRate: Number(s.cacheHitRate.toFixed(3)),
  });
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2));

  const cutoff = Date.now() - budget.days * 86400000;
  const window = ledger.entries.filter((e) => Date.parse(e.at) >= cutoff);
  const spent = window.reduce((a, e) => a + e.cost, 0);
  return { ...s, windowSpent: spent, windowRuns: window.length, budget };
}

module.exports = { PRICES, rowCost, summarize, record };
