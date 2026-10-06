// Playwright fixtures for the pilot suite.
//
// `world`        the fake sign-in service's accounts, one per test.
// `sharedProbe`  ONE instructor + ONE published probe per worker, reused by every test
//                that only needs "a probe exists". Publishing runs the decomposer, which
//                is minutes and (on a real model) money — doing it per test would make
//                a staging run cost ~15x more for no extra signal. Tests that change the
//                probe itself (closing it, counting its students) publish their own.

const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const W = require('./world');
const Accounts = require('./accounts');

// The published probe (and the instructor who owns it) is remembered per target in a
// gitignored file, so a run does not sign up an instructor and build a probe in every
// worker. That matters more than it looks: Playwright throws a worker away after every
// failed test, and this suite has many expected reds, so per-worker setup used to run
// a dozen times a run — and when one build got stuck, every new worker waited on it.
// Delete the file to start fresh (e.g. after a decomposer change).
const RESULTS_DIR = path.join(__dirname, '..', '..', '..', 'test-results');
const PROBE_CACHE = path.join(RESULTS_DIR, 'pilot-probe-cache.json');
const PROBE_LOCK = path.join(RESULTS_DIR, 'pilot-probe-cache.lock');
// Keyed by where the app runs AND which database it uses AND which AI: a probe built on
// one is meaningless on another.
const CACHE_KEY = [W.BASE_URL, process.env.PILOT_DB_URL || '-', W.IS_MOCK_AI ? 'mock' : 'real'].join(' | ');
// Hard bound on the whole shared setup, well under the fixture's own timeout, so a stuck
// step ends as a SETUP skip with a reason rather than a fixture timeout.
const SETUP_BUDGET_MS = 6 * 60_000;
const FIXTURE_TIMEOUT_MS = 8 * 60_000;

function readProbeCache() { try { return JSON.parse(fs.readFileSync(PROBE_CACHE, 'utf8')); } catch { return {}; } }
function writeProbeCache(entry) {
  const all = readProbeCache();
  if (entry) all[CACHE_KEY] = entry; else delete all[CACHE_KEY];
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.writeFileSync(PROBE_CACHE, JSON.stringify(all, null, 2));
}

// Every worker in one run shares the runner process as its parent, so its pid names
// "this run". A lock or failure left by an earlier run is ignored.
const RUN_ID = String(process.ppid);
const PROBE_FAILED = path.join(RESULTS_DIR, 'pilot-probe-failed.json');

/** Take the "I am building the shared probe" lock. Stale after the setup budget or run. */
function tryLock() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  try {
    const st = fs.statSync(PROBE_LOCK);
    const owner = fs.readFileSync(PROBE_LOCK, 'utf8');
    if (owner !== RUN_ID || Date.now() - st.mtimeMs > SETUP_BUDGET_MS) fs.rmSync(PROBE_LOCK, { force: true });
  } catch { /* no lock */ }
  try { const fd = fs.openSync(PROBE_LOCK, 'wx'); fs.writeSync(fd, RUN_ID); fs.closeSync(fd); return true; } catch { return false; }
}
function unlock() { fs.rmSync(PROBE_LOCK, { force: true }); }

// If the shared setup already failed in THIS run, every later worker skips at once with
// the same reason. Playwright replaces the worker after each failed test; without this,
// each replacement re-ran the whole stuck setup (minutes each, a dozen times a run).
function earlierFailure() {
  try { const f = JSON.parse(fs.readFileSync(PROBE_FAILED, 'utf8')); return f.run === RUN_ID ? f.error : null; } catch { return null; }
}
function recordFailure(error) {
  try { fs.writeFileSync(PROBE_FAILED, JSON.stringify({ run: RUN_ID, error, at: new Date().toISOString() })); } catch { /* best effort */ }
}

