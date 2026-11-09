#!/usr/bin/env node
// Deploy gate runner. Owns the mock-server lifecycle so a human can't forget
// to start it (which would make tests fail for the wrong reason and tempt a
// "the gate is broken" disable). One command, one mechanism, no manual setup.
//
// Wired to `npm test` and to .githooks/pre-push.
// Exits non-zero if any tier fails. Per CLAUDE.md: never disable the gate.

const { spawn, spawnSync } = require('child_process');

/** Bind :0, read what the OS handed us, release it. See the BROWSER TIER note. */
function askOsForAFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const http = require('http');
const net = require('net');

// The gate runs its OWN mock server and must never share a port with anything
// else. `let`, not `const`: when the default port is busy and the caller did not
// pin one, main() moves the whole gate to a free port rather than refusing.
// Origin: Taylor 2026-08-19 — a local dev server on 3000 blocked every gate run,
// including the pre-push hook, which is the one place a hard stop is most costly.
const PORT_WAS_PINNED = !!process.env.PORT;
let PORT = process.env.PORT || 3000;
let SERVER_URL = `http://localhost:${PORT}`;
// AUDIT: 15s was not enough for a COLD start. The first `node server.js` in a
// freshly-created worktree pays for an uncached node_modules walk (Windows +
// on-access AV scanning), and that regularly runs past 15s — the server then
// comes up healthy a second later, but the gate has already exited 2 and
// close-worktree.ps1 reports "deploy gate FAILED", which reads as a code fault
// and sends you hunting a bug that does not exist.
// Origin: Taylor 2026-09-11 — close-worktree.ps1 on prof-report-dedupe failed
// exactly this way; re-running the same gate untouched passed all 226 tests.
// The timeout only bounds a HANG: a server that crashes is now detected by its
// exit, not by waiting this out, so a generous value costs nothing on failure.
const READY_TIMEOUT_MS = Number(process.env.GATE_READY_TIMEOUT_MS) || 90000;
const POLL_INTERVAL_MS = 250;

let serverProc = null;
// null while the child is alive; its exit code (or signal) once it is not.
let serverExit = null;

