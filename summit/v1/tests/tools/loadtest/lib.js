// summit/v1/tests/tools/loadtest/lib.js
//
// IN ONE LINE: shared plumbing for the load rehearsal -- the localhost-only
// safety guard, the synthetic-id scheme that makes cleanup a one-liner, and a
// SQL channel into the local Postgres.
//
// WHY A SAFETY GUARD AND NOT JUST CARE
// Running hundreds of synthetic sessions against production would pollute
// `sessions` and `token_usage` -- the same tables the cost analysis reads -- and
// could throttle a real learner mid-probe. `.env` in this repo points at
// PRODUCTION Supabase, and every script here loads it by default. So "don't
// point it at prod" cannot be a convention; it has to be a hard refusal that
// fires before the first row is written. assertLocalOnly() is that refusal.

const { execFileSync } = require('child_process');

// ============================================================
// Safety guard -- runs before anything writes
// ============================================================

// Hosts that are unambiguously a local stack.
const LOOPBACK = ['127.0.0.1', 'localhost', '::1', '0.0.0.0'];

// AUDIT: the WSL2 VM is NOT on localhost. Windows here does not mirror WSL ports
// onto 127.0.0.1, so the only way to reach the Supabase stack is the WSL
// adapter's private address (172.x). Allowing that means the guard can no longer
// be a literal loopback allowlist -- so it allows RFC1918 PRIVATE IP LITERALS
// and loopback, and refuses everything else.
//
// This stays safe against the failure it exists to prevent: production is
// `fqrbvnmkwabruuxeeyge.supabase.co`, a NAMED public host. A named host other
// than `localhost` is refused outright, and no private-range literal can route
// to it. The guard got narrower in what it accepts by name, not looser.
const PRIVATE_V4 = /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}$/;

function isLocalHost(host) {
  if (LOOPBACK.includes(host)) return true;
  return PRIVATE_V4.test(host);
}

// The WSL VM's IP changes on every WSL restart, so hard-coding it into
// .env.loadtest guarantees a stale value and a confusing ECONNREFUSED. Writing
// the host as `wsl` resolves it live instead.
let _wslIp = null;
function wslIp() {
  if (_wslIp) return _wslIp;
  const distro = process.env.LOADTEST_WSL_DISTRO || 'Ubuntu-24.04';
  const out = execFileSync('wsl', ['-d', distro, '-u', 'root', '--', 'hostname', '-I'], {
    encoding: 'utf-8',
  });
  _wslIp = out.trim().split(/\s+/)[0];
  if (!_wslIp) throw new Error('could not resolve the WSL VM address');
  return _wslIp;
}

