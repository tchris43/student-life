// summit/v1/token-usage.js
// Token-usage capture + cost calculation for Anthropic API calls.
//
// Two responsibilities:
//   1. recordTokenUsage(...) — fire-and-forget write of one Anthropic-call row.
//      Writes to Supabase if db.isEnabled(), else appends to token-usage.csv.
//   2. calcCost(usage, prices) — pure function. Pulls the per-million-token
//      rates for the row's model out of model-prices.json and returns USD.
//
// Cost is computed at READ time (in the admin endpoint), not at WRITE time.
// That way historical rows aren't pinned to whatever prices were set when
// the row was logged — re-running aggregates with updated prices is one
// JSON edit away. See model-prices.json for the price table.
//
// AUDIT: Fire-and-forget pattern matches db.recordChatExchange — writes
// must never block the response to the user. Errors are logged with a
// [token-usage] prefix in Render logs but never thrown to caller.

const fs = require('fs');
const path = require('path');
const db = require('./db.js');

// `let`, not `const`, solely so tests can redirect it — see _setCsvPathForTest.
// Production code never reassigns this.
let TOKEN_USAGE_CSV = path.join(__dirname, 'token-usage.csv');
const MODEL_PRICES_PATH = path.join(__dirname, 'model-prices.json');

// AUDIT: three columns have been APPENDED to this CSV after it already had
// history — latency_ms (066), ttft_ms (067), effort (068) — so the reader must
// tolerate FOUR widths: 8 (pre-066), 9 (pre-067), 10 (pre-068) and 11 (current).
// Never insert a column in the middle: every existing row would shift by one on
// read and silently mis-attribute endpoint/model/token fields.
const CSV_HEADER =
  'timestamp,session_id,endpoint,model,input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens,latency_ms,ttft_ms,effort\n';

// ============================================================
// Recording — fire-and-forget
// ============================================================

// True when this process's Anthropic traffic is synthetic rather than a real
// learner. Two sources:
//   - TEST_MOCK_ANTHROPIC=1 — no Anthropic call happens at all (canned reply).
//   - SUMMIT_SYNTHETIC_TRAFFIC=1 — explicit opt-in for an eval/harness run that
//     DOES make real, billed calls but must not read as user usage.
// AUDIT: mirrors server.js's strict `=== '1'` check. Anything else (`'true'`,
// `' 1 '`) does not count as set — keep the two in sync.
function isSyntheticTraffic() {
  return (
    process.env.TEST_MOCK_ANTHROPIC === '1' ||
    process.env.SUMMIT_SYNTHETIC_TRAFFIC === '1' ||
    isTestHarness()
  );
}

// True when this process IS a test run, regardless of which branches the test
// chose to exercise. Deliberately independent of TEST_MOCK_ANTHROPIC.
//
// AUDIT (#350): TEST_MOCK_ANTHROPIC is the APP's canned-response short-circuit,
// not a statement about the process. A unit test that needs a real code branch
// legitimately CLEARS it and supplies a mock Anthropic client instead
// (tests/unit/call-model-with-tool-streaming.test.js does exactly that, by
// design and correctly). Such a test still loads .env, so db.isEnabled() is
// true against PRODUCTION Supabase — and between 2026-08-12 and 2026-09-01 that
// path inserted 7,410 stub rows into the real cost table as is_test=false,
// reading as learner traffic on a corpus of ~5,400 genuine rows. #227 fixed the
// mock-mode leak; this is the same leak through the door #227 did not cover.
//
// Two signals, because neither alone is sufficient:
//   - NODE_TEST_CONTEXT is set by `node --test` in the child process it spawns
//     per file, so it covers every gate test with no per-file opt-in to forget.
//     It is NOT set when a test file is run as a plain script, or under
//     --experimental-test-isolation=none.
//   - SUMMIT_TEST_HARNESS is set explicitly by tests/run-gate.js and
//     tests/run-unit.js, and is the one to set for any future runner.
// AUDIT: this must NOT key off NODE_ENV — Render does not set it, so a
// mis-set NODE_ENV=test in production would silently stop recording real spend.
//
// THE THIRD DOOR (2026-09-16). #350's own AUDIT names this gap: NODE_TEST_CONTEXT
// "is NOT set when a test file is run as a plain script". `node tests/unit/foo.test.js`
// still runs every test in the file -- node's test API works outside the runner --
// but no runner set SUMMIT_TEST_HARNESS and no child process set NODE_TEST_CONTEXT,
// so the row routed to production as learner traffic.
//
// It kept happening after #350 shipped: 216 stub rows (10 in / 20 out, latency 1ms)
// landed in production token_usage as is_test=false between 2026-09-03 and
// 2026-09-08, across decompose_source / synthesis / decompose-runner, in 18 bursts
// of 12 -- one test file hand-run 18 times while the decompose streaming work was
// being debugged.
//
// The signal has to be the ENTRY POINT rather than an env var, because an env var
// is precisely what a hand-run has no opportunity to set. A file under a `tests/`
// directory is never production's entry point: Render starts summit/v1/server.js.
//
// AUDIT: this must stay anchored to a `tests/` PATH SEGMENT, never a substring.
// Matching any path containing 'test' would make a deploy from a checkout under
// such a directory stop recording real spend -- the same failure #350's NODE_ENV
// AUDIT warns about, through a new door. Both separators are handled because the
// hand-runs that caused this are on Windows.
function entryPointIsATestFile(entry) {
  // AN EXPLICIT DECLARATION BEATS THE HEURISTIC. Summit's real-spend eval
  // harnesses LIVE under tests/ -- tests/eval_fluency_card_judge.js and
  // tests/backtest_close_detector.js both make real, billed Anthropic calls and
  // both set SUMMIT_SYNTHETIC_TRAFFIC=1. Without this line the path signal would
  // classify them as spending nothing and route their rows nowhere, which is the
  // failure #350 called out by name: only mock mode and the test harness spend
  // nothing, and only those two may write nowhere. The env var is an operator
  // stating what this run does; the path is a guess about it. The statement wins.
  //
  // Counter-example: drop this clause -> the #350 real-spend contract test fails,
  // and every eval's true bill silently stops being recorded.
  if (process.env.SUMMIT_SYNTHETIC_TRAFFIC === '1') return false;
  const raw = entry !== undefined
    ? entry
    : ((require.main && require.main.filename) || process.argv[1] || '');
  if (typeof raw !== 'string' || raw === '') return false;
  return /(^|[\\/])tests[\\/]/.test(raw);
}

