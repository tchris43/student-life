// Runs the unit suite once and returns the REAL result of every test, attributed
// to the file it came from. Nothing on the guarantees page is typed by a human
// except a concern's own sentence; every status comes from this run.
//
// Uses `--test-reporter=junit` and parses its XML. The two obvious alternatives
// both fail on attribution, which is the one thing this rig cannot fake:
//   - the TAP reporter is FLAT. Over many files it emits no file attribution at
//     all, so a test cannot be tied back to the concern its file claims.
//   - node:test's programmatic run({files}) spawns a child per file and reports
//     only the file-level result — 232 events for 3023 tests. It looks like it
//     works on two files and silently loses every assertion at scale.
// JUnit carries file=, plus <skipped> with its reason and <failure> with its
// message, in a single ~19s run.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const V1_ROOT = path.join(__dirname, '..', '..');
const { SUITE_DIRS, suiteFiles } = require('../test-dirs');

// Named unitFiles() for its callers' sake; it spans every suite dir, tests/verify/
// included. See tests/test-dirs.js.
function unitFiles() {
  return suiteFiles();
}

function unescapeXml(s) {
  return s.replace(/&(?:amp|lt|gt|quot|apos|#(\d+));/g, (m, dec) =>
    dec
      ? String.fromCodePoint(Number(dec))
      : { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }[m]);
}

// Matches `<testcase ... />` and `<testcase ...>...</testcase>` both.
//
// AUDIT: the attribute run is `(?:[^>"]|"[^"]*")*`, NOT `[^>]*`. A test name may
// itself contain `>` ("k > n is clamped, not discarded"), and with `[^>]*` every
// such testcase fails to match. That failure is silent: it skipped 164 of 232
// files and reported 833 of 3023 tests as though that were the whole suite.
// It is also LAZY and excludes `<`. Greedy, a match can run past the end of one
// testcase and swallow several, which reads as a smaller suite rather than an error.
const TESTCASE = /<testcase(?=[\s/>])((?:[^<>"]|"[^"]*")*?)(\/>|>([\s\S]*?)<\/testcase>)/g;

// AUDIT: the word boundary is `\\b` because this is a TEMPLATE LITERAL, in which a
// lone `\b` is the backspace character U+0008. Written with one backslash, no
// attribute ever matches, the parser returns zero tests, and stderr is empty —
// there is nothing to point at the cause.
const ATTR = (name) => new RegExp(`\\b${name}="([^"]*)"`);

function parseJunit(xml) {
  const out = [];
  for (const m of xml.matchAll(TESTCASE)) {
    const attrs = m[1];
    const body = m[3] || '';
    const nameMatch = ATTR('name').exec(attrs);
    const fileMatch = ATTR('file').exec(attrs);
    if (!nameMatch) continue;

    let status = 'pass';
    let reason = null;
    const skipped = /<skipped([^>]*)/.exec(body);
    const failure = /<(?:failure|error)([^>]*)/.exec(body);

    if (failure) {
      status = 'fail';
      const msg = ATTR('message').exec(failure[1]);
      reason = msg ? unescapeXml(msg[1]).split('\n')[0].slice(0, 400) : null;
    } else if (skipped) {
      // node:test reports both skip and todo through <skipped>. A skip carrying a
      // reason is the "written against a spec that isn't built yet" case, and that
      // reason is the most useful text on the whole page — carry it through intact.
      status = 'pending';
      const msg = ATTR('message').exec(skipped[1]);
      reason = msg ? unescapeXml(msg[1]).slice(0, 600) : null;
    }

    out.push({
      name: unescapeXml(nameMatch[1]),
      file: fileMatch ? path.basename(unescapeXml(fileMatch[1])) : '(unattributed)',
      status,
      reason,
    });
  }
  return out;
}

// The suite takes ~30s, and nearly all of it is Windows spawning 232 child
// processes — raising --test-concurrency does not help (measured: 8/14/24 all land
// between 34s and 50s). So the way to make a rebuild fast is to not re-run at all
// when nothing it depends on has changed.
//
// AUDIT: the fingerprint covers test files AND the source they exercise. Miss the
// source half and the page would report yesterday's greens against today's code —
// a stale pass is worse than no page, because it reads as a fresh one.
const CACHE = path.join(V1_ROOT, 'reports', '.guarantees-cache.json');

// `root` is a test seam only (tests/unit/guarantees-fingerprint.test.js); the
// dashboard always fingerprints the real v1 root.
function fingerprint(root = V1_ROOT) {
  const watched = [];
  // AUDIT: the watched list must name EVERY suite dir. A test dir missing here is
  // worse than a missing page — its edits would not bust the cache, so the dashboard
  // would keep serving yesterday's greens for tests that changed today.
  for (const dir of [...SUITE_DIRS.map((d) => `tests/${d}`), 'lib', 'schemas']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    // RECURSIVE (2026-10-06): lib/probe/ is the first subfolder of lib/. A top-level
    // read missed it, so an engine/mode edit served stale greens on /ops. Pinned by
    // tests/unit/guarantees-fingerprint.test.js.
    for (const f of fs.readdirSync(abs, { recursive: true })) {
      if (!f.endsWith('.js')) continue;
      const st = fs.statSync(path.join(abs, f));
      watched.push(`${dir}/${f.split(path.sep).join('/')}:${st.size}:${st.mtimeMs}`);
    }
  }
  for (const f of ['server.js', 'db.js', 'token-usage.js']) {
    const abs = path.join(root, f);
    if (fs.existsSync(abs)) {
      const st = fs.statSync(abs);
      watched.push(`${f}:${st.size}:${st.mtimeMs}`);
    }
  }
  return require('crypto').createHash('sha1').update(watched.sort().join('|')).digest('hex');
}

function readCache(fp) {
  try {
    const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    if (c.fingerprint !== fp) return null;
    return { ...c.result, byFile: new Map(c.result.byFile), cached: true };
  } catch { return null; }
}

function writeCache(fp, result) {
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify({ fingerprint: fp, result: { ...result, byFile: [...result.byFile] } }));
  } catch { /* a cache that cannot be written is not a reason to fail the build */ }
}

/** → { byFile: Map<fileName, tests[]>, totals, silentFiles, exitCode, cached } */
function runUnitSuite({ fresh = false } = {}) {
  const fp = fingerprint();
  if (!fresh) {
    const hit = readCache(fp);
    if (hit) return hit;
  }
  const result = executeSuite();
  writeCache(fp, result);
  return { ...result, cached: false };
}

function executeSuite() {
  const files = unitFiles();
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=junit', ...files], {
    cwd: V1_ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    // AUDIT: copied from tests/run-unit.js on purpose. Without SUMMIT_TEST_HARNESS,
    // token-usage.js does not recognise this as a test run and may write rows to
    // production Supabase.
    env: { ...process.env, SUMMIT_TEST_HARNESS: '1' },
  });

  const tests = parseJunit(res.stdout || '');
  if (tests.length === 0) {
    throw new Error(
      `Parsed 0 tests from the junit reporter. exit=${res.status}\nstderr:\n${(res.stderr || '').slice(0, 2000)}`);
  }

  const byFile = new Map();
  for (const t of tests) {
    if (!byFile.has(t.file)) byFile.set(t.file, []);
    byFile.get(t.file).push(t);
  }

  const totals = tests.reduce(
    (a, t) => ((a[t.status] = (a[t.status] || 0) + 1), a),
    { pass: 0, fail: 0, pending: 0 });
  totals.total = tests.length;

  // A file that throws at require time reports no testcases at all. Named
  // explicitly, because otherwise a crashed file reads as a file with nothing in
  // it — the same way it would read if someone deleted its tests.
  const silentFiles = files
    .map((f) => path.basename(f))
    .filter((f) => !byFile.has(f));

  return { byFile, totals, silentFiles, exitCode: res.status };
}

module.exports = { runUnitSuite, parseJunit, unitFiles, CACHE, fingerprint };
