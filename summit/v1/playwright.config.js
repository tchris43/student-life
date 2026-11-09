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
  // WORKER COUNT IS CAPPED WHERE IT MATTERS (2026-09-01). Left unbounded, Playwright
  // runs CPU/2 workers; when the browser tier joined the deploy gate, that load made
  // wall-clock-sensitive specs fail intermittently -- a DIFFERENT one most runs
  // (scoring-wait, then paywall) and none on others. The specs were not wrong about
  // the product; they were racing each other for CPU. A gate that blocks a good push
  // at random is a gate people learn to bypass, which is the one outcome CLAUDE.md
  // rules out.
  // So the gate sets PW_WORKERS=2 (see tests/run-gate.js) and buys determinism for
  // roughly a minute. Interactive runs stay unbounded and fast.
  // NOTE: this reduces the ODDS of a load-induced flake, it does not prove any spec
  // is time-independent. A spec that still flakes at 2 workers has a real timing
  // assumption to fix -- see the scoring-wait fix for the shape of that.
  workers: process.env.PW_WORKERS ? Number(process.env.PW_WORKERS) : (process.env.CI ? 1 : undefined),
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
    // TRUSTED TESTS — tests/trusted/, one per test Taylor named and saw fail.
    // Ledger: docs/trusted.md. The deploy gate runs this project on EVERY push
    // (its own tier in tests/run-gate.js), not only on frontend changes.
    {
      name: 'trusted',
      testDir: './tests/trusted',
      // Browser specs only. Server-level trusted tests (*.test.js) are node:test files
      // run by the unit tier (tests/test-dirs.js); Playwright's default match would
      // try to load them too.
      testMatch: /.*\.spec\.js$/,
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
    // SUPABASE IS BLANKED — and the reason is CORRECTNESS, not speed. This was
    // committed once (74d3322), reverted with no explanation (59e3252), and is
    // restored here with the measurement that settles it. Same machine, same commit,
    // full tier, back to back:
    //     with these two set     215 passed, 0 failed, 58.9s
    //     without them           214 passed, 1 FAILED, 49.0s
    // The casualty is always the same spec — paywall.spec.js "Stripe Buy click WITH
    // Supabase session attaches Authorization: Bearer header". With a real Supabase
    // configured the server takes a different path and the spec's stubbed session
    // does not hold.
    //
    // The original commit justified this as a 21-minute slowdown. That did NOT
    // reproduce (49s vs 59s — blanking is marginally SLOWER), and overselling it is
    // the likeliest reason someone reverted it. The honest case is narrower and
    // stronger: without this, the tier's result depends on whether the developer's
    // .env happens to be populated, so main is green on one checkout and red on
    // another. Mirrors what the node tier already does (tests/run-gate.js).
    // db.isEnabled() reads '' as falsy, so the server falls back to CSV/in-memory.
    // Origin: Taylor 2026-09-01.
    // SENTRY_ENABLED: '0' for the same reason as the node tier — Sentry defaults ON, and
    // a browser-test server would otherwise report every run to the production project.
    env: { PORT: String(PORT), TEST_MOCK_ANTHROPIC: '1', SENTRY_ENABLED: '0', SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '' },
    url: BASE_URL,
    reuseExistingServer: REUSE,
    timeout: 30_000,
  },
});