function isTestHarness() {
  return (
    process.env.SUMMIT_TEST_HARNESS === '1' ||
    entryPointIsATestFile() ||
    // AUDIT: non-empty, not merely `typeof === 'string'`. A declared-but-blank
    // NODE_TEST_CONTEXT='' would otherwise read as "under test" and silently stop
    // recording REAL learner spend — the same failure this fix exists to prevent,
    // pointed the other way and strictly worse. Node sets 'child-v8' or
    // 'top-level' here, never '', so nothing legitimate is excluded. Matches
    // lib/feature-flags.js's rule that '' never reads as on.
    !!process.env.NODE_TEST_CONTEXT
  );
}

// Public entry point. Always returns synchronously. Logs errors to stderr.
// Required fields: endpoint, model. All token counts default to 0 if missing.
// session_id may be null/undefined — non-chat endpoints don't always have one.
function recordTokenUsage({
  sessionId,
  // Migration 100. Defaulted because MOST call sites have a session and are
  // attributed through it; only session-less calls (the headless decompose)
  // need to name their owner directly.
  userId = null,
  endpoint,
  model,
  inputTokens,
  outputTokens,
  cacheCreationInputTokens,
  cacheReadInputTokens,
  // Defaulted, NOT required: several callers (mock-mode chat, backtest_close_detector.js,
  // eval_fluency_card_judge.js) legitimately have no timer. Without the default,
  // JSDoc inference makes latencyMs mandatory and `npm run typecheck` breaks on them.
  latencyMs = null,
  // Migration 067. Defaulted for the same reason as latencyMs, PLUS a structural
  // one: every NON-STREAMING call site legitimately has no value here forever
  // (a blocking call has no first-token moment), so this must never become
  // required or those call sites break at typecheck for a field they can't fill.
  ttftMs = null,
  // Migration 068. The reasoning-effort level this call explicitly requested.
  // Defaulted because MOST call sites never set the parameter and run at
  // whatever the API default is — recording a guessed 'high' for those would be
  // inventing data, so they correctly stay null.
  effort = null,
  // Ruling #117 / migration 109. TRUE only when the call ran on a SCHOOL's own AI
  // key: that usage is not Summit's to bill (subscription only). Left OFF the row
  // entirely otherwise, so every Summit-paid row is unchanged.
  schoolOwnKey = false,
}) {
  /** @type {any} */
  const row = {
    sessionId: sessionId || null,
    userId: userId || null,
    endpoint: endpoint || 'unknown',
    model: model || 'unknown',
    inputTokens: inputTokens || 0,
    outputTokens: outputTokens || 0,
    cacheCreationInputTokens: cacheCreationInputTokens || 0,
    cacheReadInputTokens: cacheReadInputTokens || 0,
    latencyMs: normalizeLatencyMs(latencyMs),
    ttftMs: normalizeLatencyMs(ttftMs),
    // Trimmed to null rather than stored as '' — an empty string would read as
    // a real (blank) effort level in a GROUP BY and split the data silently.
    effort: typeof effort === 'string' && effort.trim() ? effort.trim() : null,
    isTest: isSyntheticTraffic(),
    createdAt: new Date().toISOString(),
    ...(schoolOwnKey === true ? { schoolOwnKey: true } : {}),
  };

  // Migration 099: what this call COST, computed here because this is the one
  // choke point every billable call passes through (recordFromResponse builds a
  // row then lands here too). The subscription spend cap sums this column; before
  // it existed, "how much has this user spent this month" was unanswerable.
  //
  // AUDIT: null, NOT 0, when the price table is unreadable or the model is
  // unpriced. A 0 would read as a free call and let a subscriber run past their
  // cap invisibly — exactly the silent-money failure this whole column exists to
  // prevent. The spend query treats NULL as "unknown" and surfaces it rather
  // than summing it as zero.
  const prices = cachedPrices();
  const rawCost = prices ? calcCost(row, prices) : null;
  row.costUsd = (typeof rawCost === 'number' && rawCost > 0)
    ? Number(rawCost.toFixed(6))
    : null;

  // AUDIT (#227): mock-mode rows NEVER reach the DB, even when Supabase is
  // configured. The deploy-gate unit tests that spawn the app in-process
  // (returning-session.test.js, paywall-gate.test.js) inherit a .env pointing at
  // PRODUCTION Supabase, so before this guard every local test run wrote phantom
  // usage rows into the real cost table — 1,276 of them by 2026-08-03, which read
  // as a 2.3x user surge and ~$32 of spend that was never billed. No Anthropic
  // call happens in mock mode, so there is no usage worth persisting; fall through
  // to CSV, which is also what the token-usage integration test reads.
  // (run-gate.js already blanks SUPABASE_* for the server it SPAWNS — this covers
  // the in-process case it can't reach.)
  //
  // AUDIT (#350): the same guard now also covers a TEST-HARNESS run whose mock
  // mode is off. isTestHarness() is checked here rather than isSyntheticTraffic()
  // on purpose: SUMMIT_SYNTHETIC_TRAFFIC marks an eval that makes REAL, BILLED
  // calls, and that spend must keep landing in the DB (flagged is_test=true) or
  // the true all-in bill becomes unreachable. Only mock mode and the test
  // harness spend nothing, and only those two may write nowhere.
  if (
    db.isEnabled() &&
    process.env.TEST_MOCK_ANTHROPIC !== '1' &&
    !isTestHarness()
  ) {
    db.recordTokenUsage(row);
    return;
  }

  // CSV fallback. Used in local dev + the deploy-gate mock-mode tests.
  // Synchronous append — same pattern as audit-log.csv. Caller already
  // sent the response; this is post-response work.
  try {
    if (!fs.existsSync(TOKEN_USAGE_CSV)) {
      fs.writeFileSync(TOKEN_USAGE_CSV, CSV_HEADER, 'utf-8');
    }
    const line =
      [
        row.createdAt,
        csvEscape(row.sessionId),
        csvEscape(row.endpoint),
        csvEscape(row.model),
        row.inputTokens,
        row.outputTokens,
        row.cacheCreationInputTokens,
        row.cacheReadInputTokens,
        row.latencyMs == null ? '' : row.latencyMs,
        row.ttftMs == null ? '' : row.ttftMs,
        csvEscape(row.effort),
      ].join(',') + '\n';
    fs.appendFileSync(TOKEN_USAGE_CSV, line, 'utf-8');
  } catch (err) {
    console.error('[token-usage] CSV write failed:', err.message);
  }
}