// Rewrites a `wsl` host to the live WSL address. Everything else passes through.
function resolveUrl(url) {
  if (!url) return url;
  try {
    const u = new URL(url);
    if (u.hostname === 'wsl') {
      u.hostname = wslIp();
      return u.toString().replace(/\/$/, '');
    }
    return url;
  } catch {
    return url;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

// AUDIT: called by EVERY entry point here (seed, loadtest, cleanup) before any
// network or DB work. Do not add a script to this directory without calling it
// -- an unguarded script inherits .env, which points at production, and the
// failure is silent until the pollution is already written.
function assertLocalOnly({ supabaseUrl, targetUrl }) {
  const problems = [];
  for (const [label, url] of [['SUPABASE_URL', supabaseUrl], ['target', targetUrl]]) {
    if (!url) {
      problems.push(`${label} is not set`);
      continue;
    }
    const host = hostOf(resolveUrl(url));
    if (!host) problems.push(`${label} is not a valid URL: ${url}`);
    else if (!isLocalHost(host)) problems.push(`${label} points at ${host}, which is not a local or private address`);
  }
  if (problems.length) {
    console.error('REFUSING TO RUN -- the load harness is localhost-only.');
    for (const p of problems) console.error(`  - ${p}`);
    console.error('');
    console.error('Start the local stack first (see LOAD_REHEARSAL.md), then point');
    console.error('SUPABASE_URL at it. This guard exists because .env points at');
    console.error('PRODUCTION, and synthetic load there would corrupt the very');
    console.error('numbers the cost analysis reads.');
    process.exit(1);
  }
}

// ============================================================
// Synthetic identity -- tagged so cleanup is a single predicate
// ============================================================

// Every synthetic user and material shares this UUID prefix, so one LIKE finds
// all of it. The brief requires the cleanup query to be written BEFORE the first
// row is generated; embedding the tag in the primary key is what makes that
// query trivial and total, rather than a join across five tables.
//
// '10ad7e57' reads as "loadtest" and is valid hex -- the tag is legible in a raw
// row dump, which matters when someone finds one of these six months from now.
const SYNTHETIC_PREFIX = '10ad7e57';

const MATERIAL_ID = `${SYNTHETIC_PREFIX}-0000-4000-8000-ffffffffffff`;

// Deterministic per-student id. Deterministic (not random) so a re-run reuses
// the same users instead of leaving a new generation of orphans behind, and so
// cleanup after a crashed run needs no record of what the run created.
function userIdFor(n) {
  return `${SYNTHETIC_PREFIX}-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

// THE CLEANUP QUERY. Written before the first synthetic row exists, per the
// brief. Ordered children-before-parents so it runs without relying on cascade
// rules being configured the way we assume.
const CLEANUP_SQL = `
-- Removes every row this harness can create. Safe to run repeatedly.
DELETE FROM token_usage    WHERE session_id IN (SELECT session_id FROM sessions WHERE user_id::text LIKE '${SYNTHETIC_PREFIX}-%');
DELETE FROM messages       WHERE session_id IN (SELECT session_id FROM sessions WHERE user_id::text LIKE '${SYNTHETIC_PREFIX}-%');
DELETE FROM sessions       WHERE user_id::text LIKE '${SYNTHETIC_PREFIX}-%';
DELETE FROM probe_materials WHERE material_id::text LIKE '${SYNTHETIC_PREFIX}-%';
DELETE FROM terms_acceptances WHERE user_id::text LIKE '${SYNTHETIC_PREFIX}-%';
DELETE FROM auth.users     WHERE id::text LIKE '${SYNTHETIC_PREFIX}-%';
`.trim();

// ============================================================
// SQL channel
// ============================================================

// AUDIT: the local stack runs under Docker Engine inside WSL (Docker Desktop
// 4.64.0 crash-loops on this machine -- see LOAD_REHEARSAL.md), so psql is
// reached through `wsl -> docker exec` rather than a local client. This couples
// the harness to WSL, which is acceptable for a localhost-only diagnostic tool
// and is stated in the README. It is ALSO why there is no `pg` dependency:
// adding one to package.json for a test-only tool would put it in the
// production dependency tree.
const WSL_DISTRO = process.env.LOADTEST_WSL_DISTRO || 'Ubuntu-24.04';
const DB_CONTAINER = process.env.LOADTEST_DB_CONTAINER || 'supabase_db_v1';

function sql(query, { json = false } = {}) {
  const flags = json ? ['-t', '-A'] : ['-t', '-A', '-F', '\t'];
  const out = execFileSync(
    'wsl',
    ['-d', WSL_DISTRO, '-u', 'root', '--',
      'docker', 'exec', '-i', DB_CONTAINER,
      'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
      ...flags, '-c', query],
    { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }
  );
  return out.trim();
}

// Returns rows as arrays of column strings. Empty result -> [].
function sqlRows(query) {
  const out = sql(query);
  if (!out) return [];
  return out.split('\n').map((line) => line.split('\t'));
}

function sqlOne(query) {
  const rows = sqlRows(query);
  return rows.length ? rows[0][0] : null;
}

// ============================================================
// Small helpers
// ============================================================

function arg(name, fallback) {
  const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Matches Postgres percentile_cont, same as scripts/cost_per_student.js, so
// latency numbers here are comparable with cost numbers there.
function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

module.exports = {
  assertLocalOnly,
  resolveUrl,
  wslIp,
  SYNTHETIC_PREFIX,
  MATERIAL_ID,
  userIdFor,
  CLEANUP_SQL,
  sql,
  sqlRows,
  sqlOne,
  arg,
  sleep,
  percentile,
};
