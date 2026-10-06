#!/usr/bin/env node
// summit/v1/scripts/cost_per_student.js
//
// IN ONE LINE: derive p50 / p95 / worst-case Anthropic cost per student from the
// `token_usage` history already in Supabase, and project a class-sized bill --
// without generating a single new API call.
//
// WHY THIS EXISTS
// The load-rehearsal question "what does a 150-student CS111 section cost?" is
// answerable for $0 from 30 days of real sessions. Generating synthetic load to
// find out would cost money AND pollute the very table the answer comes from.
//
// STRICTLY READ-ONLY. This script issues SELECTs and nothing else. It must never
// gain a write path -- it reads the table every cost decision rests on.
//
// USAGE
//   node scripts/cost_per_student.js                 # 30 days, class of 150
//   node scripts/cost_per_student.js --days=60 --class=200
//   node scripts/cost_per_student.js --json          # machine-readable
//
// Requires SUPABASE_URL + SUPABASE_SERVICE_KEY in .env (same as server.js).

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// ============================================================
// Config
// ============================================================

const args = process.argv.slice(2);
function flag(name, fallback) {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : fallback;
}
const DAYS = Number(flag('days', 30));
const CLASS_SIZE = Number(flag('class', 150));
const AS_JSON = args.includes('--json');

const PRICES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'model-prices.json'), 'utf-8')
);