// ============================================================
// Latency + auto-capture (migration 066)
// ============================================================

// Coerce a caller-supplied duration into something the int column accepts.
// Shared by latencyMs and ttftMs (migration 067) — both are ms durations with
// identical null-vs-zero semantics, so they must normalize identically.
// Returns null — never 0 — for anything unusable, because 0 reads as "instant"
// in the dashboard while null reads as "not measured". A missing timer must not
// drag a per-endpoint average toward zero and hide real slowness.
// AUDIT: rejects NaN/Infinity explicitly. A NaN reaching Postgres would fail
// the insert, and since recordTokenUsage is fire-and-forget that failure would
// be swallowed to a log line — the same silent-drop shape that has cost
// transcripts three times (see migrations 033/047/065).
function normalizeLatencyMs(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

// Map an Anthropic NON-STREAMING response into a token_usage row.
//
// This is the seam that makes cost capture automatic. Before it existed, every
// call site had to remember to call recordTokenUsage by hand, and seven of them
// didn't — close-detector, the probe-v2 decomposer and scorer, encoding-record
// A5, the fluency-cards judge, fluency-drill, curriculum-designer, and
// probe-chat all made real, billed Anthropic calls that never appeared in the
// cost table. callModelWithTool now calls this on every tool call, so a new
// call site is instrumented by default rather than by discipline.
//
// meta:
//   endpoint      — the operation label ('decompose', 'score', ...). Falls back
//                   to the tool name so an unlabeled call site is still
//                   attributable instead of collapsing into 'unknown'.
//   sessionId     — caller must have already validated the shape; null is fine.
//   latencyMs     — wall-clock duration of the API call.
//   fallbackModel — used when the response omits `model`.
//
// Returns null (never a zero-filled row) when there is no usage to record:
// recording zeros would render a real call as free in the dashboard, which is
// worse than recording nothing.
function buildUsageRow(response, meta = {}) {
  if (!response || !response.usage) return null;
  const u = response.usage;

  // Tool name as the endpoint fallback: every callModelWithTool call forces a
  // tool, and tool names are already distinctive ('decompose_material',
  // 'report_close_detection', 'record_encoding', ...).
  let endpoint = meta.endpoint;
  if (!endpoint && Array.isArray(response.content)) {
    const toolBlock = response.content.find((b) => b && b.type === 'tool_use' && b.name);
    if (toolBlock) endpoint = toolBlock.name;
  }

  return {
    sessionId: meta.sessionId || null,
    // Migration 100: direct owner attribution for calls with NO session (the
    // headless carve). NULL when the call is attributable via its session.
    userId: meta.userId || null,
    endpoint: endpoint || 'unknown',
    model: response.model || meta.fallbackModel || 'unknown',
    inputTokens: u.input_tokens || 0,
    outputTokens: u.output_tokens || 0,
    cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
    cacheReadInputTokens: u.cache_read_input_tokens || 0,
    latencyMs: normalizeLatencyMs(meta.latencyMs),
    // AUDIT: hardcoded null, and NOT read from meta — deliberately. This
    // function maps a NON-STREAMING response (see the header comment); such a
    // call blocks until the whole message is built, so there is no first-token
    // moment to measure and latencyMs already describes it completely. Reading
    // meta.ttftMs here would invite a caller to pass its own total duration and
    // make a blocking endpoint report as if it streamed. Streamed call sites
    // record via recordTokenUsage directly and pass ttftMs there.
    ttftMs: null,
    // Migration 068. UNLIKE ttftMs this IS read from meta, because effort is
    // meaningful for a blocking call — it's a request parameter, not a
    // streaming observation. A4 scoring is exactly such a caller: it reaches
    // the table through recordFromResponse, so without this line the one
    // endpoint the column was added for would record null.
    effort: typeof meta.effort === 'string' && meta.effort.trim() ? meta.effort.trim() : null,
    // Ruling #117: carried only when true — see recordTokenUsage.
    ...(meta.schoolOwnKey === true ? { schoolOwnKey: true } : {}),
  };
}

// Convenience wrapper: build + record in one call. Returns true if a row was
// written. Never throws — a telemetry failure must not break a learner path.
function recordFromResponse(response, meta = {}) {
  try {
    const row = buildUsageRow(response, meta);
    if (!row) {
      // AUDIT: log, don't stay silent. "No usage on the response" assumes the
      // call wasn't billable — if the SDK ever changes shape or partially
      // populates usage, that assumption goes from true to false and a whole
      // endpoint vanishes from the cost table again. No caller checks the
      // return value, so this line is the only thing that would be greppable.
      console.warn(
        `[token-usage] no usage on response for endpoint=${meta.endpoint || 'unknown'} — nothing recorded`,
      );
      return false;
    }
    recordTokenUsage(row);
    return true;
  } catch (err) {
    console.error('[token-usage] recordFromResponse failed:', err.message);
    return false;
  }
}

function csvEscape(val) {
  if (val == null) return '';
  const s = String(val);
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// ============================================================
// Pricing — pure functions, called at read time
// ============================================================

// Reads model-prices.json fresh. Cheap (small file) and avoids stale pricing
// after edits. If the file is unreadable, returns null and callers can fall
// back to zero-cost (admin endpoint will surface the issue).
function loadPrices() {
  try {
    const raw = fs.readFileSync(MODEL_PRICES_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[token-usage] failed to read model-prices.json:', err.message);
    return null;
  }
}

// Resolve the per-million-token rates for a model id, in three rungs:
//   1. exact key hit in prices.models
//   2. else the LONGEST key that `model` starts with, at a `-` boundary
//   3. else prices._fallback_model
//
// Rung 1 is an optimization, not a tie-break: an exact key IS its own longest
// prefix, so rungs 1 and 2 can never disagree. Ordering between them is
// unobservable -- don't write a test claiming to pin it.
//
// Rung 2 exists because the Anthropic SDK reports DATED model ids
// (`claude-haiku-4-5-20251001`) while model-prices.json keys the bare family
// (`claude-haiku-4-5`). Without it every dated row fell straight through to
// _fallback_model (opus-4-6, $15/$75 per M) and was priced ~15x too high --
// 816 live Haiku rows between 2026-05-22 and 2026-09-01 were affected, and
// total spend read ~31% high. Same resolution order as ratesFor() in
// scripts/cost_per_student.js -- which lives in the load-rehearsal worktree
// and is NOT merged to main as of 2026-09-01; keep the two in sync if it lands.
//
// AUDIT: prefix matching assumes model ids are family-prefixed. If Anthropic
// ever ships an id that starts with an existing key but belongs to a DIFFERENT
// price tier, it would silently inherit the wrong rate. Two things limit the
// blast radius: longest-match (a more specific key always wins) and the `-`
// boundary (so `claude-opus-4-60` does NOT inherit `claude-opus-4-6`). The real
// guard is still adding each new id to model-prices.json explicitly.
//
// AUDIT: rung 3 remains silent. An id sharing NO prefix with any key -- an old
// naming scheme, or a non-Anthropic provider id like `qwen3:8b` --
// still prices at the opus-4-6 fallback with no signal. That is the same class
// of silent mispricing this fix removes for dated ids, just via a different miss.
function ratesForModel(model, prices) {
  if (!prices || !prices.models) return null;
  if (typeof model === 'string' && prices.models[model]) {
    return prices.models[model];
  }
  if (typeof model === 'string') {
    let best = null;
    for (const key of Object.keys(prices.models)) {
      if (!model.startsWith(key)) continue;
      // Boundary: the remainder must be empty or start a new `-` segment, so
      // a hypothetical `claude-opus-4-60` cannot inherit `claude-opus-4-6`.
      const rest = model.slice(key.length);
      if (rest !== '' && rest[0] !== '-') continue;
      if (best === null || key.length > best.length) best = key;
    }
    if (best !== null) return prices.models[best];
  }
  return (
    (prices._fallback_model && prices.models[prices._fallback_model]) || null
  );
}

// Cached price table for the WRITE path (migration 099).
//
// loadPrices() reads and parses model-prices.json from disk on every call, which
// is fine for the admin dashboard (once per request) but not for recordTokenUsage,
// which fires on EVERY model call. Cached with a short TTL so a price edit still
// takes effect without a restart — matching the "prices update without code
// changes" promise in model-prices.json's own header comment.
//
// AUDIT: a null cache (unreadable/!malformed prices file) makes calcCost return 0,
// which would silently record every call as free and let a subscriber blow past
// the spend cap unnoticed. cachedPrices() therefore returns null on failure and
// the caller stores NULL cost rather than 0 — "unknown", not "free".
let _pricesCache = null;
let _pricesCacheAt = 0;
const PRICES_CACHE_TTL_MS = 60_000;

function cachedPrices() {
  const now = Date.now();
  if (_pricesCache && (now - _pricesCacheAt) < PRICES_CACHE_TTL_MS) return _pricesCache;
  const p = loadPrices();
  if (p) {
    _pricesCache = p;
    _pricesCacheAt = now;
  }
  return p;
}

// Pure function. Given a usage row + a parsed prices object, return USD cost.
// Token counts in `usage` are absolute (not millions). Prices in `prices.models`
// are USD per 1M tokens.
//
// Cost formula:
//   input_tokens * input_price / 1e6
// + output_tokens * output_price / 1e6
// + cache_creation_input_tokens * cache_creation_price / 1e6
// + cache_read_input_tokens * cache_read_price / 1e6
//
// Rates are resolved by ratesForModel() above: exact key, then longest `-`
// bounded prefix, then _fallback_model. Returns 0 only when no rung matches
// (no fallback configured). NOTE: `prices.models[model]` is NO LONGER a valid
// "was this priced?" check -- a dated id is absent from the table and still
// prices correctly. There is currently no exported way to ask; add one if a
// caller needs it.
function calcCost(usage, prices) {
  if (!prices || !prices.models) return 0;
  const model = usage.model;
  const rates = ratesForModel(model, prices);
  if (!rates) return 0;

  const inputT = usage.inputTokens || usage.input_tokens || 0;
  const outputT = usage.outputTokens || usage.output_tokens || 0;
  const cacheCreateT =
    usage.cacheCreationInputTokens || usage.cache_creation_input_tokens || 0;
  const cacheReadT =
    usage.cacheReadInputTokens || usage.cache_read_input_tokens || 0;

  const cost =
    (inputT * (rates.input || 0)) / 1_000_000 +
    (outputT * (rates.output || 0)) / 1_000_000 +
    (cacheCreateT * (rates.cache_creation || 0)) / 1_000_000 +
    (cacheReadT * (rates.cache_read || 0)) / 1_000_000;

  return cost;
}

// ============================================================
// Read helpers — used by the admin endpoint
// ============================================================

// Read all token-usage rows. Returns [] on any read error.
//
// Synthetic/eval rows (is_test, migration 063) are EXCLUDED by default so the
// admin cost dashboard reports real usage only — pass { includeTest: true } to
// see everything. AUDIT (#229): defaulting to exclude is the whole point; a
// caller that wants the true all-in bill must ask for it explicitly. Rows
// written before migration 063 default to is_test=false, except the rs-*/test-*
// history the migration backfilled.
//
// AUDIT: Single-shot full read is fine for 5-10 testers. Same scaling concern
// as db.streamAllForCsv — watch this if it ever grows past ~10k rows.
async function readAllUsage({ includeTest = false } = {}) {
  if (db.isEnabled()) {
    const all = await db.listTokenUsage();
    if (!all) return [];
    const rows = includeTest ? all : all.filter((r) => r.is_test !== true);
    // Normalize snake_case (DB) to camelCase used in calcCost.
    return rows.map((r) => ({
      sessionId: r.session_id,
      endpoint: r.endpoint,
      model: r.model,
      inputTokens: r.input_tokens || 0,
      outputTokens: r.output_tokens || 0,
      cacheCreationInputTokens: r.cache_creation_input_tokens || 0,
      cacheReadInputTokens: r.cache_read_input_tokens || 0,
      // Nullable by design: every row written before migration 066 has no
      // latency, and aggregate() must exclude those rather than count them as 0.
      latencyMs: typeof r.latency_ms === 'number' ? r.latency_ms : null,
      // Nullable for two reasons (migration 067): pre-067 rows, and every
      // non-streaming call site permanently. Same exclude-don't-zero rule.
      ttftMs: typeof r.ttft_ms === 'number' ? r.ttft_ms : null,
      effort: typeof r.effort === 'string' && r.effort ? r.effort : null,
      isTest: r.is_test === true,
      // THREE-STATE, migration 073 — true (a bypass account: us, Scott, testers),
      // false (a confirmed outside user), null (unattributable).
      // AUDIT: mapped with an explicit typeof check rather than `=== true`,
      // because unlike isTest above, collapsing null to false here would move
      // 1,281 unattributable rows into the outside-user figure — the exact
      // laundering #229 exists to stop. null must survive to aggregate().
      isInternal: typeof r.is_internal === 'boolean' ? r.is_internal : null,
      // Migration 074 — true when the session had no user_id (signed-out Demo
      // Mode). Same three-state discipline and the same reason: null must stay
      // null so an undetermined row cannot drift into a counted bucket.
      isAnonymous: typeof r.is_anonymous === 'boolean' ? r.is_anonymous : null,
      // Migration 109 (ruling #117): usage on a SCHOOL's own AI key — not Summit's
      // spend. aggregate() keeps these out of every Summit cost figure.
      schoolOwnKey: r.school_own_key === true,
      createdAt: r.created_at,
    }));
  }

  // CSV path — local dev + mock-mode tests. No is_test column here and no
  // filtering: the CSV is never the production cost record, and under mock mode
  // every row in it is synthetic by definition. No is_internal column either,
  // so parseCsv leaves it null and every CSV row aggregates as `unknown` —
  // correct, since a local CSV has no profile to attribute against.
  if (!fs.existsSync(TOKEN_USAGE_CSV)) return [];
  try {
    return parseCsv(fs.readFileSync(TOKEN_USAGE_CSV, 'utf-8'));
  } catch (err) {
    console.error('[token-usage] CSV read failed:', err.message);
    return [];
  }
}

// Parse a whole token-usage CSV body into rows. Split out of readAllUsage so
// the legacy-width case is unit-testable without touching the real file.
//
// AUDIT: handles ALL FOUR widths — 8-column rows (pre-migration 066), 9-column
// (pre-067), 10-column (pre-068) and current 11-column. parts[8]/[9]/[10] are
// simply absent on a narrower line, which yields null — the correct "not
// measured" value. Because each column was APPENDED rather than inserted, no
// other field shifts. Keep appending; never insert.
function parseCsv(raw) {
  const lines = raw.split('\n').filter((l) => l.trim());
  if (lines.length <= 1) return [];
  // Skip header. Naive CSV parse — fields don't contain commas given our
  // controlled inputs (timestamps, session_id [a-zA-Z0-9_-], endpoint names,
  // model names, integers). If any CSV field needs escaping, csvEscape adds
  // quotes; we strip them on read.
  return lines.slice(1).map((line) => {
    const parts = parseCsvLine(line);
    const latencyRaw = parts[8];
    const latency = latencyRaw == null || latencyRaw === '' ? null : parseInt(latencyRaw, 10);
    const ttftRaw = parts[9];
    const ttft = ttftRaw == null || ttftRaw === '' ? null : parseInt(ttftRaw, 10);
    const effortRaw = parts[10];
    return {
      createdAt: parts[0],
      sessionId: parts[1] || null,
      endpoint: parts[2],
      model: parts[3],
      inputTokens: parseInt(parts[4], 10) || 0,
      outputTokens: parseInt(parts[5], 10) || 0,
      cacheCreationInputTokens: parseInt(parts[6], 10) || 0,
      cacheReadInputTokens: parseInt(parts[7], 10) || 0,
      latencyMs: Number.isFinite(latency) ? latency : null,
      ttftMs: Number.isFinite(ttft) ? ttft : null,
      effort: effortRaw == null || effortRaw === '' ? null : effortRaw,
    };
  });
}

// Minimal CSV-line parser handling our quote-and-comma escapes.
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === ',') {
        out.push(cur);
        cur = '';
      } else if (ch === '"' && cur === '') {
        inQuotes = true;
      } else {
        cur += ch;
      }
    }
  }
  out.push(cur);
  return out;
}