function withDeadline(promise, ms, what) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms / 1000}s`)), ms); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Check the cached probe is still published.
 *
 * FAST PATH (2026-10-06): with a staging DB, ask the app's owner-scoped status
 * endpoint with a token for the cached instructor — no browser, no sign-in form, no
 * professor page. That used to cost ~10s of every single-flow run. The instructor's
 * browser is then opened only if a test asks for it (result.profPage()).
 */
async function useCachedProbe(browser, world, cached) {
  if (Accounts.canMakeAccountsDirectly() && cached.creds) {
    const materialId = new URL(cached.url).searchParams.get('materialId');
    const live = await Accounts.materialIsPublished(W.BASE_URL, cached.creds, materialId).catch(() => false);
    return live ? { url: cached.url, title: cached.title, prof: null, creds: cached.creds } : null;
  }
  const prof = await W.newBrowserFor(browser, world);
  try {
    await W.logIn(prof.page, cached.creds);
    if (cached.title && !(await W.probeStillPublished(prof.page, cached.title))) throw new Error('cached probe no longer published');
    return { url: cached.url, title: cached.title, prof };
  } catch (e) {
    await prof.context.close().catch(() => {});
    return null;
  }
}

/** Turn a failed shared setup into a SETUP skip inside the test that needed it. */
function needProbe(test, shared) {
  if (shared.error) W.setupSkip(test, shared.error);
  return shared;
}

async function buildSharedProbe(browser, world, result, recorder) {
  if (W.USE_FAKE_AUTH) {
    // Fake sign-in lives in this worker's memory only; nothing to share or cache.
    const prof = await W.newPerson(recorder, browser, world, { label: 'prof', role: 'Instructor' });
    result.prof = prof;
    Object.assign(result, await W.publishProbe(recorder, prof.page));
    return;
  }
  const started = Date.now();
  while (Date.now() - started < SETUP_BUDGET_MS) {
    // A worker that was waiting on the lock must not rebuild after the builder failed.
    const failed = earlierFailure();
    if (failed) throw Object.assign(new Error(failed), { already: true });
    const cached = readProbeCache()[CACHE_KEY];
    if (cached) {
      const got = await useCachedProbe(browser, world, cached);
      if (got) { Object.assign(result, got); return; }
      // Only drop the entry if nobody replaced it meanwhile.
      if (readProbeCache()[CACHE_KEY]?.url === cached.url) writeProbeCache(null);
    }
    if (tryLock()) {
      try {
        const prof = await W.newPerson(recorder, browser, world, { label: 'prof', role: 'Instructor' });
        result.prof = prof;
        const probe = await W.publishProbe(recorder, prof.page);
        Object.assign(result, probe);
        result.creds = prof.creds;
        writeProbeCache({ url: probe.url, title: probe.title, creds: prof.creds, createdAt: new Date().toISOString() });
        return;
      } finally { unlock(); }
    }
    // Another worker is building it; wait for its cache entry.
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`no shared probe within ${SETUP_BUDGET_MS / 1000}s (another worker held the build lock the whole time)`);
}

const test = base.test.extend({
  // On failure, attach what EVERY open page showed. Playwright's own snapshot picks
  // one page, and with an instructor and a student open it usually picks the wrong one.
  world: async ({ browser }, use, testInfo) => {
    const before = new Set(browser.contexts());
    await use(W.newWorld());
    if (testInfo.status === testInfo.expectedStatus) return;
    let i = 0;
    for (const ctx of browser.contexts()) {
      if (before.has(ctx)) continue;
      for (const page of ctx.pages()) {
        const snap = await page.locator('body').ariaSnapshot({ timeout: 3_000 }).catch(() => '(no snapshot)');
        await testInfo.attach(`page-${++i}`, { body: `${page.url()}\n\n${snap}`, contentType: 'text/plain' });
      }
    }
  },

  sharedProbe: [async ({ browser, playwright }, use) => {
    const request = await playwright.request.newContext();
    await W.assertRemoteIsNotProduction(request);
    await request.dispose();

    const world = W.newWorld();
    const result = { error: null, url: null, title: null, prof: null, creds: null, world };
    // The instructor's page, opened on first use (most tests never need it).
    result.profPage = async () => {
      if (!result.prof) {
        const prof = await W.newBrowserFor(browser, world);
        await W.logIn(prof.page, result.creds);
        result.prof = prof;
      }
      return result.prof.page;
    };
    // A throwaway `test`-shaped object: setupSkip throws, we keep the message.
    const recorder = { skip: (_c, reason) => { throw new Error(reason); } };
    const started = Date.now();
    const failedBefore = earlierFailure();
    if (failedBefore) {
      result.error = `${failedBefore} (failed in another worker this run; not retried)`;
      await use(result);
      return;
    }
    try {
      await withDeadline(buildSharedProbe(browser, world, result, recorder), SETUP_BUDGET_MS + 30_000, 'building the shared probe');
    } catch (e) {
      result.error = String(e.message || e).replace(/^SETUP:\s*/, '');
      if (e.already) result.error += ' (failed in another worker this run; not retried)';
      else recordFailure(result.error);
      console.log(`[pilot] shared probe setup failed after ${Math.round((Date.now() - started) / 1000)}s: ${result.error}`);
    }
    await use(result);
    if (result.prof) await result.prof.context.close().catch(() => {});
  }, { scope: 'worker', timeout: FIXTURE_TIMEOUT_MS }],
});

module.exports = { test, expect: base.expect, needProbe };