// token_usage.model carries BOTH bare ids ('claude-haiku-4-5') and dated ones
// ('claude-haiku-4-5-20251001'), while model-prices.json keys only the bare form.
// This resolves the dated form by longest-prefix match.
//
// HISTORY, because this comment used to say the opposite and misled a later read
// (2026-09-16): when this script was written, token-usage.js:calcCost did an EXACT
// match and fell through to _fallback_model (opus-4-6, $15/$75), pricing every
// dated-Haiku row ~15x too high, and this script existed partly to report that
// delta. That was FIXED on 2026-09-01 in 08dacd4 -- calcCost now resolves dated
// ids through ratesForModel()'s own longest-prefix rung, and the two functions
// use the same resolution order deliberately. There is no live discrepancy to
// report any more. KEEP THE TWO IN SYNC: if either changes its resolution order,
// this script and the dashboard start disagreeing about the same row.
function ratesFor(model) {
  if (PRICES.models[model]) return PRICES.models[model];
  const prefix = Object.keys(PRICES.models)
    .filter((k) => model.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  if (prefix) return PRICES.models[prefix];
  return PRICES.models[PRICES._fallback_model];
}

function costOf(row, rates) {
  return (
    ((row.input_tokens || 0) * (rates.input || 0) +
      (row.output_tokens || 0) * (rates.output || 0) +
      (row.cache_creation_input_tokens || 0) * (rates.cache_creation || 0) +
      (row.cache_read_input_tokens || 0) * (rates.cache_read || 0)) /
    1e6
  );
}

// ============================================================
// Row classification
// ============================================================

// AUDIT: a KNOWN pollution source with CONFIRMED attribution (#350), not a
// heuristic guess. tests/unit/call-model-with-tool-streaming.test.js:28 deletes
// TEST_MOCK_ANTHROPIC -- correctly, since it needs callModelWithTool's real
// branch behind a mock Anthropic *client* -- but that is exactly the env var
// the #227 DB guard in token-usage.js keys off, so the guard never fires while
// the test still loads a .env pointing at production. Proven by spying on
// db.recordTokenUsage inside that test: reverted, it emits the production burst
// signature exactly (1 decompose-runner + 1 synthesis + 10 decompose_source,
// claude-haiku-4-5, is_test=false); fixed, zero writes with db.isEnabled()
// still true.
//
// The writer IS the deploy gate, so the count climbs on every machine until the
// fix lands on main -- 7,014 -> 7,050 -> 7,554 observed within hours on
// 2026-09-01, around 75% of the 30-day row count. The rows carry no real tokens
// so they cost nothing, but they destroy any calls-per-session or throughput
// read. Excluded here and COUNTED, so the exclusion is reported, not hidden.
//
// session_id IS NULL is the third clause because a headless carve has no
// session, and all observed stub rows carry it. It excludes nothing intended
// and rules out any real learner row that happens to total 10/20 tokens.
//
// SUNSET: once migrations/099_token_usage_test_harness_backfill.sql is applied
// these rows carry is_test=true and the ordinary filter catches them. Keep this
// predicate as a belt for pre-backfill snapshots and for any stragglers written
// between the backfill and the fix reaching every machine.
function isTestStub(r) {
  return r.model === 'claude-haiku-4-5'
    && r.input_tokens === 10
    && r.output_tokens === 20
    && r.session_id === null;
}

// AUDIT: server.js:1710 records `endpoint: options.endpoint` and
// `sessionId: options.sessionId` from the same options bag, so a call site that
// omits the label omits the session too -- and buildUsageRow then falls back to
// the FORCED TOOL'S NAME for endpoint. An endpoint that is a tool name is
// therefore exactly an unlabeled call site, which is why every name below is
// snake_case (tool naming) while attributed endpoints are kebab-case (hand-set).
//
// The split matters for the per-student number: MATERIAL-side work runs ONCE per
// professor upload and amortizes across the whole class (negligible per student),
// while LEARNER-side work runs per turn and belongs in the per-student cost even
// though no session_id ties it there. Getting this backwards moves the class
// projection by the size of the carve -- ~$1 against ~$32.
const UNATTRIBUTED_LEARNER_SIDE = ['probe_meta'];
const UNATTRIBUTED_MATERIAL_SIDE = [
  'decompose_source', 'decompose', 'decompose-runner',
  'triage_leaves', 'concept_tagger', 'ocr_page', 'synthesis',
  // Added 2026-09-01 after the UNCLASSIFIED branch below flagged it on a later
  // run -- it did not exist in the first 30-day window. Material-side: it carves
  // a professor's uploaded probe material, so it runs once per upload and
  // amortizes across the class rather than per student. That the loud branch
  // caught a genuinely new call site is the point of having it.
  'probe_decompose',
];

// ============================================================
// Fetch -- paged, read-only
// ============================================================

async function fetchAll(sb, table, columns, sinceIso) {
  const PAGE = 1000;
  const out = [];
  // AUDIT: Supabase caps a single select at 1000 rows and returns the cap
  // SILENTLY -- no error, just a short array. Paging until a short page is the
  // only way to know the read was complete; a single unpaged select here would
  // quietly analyse the oldest 1000 rows and report a confident wrong number.
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from(table)
      .select(columns)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

// ============================================================
// Stats
// ============================================================

// Matches Postgres percentile_cont (linear interpolation) so this script
// reproduces the ad-hoc SQL the numbers were first derived with.
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function describe(values) {
  const s = [...values].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  return {
    n: s.length,
    mean: s.length ? sum / s.length : 0,
    p50: percentile(s, 0.5),
    p95: percentile(s, 0.95),
    max: s.length ? s[s.length - 1] : 0,
    total: sum,
  };
}

const usd = (n) => `$${n.toFixed(n < 1 ? 4 : 2)}`;

// ============================================================
// Main
// ============================================================

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    console.error('SUPABASE_URL / SUPABASE_SERVICE_KEY not set -- nothing to read.');
    process.exit(1);
  }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const sinceIso = new Date(Date.now() - DAYS * 86400000).toISOString();

  const [usage, sessions, materials] = await Promise.all([
    fetchAll(sb, 'token_usage',
      'session_id,endpoint,model,input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens,created_at,school_own_key',
      sinceIso),
    fetchAll(sb, 'sessions', 'session_id,material_id,created_at', sinceIso),
    fetchAll(sb, 'probe_materials', 'material_id,created_at', sinceIso),
  ]);

  // A probe session is one bound to an uploaded material -- the CS111 pilot
  // shape. Chat/architect/fluency sessions cost several times more and carry a
  // far longer tail, so mixing them in overstates the class bill badly.
  const probeSessionIds = new Set(
    sessions.filter((s) => s.material_id).map((s) => s.session_id)
  );

  const stubs = usage.filter(isTestStub);
  // Ruling #117: usage on a school's own AI key is the school's bill, not ours —
  // never part of the projection (and never priced: calcCost-style fallbacks would
  // charge an unknown vendor's model at Opus rates).
  const real = usage.filter((r) => !isTestStub(r) && r.school_own_key !== true);

  const bySession = new Map();
  let learnerSidePool = 0;
  let materialSidePool = 0;
  const unclassified = new Map();
  let dashboardCost = 0; // what calcCost's exact-match-then-fallback reports
  let trueCost = 0;

  for (const r of real) {
    const c = costOf(r, ratesFor(r.model));
    trueCost += c;
    dashboardCost += costOf(
      r,
      PRICES.models[r.model] || PRICES.models[PRICES._fallback_model]
    );

    if (r.session_id) {
      bySession.set(r.session_id, (bySession.get(r.session_id) || 0) + c);
    } else if (UNATTRIBUTED_LEARNER_SIDE.includes(r.endpoint)) {
      learnerSidePool += c;
    } else if (UNATTRIBUTED_MATERIAL_SIDE.includes(r.endpoint)) {
      materialSidePool += c;
    } else {
      // AUDIT: a NEW unlabeled call site lands here rather than being folded
      // into either pool. Loud on purpose -- guessing its side is exactly the
      // error that makes the class projection wrong while still looking clean.
      unclassified.set(r.endpoint, (unclassified.get(r.endpoint) || 0) + c);
    }
  }

  const probeCosts = [];
  const allCosts = [];
  for (const [sid, c] of bySession) {
    allCosts.push(c);
    if (probeSessionIds.has(sid)) probeCosts.push(c);
  }

  const probe = describe(probeCosts);
  const all = describe(allCosts);

  // Learner-side unattributed work has no session_id, so it can only be spread
  // evenly. Reported as its own line so it is never mistaken for measured.
  const perProbeExtra = probe.n ? learnerSidePool / probe.n : 0;
  const perCarve = materials.length ? materialSidePool / materials.length : 0;

  const projection = {
    classSize: CLASS_SIZE,
    typical: CLASS_SIZE * (probe.mean + perProbeExtra) + perCarve,
    ifAllP95: CLASS_SIZE * (probe.p95 + perProbeExtra) + perCarve,
    ceilingAllMax: CLASS_SIZE * (probe.max + perProbeExtra) + perCarve,
  };

  const report = {
    windowDays: DAYS,
    rows: { total: usage.length, testStubs: stubs.length, real: real.length },
    spend: {
      total: trueCost,
      attributedToSessions: all.total,
      unattributedLearnerSide: learnerSidePool,
      unattributedMaterialSide: materialSidePool,
      unclassified: Object.fromEntries(unclassified),
      dashboardWouldReport: dashboardCost,
    },
    probeSession: { ...probe, perStudentUnattributedExtra: perProbeExtra },
    anySession: all,
    perCarve,
    materials: materials.length,
    projection,
  };

  if (AS_JSON) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const L = [];
  L.push(`Summit cost per student -- last ${DAYS} days`);
  L.push('='.repeat(46));
  L.push('');
  L.push(`Rows read: ${usage.length}  (${stubs.length} test stubs excluded, ${real.length} real)`);
  if (stubs.length) {
    L.push(`  ! ${stubs.length} phantom rows from tests/unit/call-model-with-tool-streaming.test.js`);
    L.push('    sit in PRODUCTION token_usage with is_test=false. See AUDIT in isTestStub.');
  }
  L.push('');
  L.push(`Total real spend            ${usd(trueCost)}`);
  L.push(`  attributed to a session   ${usd(all.total)}`);
  L.push(`  learner-side, no session  ${usd(learnerSidePool)}  (spread over ${probe.n} probe sessions)`);
  L.push(`  material-side, no session ${usd(materialSidePool)}  (spread over ${materials.length} carves)`);
  for (const [ep, c] of unclassified) {
    L.push(`  ! UNCLASSIFIED endpoint '${ep}' ${usd(c)} -- classify it in this script`);
  }
  const skew = trueCost ? (dashboardCost / trueCost - 1) * 100 : 0;
  L.push(`  calcCost would report     ${usd(dashboardCost)}  (${skew >= 0 ? '+' : ''}${skew.toFixed(0)}%, dated-model fallback)`);
  L.push('');
  L.push(`PROBE SESSIONS (the pilot shape) -- n=${probe.n}`);
  L.push(`  p50 ${usd(probe.p50)}   p95 ${usd(probe.p95)}   max ${usd(probe.max)}   mean ${usd(probe.mean)}`);
  L.push(`  + ${usd(perProbeExtra)}/student unattributed learner-side work`);
  L.push('');
  L.push(`ANY SESSION (chat / architect / fluency too) -- n=${all.n}`);
  L.push(`  p50 ${usd(all.p50)}   p95 ${usd(all.p95)}   max ${usd(all.max)}   mean ${usd(all.mean)}`);
  L.push('');
  L.push(`PROJECTION -- ${CLASS_SIZE} students, one probe each`);
  L.push(`  typical                ${usd(projection.typical)}`);
  L.push(`  if all ran to p95      ${usd(projection.ifAllP95)}`);
  L.push(`  ceiling (all at max)   ${usd(projection.ceilingAllMax)}`);
  L.push(`  one-time carve         ${usd(perCarve)} per uploaded material`);
  console.log(L.join('\n'));
}

main().catch((err) => {
  console.error('cost_per_student failed:', err.message);
  process.exit(1);
});