// ============================================================
// Aggregations — used by the admin endpoint
// ============================================================

// Aggregate stats across all rows. Returns an object the admin endpoint
// serializes directly to JSON.
// Nearest-rank p95 over an already-sorted ascending array. Returns null for an
// empty set (distinct from 0, which would read as "instant").
// AUDIT: nearest-rank, not interpolated — with a handful of samples an
// interpolated p95 invents a number that never happened. ceil(0.95*n)-1 always
// indexes a real observation.
function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return null;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(p * sortedAsc.length) - 1));
  return sortedAsc[idx];
}

// Fold a bucket's collected latency samples into avg + p95 + count, then drop
// the raw sample array so it never reaches the JSON response.
function finalizeLatency(bucket) {
  const samples = bucket._latencySamples;
  delete bucket._latencySamples;
  if (!samples || !samples.length) {
    bucket.latencyMsCount = 0;
    bucket.latencyMsAvg = null;
    bucket.latencyMsP95 = null;
    return;
  }
  samples.sort((a, b) => a - b);
  const sum = samples.reduce((acc, ms) => acc + ms, 0);
  bucket.latencyMsCount = samples.length;
  bucket.latencyMsAvg = Math.round(sum / samples.length);
  bucket.latencyMsP95 = percentile(samples, 0.95);
}

