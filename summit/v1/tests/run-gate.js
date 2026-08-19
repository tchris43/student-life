#!/usr/bin/env node
// Deploy gate runner. Owns the mock-server lifecycle so a human can't forget
// to start it (which would make tests fail for the wrong reason and tempt a
// "the gate is broken" disable). One command, one mechanism, no manual setup.
//
// Wired to `npm test` and to .githooks/pre-push.
// Exits non-zero if any tier fails. Per CLAUDE.md: never disable the gate.

const { spawn, spawnSync } = require('child_process');
const http = require('http');

const PORT = process.env.PORT || 3000;
const SERVER_URL = `http://localhost:${PORT}`;
const READY_TIMEOUT_MS = 15000;
const POLL_INTERVAL_MS = 250;

let serverProc = null;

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

async function waitForReady(deadline) {
  while (Date.now() < deadline) {
    if (await probeOnce(1000)) return;
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error('server did not become ready within ' + READY_TIMEOUT_MS + 'ms');
}

async function main() {
  // AUDIT: refuse to run if something's already on the port. Otherwise the
  // gate would silently test against whatever non-mock server is there and
  // either pass-by-luck or fail-for-wrong-reason. Both poison the gate's signal.
  if (await probeOnce(500)) {
    console.error(`ERROR: something is already responding on ${SERVER_URL}`);
    console.error('  Stop the existing server before running the deploy gate.');
    process.exit(2);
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
      SUPABASE_URL: '',
      SUPABASE_SERVICE_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLog = '';
  serverProc.stdout.on('data', (d) => { serverLog += d.toString(); });
  serverProc.stderr.on('data', (d) => { serverLog += d.toString(); });
  serverProc.on('exit', (code) => {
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
  const unitResult = spawnSync(
    process.execPath,
    ['tests/run-unit.js'],
    { stdio: 'inherit' }
  );
  if (unitResult.status !== 0) failed = 1;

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