function killServer() {
  if (!serverProc || serverProc.killed) return;
  // AUDIT: On Windows, child.kill('SIGTERM') is silently ignored by node
  // children — the call returns true but the process keeps running, holding
  // port 3000 and breaking the next gate invocation. Use taskkill /T /F to
  // terminate the process tree. spawnSync so cleanup completes before the
  // 'exit' handler returns; .pid can be undefined if spawn never succeeded.
  try {
    if (process.platform === 'win32' && serverProc.pid) {
      spawnSync('taskkill', ['/pid', String(serverProc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      serverProc.kill('SIGTERM');
    }
  } catch (_) {}
}

// AUDIT: server child must die even on Ctrl-C / parent crash. Without these
// handlers a zombie node.exe holds port 3000 and the next gate run fails.
process.on('exit', killServer);
process.on('SIGINT', () => { killServer(); process.exit(130); });
process.on('SIGTERM', () => { killServer(); process.exit(143); });

function probeOnce(timeoutMs) {
  return new Promise((resolve) => {
    const req = http.get(SERVER_URL + '/', (res) => {
      res.resume();
      resolve(res.statusCode && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve(false); });
  });
}

// Two distinct failures wear one message otherwise: the server DIED (bad code,
// bad env, port stolen) and the server is merely SLOW. Waiting out the full
// timeout on a dead child is pure delay, and reporting "did not become ready"
// for a crash hides the exit code that names the cause. serverExit is set by the
// child's 'exit' handler in main().
async function waitForReady(deadline) {
  while (Date.now() < deadline) {
    if (serverExit !== null) {
      throw new Error(`server process exited with code ${serverExit} before it was ready`);
    }
    if (await probeOnce(1000)) return;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error(
    'server did not become ready within ' + READY_TIMEOUT_MS + 'ms, and the process is still alive '
    + '(raise GATE_READY_TIMEOUT_MS if this is a slow cold start)'
  );
}

// Ask the OS for an unused port by binding :0 and reading back what it gave us.
// Racy in principle (it is released before the server binds it); main() re-probes
// after moving, which closes the realistic window.
function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Can the gate's own server actually BIND this port? An HTTP probe cannot answer
// that: a process can hold a port at the TCP level while never speaking HTTP —
// a half-dead dev server, a zombie left by a killed session, a proxy that accepts
// and hangs. probeOnce() times out against all of those and reports "free", the
// gate then starts its server on a port it cannot have, and the only symptom is
// "server did not become ready within 15000ms" with an empty server log.
// Origin: Taylor 2026-08-31 — a zombie from a concurrent session held 3000 exactly
// this way and blocked a push; by the time it was diagnosed the zombie had exited,
// which is the signature of a port race rather than a code fault.
function isPortBindable(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '0.0.0.0', () => srv.close(() => resolve(true)));
  });
}

async function main() {
  // AUDIT: refuse to run if something's already on the port. Otherwise the
  // gate would silently test against whatever non-mock server is there and
  // either pass-by-luck or fail-for-wrong-reason. Both poison the gate's signal.
  // Two distinct conditions, both meaning "not ours": something ANSWERS HTTP here,
  // or something merely HOLDS the port. Checking only the first is what let the
  // zombie case through.
  const answering = await probeOnce(500);
  const held = answering || !(await isPortBindable(PORT));
  if (held) {
    if (PORT_WAS_PINNED) {
      // An explicit PORT is an instruction, not a preference — honor it and stop,
      // so a CI config that pins a port never silently drifts to another one.
      console.error(answering
        ? `ERROR: something is already responding on ${SERVER_URL}`
        : `ERROR: port ${PORT} is held by another process (it accepts connections but does not answer HTTP)`);
      console.error('  PORT was set explicitly, so the gate will not move. Stop that server.');
      process.exit(2);
    }
    const free = await findFreePort();
    console.log(answering
      ? `Port ${PORT} is busy (a dev server?) — running the gate on ${free} instead.`
      : `Port ${PORT} is held but not answering (a zombie?) — running the gate on ${free} instead.`);
    PORT = free;
    SERVER_URL = `http://localhost:${PORT}`;
    if (await probeOnce(500) || !(await isPortBindable(PORT))) {
      // Something grabbed it between the probe and now. Rare, but a gate that
      // tests an unknown server is worse than a gate that stops.
      console.error(`ERROR: ${SERVER_URL} became busy while starting. Re-run the gate.`);
      process.exit(2);
    }
  }

  console.log('Starting mock-mode server...');
  // AUDIT: Force CSV storage (not Supabase) during gate runs.
  // The token-usage integration test reads token-usage.csv to verify the
  // capture path fired. If the server's dotenv pulls SUPABASE_URL +
  // SUPABASE_SERVICE_KEY from .env, recordTokenUsage routes writes to the DB
  // instead and the test sees no new CSV row → flakes. Passing empty strings
  // here works because dotenv's default `override: false` does not replace
  // existing keys, even when their values are empty, and db.isEnabled()
  // treats empty strings as falsy (db.js#getClient: `if (!url || !key) return null`).
  // Same env is inherited by the unit-test child process, so the test's own
  // skip-when-Supabase-configured guard matches the server's storage choice.
  serverProc = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      TEST_MOCK_ANTHROPIC: '1',
      // Sentry is ON by default in production, so a spawned server would report every
      // gate run to the live project — mixing CI traffic with real learner traffic in
      // the data we would later reason from. The gate is not production; switch it off.
      SENTRY_ENABLED: '0',
      // Explicit: PORT may have been MOVED off process.env.PORT just above, and
      // the server would otherwise bind the original busy port and never be ready.
      PORT: String(PORT),
      SUPABASE_URL: '',
      SUPABASE_SERVICE_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLog = '';
  serverProc.stdout.on('data', (d) => { serverLog += d.toString(); });
  serverProc.stderr.on('data', (d) => { serverLog += d.toString(); });
  serverProc.on('exit', (code, signal) => {
    serverExit = code !== null ? code : `signal ${signal}`;
    if (code !== null && code !== 0) {
      console.error(`Server exited unexpectedly with code ${code}.`);
      console.error('--- server log ---');
      console.error(serverLog);
    }
  });

  try {
    await waitForReady(Date.now() + READY_TIMEOUT_MS);
  } catch (err) {
    console.error('ERROR: ' + err.message);
    console.error('--- server log ---');
    console.error(serverLog);
    process.exit(2);
  }
  console.log('Server ready.\n');

  let failed = 0;

  console.log('========================================');
  console.log('  SERVER TIER');
  console.log('========================================');
  // AUDIT: Node-based runner — replaced the previous `bash tests/regression.sh`
  // call so the gate doesn't depend on bash/WSL being installed. Same tests,
  // same assertions, same exit semantics.
  // The gate STARTS its own server on PORT (above), so the server tier must be
  // pointed at THAT one. Without this it fell back to its own localhost:3000
  // default and silently tested whatever else was listening there — a running dev
  // server — which fails on sign_in_required and reads as a code regression.
  // Origin: Taylor 2026-08-19, gate blocked by his own local server.
  const serverResult = spawnSync(
    process.execPath,
    ['tests/server-tier.js'],
    { stdio: 'inherit', env: { ...process.env, SERVER: SERVER_URL } }
  );
  if (serverResult.status !== 0) failed = 1;

  console.log('');
  console.log('========================================');
  console.log('  CLIENT UNIT TIER');
  console.log('========================================');
  // AUDIT: Discovery delegated to tests/run-unit.js. Direct `node --test
  // tests/unit/` does not reliably walk directories on Node 24 / Windows
  // (fails with Module._resolveFilename). The wrapper enumerates files and
  // passes them as explicit args. Adding a new *.test.js file under
  // tests/unit/ still lights it up automatically.
  // AUDIT (#350): SUMMIT_TEST_HARNESS is threaded through so token-usage.js can
  // tell "this process is a test" from "this process is in mock mode" — a unit
  // test may legitimately clear TEST_MOCK_ANTHROPIC and still must never write
  // to the production cost table.
  const unitResult = spawnSync(
    process.execPath,
    ['tests/run-unit.js'],
    { stdio: 'inherit', env: { ...process.env, SUMMIT_TEST_HARNESS: '1' } }
  );
  if (unitResult.status !== 0) failed = 1;

  console.log('');
  console.log('========================================');
  console.log('  BROWSER TIER');
  console.log('========================================');
  // WHY THIS TIER EXISTS (added 2026-09-01). It did not, and that is exactly how
  // scroll-reachability.spec.js sat fully red for twelve days while every push
  // reported "ALL TIERS PASSED": its openReport helper asserted a screen that
  // stopped being the landing view on 2026-08-20, so four scroll tests timed out
  // before a single assertion ran. A suite nothing runs is the same as no suite.
  //
  // These are the ONLY tests that can settle a scroll/overflow/mobile-layout claim,
  // per CLAUDE.md -- reading CSS cannot. That makes them gate material, not optional.
  //
  // Playwright starts and stops its own server per playwright.config.js, separate
  // from the one the gate spawns above, so no PORT is threaded through here.
  //
  // AUDIT: this is the slowest tier (~10-30s). If it ever becomes the reason someone
  // wants to bypass the gate, the answer is to speed it up or shard it -- never to
  // drop it back out. A gate that can be waived is theater.
  // PW_PORT IS CHOSEN AT RUNTIME, NOT HARDCODED. playwright.config.js defaults to
  // 3088, which is also the port the gate's own server tier dodges to -- and on
  // 2026-09-01 that port was held by another worktree's Summit, so 7 browser specs
  // ran against a DIFFERENT checkout and failed for reasons unrelated to this code.
  // Pinning a second fixed port (3211) just moved the collision: the very next gate
  // run died with "3211 is already used". Taylor runs several worktrees and dev
  // servers at once, so ANY constant is eventually somebody else's port.
  // askOsForAFreePort binds :0, lets the OS pick, and releases it. There is a
  // narrow race between release and Playwright binding, which is why the config
  // still refuses to reuse a stranger's server: a lost race is a loud startup
  // error, never a silent wrong-app run.
  // SCOPED TO FRONTEND CHANGES (Taylor 2026-09-01). This tier is the slowest by an
  // order of magnitude (~60s vs ~25s for everything else), and it runs on every push
  // from every worktree. Taylor runs five or six at once, so the cost is paid many
  // times a day for changes that cannot possibly affect a rendered page — a prompt
  // edit, a migration, a note, a lib-only refactor.
  //
  // ⚠️ THIS NARROWS THE GATE, SO IT FAILS **OPEN**, ALWAYS. Every uncertain case runs
  // the tier: no upstream, a detached HEAD, a git invocation that errors, an empty
  // diff we cannot explain. The only path that skips is one where we positively
  // enumerated the changed files and none of them was frontend. Per CLAUDE.md the
  // answer to a slow gate is never to drop coverage — this drops *redundant runs* of
  // coverage, and a wrong guess here costs a red main, which is what the tier exists
  // to prevent.
  //
  // server.js IS on the list even though it is mostly backend: it serves the HTML and
  // defines the routes the pages call, so a change there can break a spec. That keeps
  // the tier running more often than a minimal list would, and that is the intended
  // side of the tradeoff.
  //
  // Force it on with GATE_BROWSER=1 (or off, deliberately, with GATE_BROWSER=0).
  const FRONTEND_PATTERNS = [
    'summit/v1/public/',
    'summit/v1/tests/browser/',
    'summit/v1/playwright.config.js',
    'summit/v1/server.js',
  ];

  function changedFiles() {
    // Committed-but-unpushed + working tree. Either half failing means "unknown".
    const range = spawnSync('git', ['rev-parse', '--abbrev-ref', '@{upstream}'], { encoding: 'utf8' });
    if (range.status !== 0) return null;                       // no upstream → run
    const diff = spawnSync('git', ['diff', '--name-only', `${range.stdout.trim()}...HEAD`], { encoding: 'utf8' });
    if (diff.status !== 0) return null;                        // git said no → run
    const dirty = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
    if (dirty.status !== 0) return null;
    const dirtyPaths = dirty.stdout.split('\n').map((l) => l.slice(3).trim()).filter(Boolean);
    return diff.stdout.split('\n').map((s) => s.trim()).filter(Boolean).concat(dirtyPaths);
  }

  let runBrowser = true;
  let skipReason = '';
  if (process.env.GATE_BROWSER === '0') {
    runBrowser = false;
    skipReason = 'GATE_BROWSER=0 set explicitly';
  } else if (process.env.GATE_BROWSER !== '1') {
    const files = changedFiles();
    if (files && files.length && !files.some((f) => FRONTEND_PATTERNS.some((p) => f.startsWith(p)))) {
      runBrowser = false;
      skipReason = `${files.length} changed file(s), none under ${FRONTEND_PATTERNS.join(', ')}`;
    }
  }

  if (!runBrowser) {
    console.log(`SKIPPED — ${skipReason}.`);
    console.log('  Run it anyway with GATE_BROWSER=1.');
  } else {
    const browserPort = process.env.PW_PORT || String(await askOsForAFreePort());
    const browserResult = spawnSync(
      process.execPath,
      ['node_modules/@playwright/test/cli.js', 'test', '--project=chromium', '--reporter=line'],
      { stdio: 'inherit', env: { ...process.env, PW_PORT: browserPort, PW_WORKERS: process.env.PW_WORKERS || '2' } }
    );
    if (browserResult.status !== 0) failed = 1;
  }

  console.log('');
  console.log('========================================');
  console.log('  TRUSTED TIER');
  console.log('========================================');
  // tests/trusted/ — tests Taylor named and watched fail (ledger: docs/trusted.md).
  // NOT scoped like the browser tier above: they cover server logic as well as pages
  // (the scoring give-up lives in lib/probe/engine.js), so a lib-only push must run
  // them too. Mock AI, no paid calls. GATE_TRUSTED=0 is NOT offered on purpose.
  {
    const trustedPort = String(await askOsForAFreePort());
    const trustedResult = spawnSync(
      process.execPath,
      ['node_modules/@playwright/test/cli.js', 'test', '--project=trusted', '--reporter=line'],
      { stdio: 'inherit', env: { ...process.env, PW_PORT: trustedPort, PW_WORKERS: '1' } }
    );
    if (trustedResult.status !== 0) failed = 1;
  }

  console.log('');
  if (failed === 0) {
    console.log('ALL TIERS PASSED. Deploy gate clear.');
  } else {
    console.log('ONE OR MORE TIERS HAD FAILURES — deploy blocked.');
  }

  process.exit(failed);
}

main().catch((err) => {
  console.error('Gate runner crashed:', err);
  process.exit(2);
});