// Which traffic bucket a row belongs to (migrations 063 + 073 + 074). Exactly
// one of five. THIS FUNCTION IS THE ONLY PLACE THE PRECEDENCE LIVES — the DB
// deliberately carries no CHECK constraint expressing it, so a second copy of
// this ordering anywhere else is a drift waiting to happen.
//
// AUDIT: `unknown` and `anonymous` are their own buckets and must never fold
// into `real`. The numbers Taylor quotes come from different buckets on purpose:
//   "how many signed-in outside users" -> traffic.real
//   "how many strangers tried it"      -> traffic.anonymous (signed-out Demo Mode)
//   "what did we spend"                -> totals (every counted row; the money
//                                         was billed regardless of attribution)
// #227 and #229 were both caused by answering one of those questions with
// another one's number. Collapsing buckets here re-creates that bug.
function trafficBucketOf(row) {
  if (row.isTest === true) return 'synthetic';
  if (row.isInternal === true) return 'internal';
  if (row.isInternal === false) return 'real';
  // Checked AFTER is_internal: a signed-out session has no bypass status, so in
  // practice these never both resolve — but if a future writer ever set both,
  // the attributed answer is the more specific one and should win.
  if (row.isAnonymous === true) return 'anonymous';
  return 'unknown';
}

function newTrafficBucket() {
  return {
    rowCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    costUsd: 0,
    // SESSIONS, NOT PEOPLE. token_usage carries no user_id, so this is distinct
    // session ids — one prof running six sessions reads as six. Do not label it
    // "users" in any UI or pitch number without joining sessions.user_id first.
    sessionCount: 0,
    _sessionIds: new Set(),
  };
}

