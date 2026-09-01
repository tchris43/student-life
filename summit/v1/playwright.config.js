// Playwright config — chromium only, smoke tests in tests/browser/. Server is
// started in TEST_MOCK_ANTHROPIC=1 mode so tests don't hit the real Anthropic API.
// Tests inject markdown directly via window.appendMessage rather than going through
// the chat round-trip, so the mock mode is just there to keep the server happy.
//
// PORT / reuse policy — this is load-bearing, don't "simplify" it back:
//   The old config hardcoded :3000 with reuseExistingServer:!CI. Port 3000 is
//   routinely held by another checkout's dev server, and Playwright's reuse check
//   is only "does something answer 200 here" — so EVERY browser spec would silently
//   run against a DIFFERENT app and fail in confusing, unrelated ways. That is a
//   failure mode where the tests lie, which is worse than not having them.
//   So: default to 3088 (the same collision-dodging port the deploy gate uses),
//   and NEVER reuse a stranger's server. With reuseExistingServer:false, an
//   occupied port is a loud startup error naming the port instead of a silent
//   wrong-app run.
//   Escape hatches, both explicit and opt-in only:
//     PW_PORT=<n>        run against a different port
//     PW_REUSE_SERVER=1  attach to an already-running server on PW_PORT (fast
//                        iteration; you are asserting it is THIS app)
const { defineConfig, devices } = require('@playwright/test');

const PORT = Number(process.env.PW_PORT || 3088);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`PW_PORT must be a valid port number, got: ${process.env.PW_PORT}`);
}
const BASE_URL = `http://localhost:${PORT}`;
// AUDIT: opt-in only. Turning this on by default is exactly the bug this config
// was rewritten to remove — Playwright cannot tell our server from someone else's.
const REUSE = process.env.PW_REUSE_SERVER === '1';

module.exports = defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // PORT is passed through explicitly so the app listens where baseURL points.
    // If these two ever drift, every spec 404s — keep them both derived from PORT.
    //
    // AUDIT: do NOT reintroduce `cross-env` here. It is installed, but Playwright
    // spawns webServer without `node_modules/.bin` on PATH, so the command dies with
    // "'cross-env' is not recognized" and the whole browser tier reports only
    // "Process from config.webServer was not able to start" — an error that names the
    // symptom and not the cause. Playwright's own `env` option is cross-platform by
    // construction, which is the only thing cross-env was doing here.
    // Origin: Taylor 2026-09-01, when the browser tier first ran inside the deploy gate.
    command: `node server.js`,
    //
    // SUPABASE IS BLANKED, mirroring what the node tier already does for its own
    // server (tests/run-gate.js:165). Without this the browser tier inherits the
    // checkout's REAL .env: every request the server makes goes to the live project
    // and, with no network, spends a 10s UND_ERR_CONNECT_TIMEOUT before failing.
    // The tier does not just get slow (21 min vs 55s) — it gets NONDETERMINISTIC,
    // failing a rotating handful of specs that have nothing to do with the change
    // under test, and only in checkouts that have a populated .env. db.isEnabled()
    // reads '' as falsy, so the server falls back to CSV/in-memory exactly as the
    // node tier already runs it. Origin: Taylor 2026-09-01, first gate run after
    // the browser tier landed — 4 unrelated specs red on main, green with these set.
    env: { PORT: String(PORT), TEST_MOCK_ANTHROPIC: '1', SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '' },
    url: BASE_URL,
    reuseExistingServer: REUSE,
    timeout: 30_000,
  },
});