function aggregate(rows, prices) {
  const totals = {
    rowCount: rows.length,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    totalCostUsd: 0,
  };
  const byModel = {};
  const byEndpoint = {};
  const sessionIds = new Set();
  const sessionCosts = {};
  const allLatencySamples = [];
  // Migration 073. Always all four keys, even when a bucket is empty — the
  // dashboard reads traffic.real.sessionCount unconditionally, and an absent
  // key would render as blank rather than as the zero it actually is.
  const traffic = {
    real: newTrafficBucket(),
    anonymous: newTrafficBucket(),
    internal: newTrafficBucket(),
    unknown: newTrafficBucket(),
    synthetic: newTrafficBucket(),
  };

  // Ruling #117: usage on a SCHOOL's own AI key. Counted here as tokens only and
  // never priced — calcCost falls back to Opus rates for a model it does not know
  // (an OpenAI model), which would invent a bill — and kept out of every Summit spend
  // figure below (totals, sessions, traffic, byModel, byEndpoint).
  const schoolKeyUsage = {
    rowCount: 0, inputTokens: 0, outputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0,
  };

  for (const row of rows) {
    if (row.schoolOwnKey === true) {
      totals.rowCount -= 1;
      schoolKeyUsage.rowCount += 1;
      schoolKeyUsage.inputTokens += row.inputTokens;
      schoolKeyUsage.outputTokens += row.outputTokens;
      schoolKeyUsage.cacheCreationInputTokens += row.cacheCreationInputTokens;
      schoolKeyUsage.cacheReadInputTokens += row.cacheReadInputTokens;
      continue;
    }
    const cost = calcCost(row, prices);

    const bucket = traffic[trafficBucketOf(row)];
    bucket.rowCount++;
    bucket.inputTokens += row.inputTokens;
    bucket.outputTokens += row.outputTokens;
    bucket.cacheCreationInputTokens += row.cacheCreationInputTokens;
    bucket.cacheReadInputTokens += row.cacheReadInputTokens;
    bucket.costUsd += cost;
    if (row.sessionId) bucket._sessionIds.add(row.sessionId);
    totals.inputTokens += row.inputTokens;
    totals.outputTokens += row.outputTokens;
    totals.cacheCreationInputTokens += row.cacheCreationInputTokens;
    totals.cacheReadInputTokens += row.cacheReadInputTokens;
    totals.totalCostUsd += cost;

    if (!byModel[row.model]) {
      byModel[row.model] = {
        rowCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
        costUsd: 0,
        _latencySamples: [],
      };
    }
    byModel[row.model].rowCount++;
    byModel[row.model].inputTokens += row.inputTokens;
    byModel[row.model].outputTokens += row.outputTokens;
    byModel[row.model].cacheCreationInputTokens += row.cacheCreationInputTokens;
    byModel[row.model].cacheReadInputTokens += row.cacheReadInputTokens;
    byModel[row.model].costUsd += cost;

    if (!byEndpoint[row.endpoint]) {
      byEndpoint[row.endpoint] = {
        rowCount: 0, costUsd: 0, inputTokens: 0, outputTokens: 0, _latencySamples: [],
      };
    }
    byEndpoint[row.endpoint].rowCount++;
    byEndpoint[row.endpoint].costUsd += cost;
    byEndpoint[row.endpoint].inputTokens += row.inputTokens;
    byEndpoint[row.endpoint].outputTokens += row.outputTokens;

    // AUDIT: only rows that actually carry a latency become samples. Rows
    // written before migration 066 have latencyMs null and must NOT be counted
    // as 0 — doing so would halve every reported average and make a slow
    // endpoint look healthy.
    if (typeof row.latencyMs === 'number' && Number.isFinite(row.latencyMs)) {
      byEndpoint[row.endpoint]._latencySamples.push(row.latencyMs);
      byModel[row.model]._latencySamples.push(row.latencyMs);
      allLatencySamples.push(row.latencyMs);
    }

    if (row.sessionId) {
      sessionIds.add(row.sessionId);
      sessionCosts[row.sessionId] = (sessionCosts[row.sessionId] || 0) + cost;
    }
  }

  const sessionCount = sessionIds.size;
  const avgTokensPerSession = sessionCount
    ? Math.round((totals.inputTokens + totals.outputTokens) / sessionCount)
    : 0;
  const avgCostPerSession = sessionCount ? totals.totalCostUsd / sessionCount : 0;

  // Fold the collected samples into avg/p95/count and strip the raw arrays so
  // they never reach the admin JSON response.
  for (const bucket of Object.values(byEndpoint)) finalizeLatency(bucket);
  for (const bucket of Object.values(byModel)) finalizeLatency(bucket);
  finalizeLatency(Object.assign(totals, { _latencySamples: allLatencySamples }));

  // Fold each traffic bucket's session set into a count and drop the raw Set —
  // a Set serializes to {} in JSON and would silently render as empty.
  for (const bucket of Object.values(traffic)) {
    bucket.sessionCount = bucket._sessionIds.size;
    delete bucket._sessionIds;
  }

  return {
    totals,
    byModel,
    byEndpoint,
    sessionCount,
    avgTokensPerSession,
    avgCostPerSession,
    // Migration 073 / #229. `totals` and `sessionCount` above are unchanged —
    // they remain the all-in figures over whatever rows were read, so every
    // existing consumer keeps its current meaning. This is the additive split.
    traffic,
    // School-key rows (ruling #117): tokens only, never priced, excluded above.
    schoolKeyUsage,
  };
}

// Per-session breakdown — same shape as aggregate() but filtered to one session.
function aggregateForSession(rows, sessionId, prices) {
  const filtered = rows.filter((r) => r.sessionId === sessionId);
  const agg = aggregate(filtered, prices);
  // Add per-row detail so admin can see exactly which calls happened.
  agg.calls = filtered.map((r) => ({
    createdAt: r.createdAt,
    endpoint: r.endpoint,
    model: r.model,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    cacheCreationInputTokens: r.cacheCreationInputTokens,
    cacheReadInputTokens: r.cacheReadInputTokens,
    latencyMs: typeof r.latencyMs === 'number' ? r.latencyMs : null,
    costUsd: calcCost(r, prices),
  }));
  return agg;
}

module.exports = {
  recordTokenUsage,
  buildUsageRow,
  recordFromResponse,
  isSyntheticTraffic,
  isTestHarness,
  _entryPointIsATestFile: entryPointIsATestFile,
  calcCost,
  loadPrices,
  readAllUsage,
  aggregate,
  aggregateForSession,
  // Exported for tests:
  _csvPath: TOKEN_USAGE_CSV,
  _csvHeader: CSV_HEADER,
  _parseCsvForTest: parseCsv,
  // Test seam. `node --test` runs test FILES CONCURRENTLY, so any two tests
  // that drive recordTokenUsage against the single real token-usage.csv race
  // each other — one file's save/restore clobbers the other's rows mid-run,
  // and the failure is nondeterministic (passes standalone, fails in the gate).
  // Redirecting to a per-test temp path removes the shared resource entirely.
  // Pass no argument to restore the real path.
  _setCsvPathForTest(p) {
    TOKEN_USAGE_CSV = p || path.join(__dirname, 'token-usage.csv');
    return TOKEN_USAGE_CSV;
  },
};
