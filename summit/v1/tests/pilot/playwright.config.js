// The CS111 pilot suite — one test per flow in notes/specs/cs111_pilot_flows.md.
//
// NOT PART OF THE DEPLOY GATE, on purpose. The flow file describes what Summit SHOULD
// do, so many of these tests are red by design. Putting them in the gate would block
// every push. Run them on demand: `npm run test:pilot` (see tests/pilot/README.md).
//
// THREE KINDS, three projects:
//   code         deterministic, mock AI. Always runs.
//   ai           real model judges real replies. Paid. Only with PILOT_AI=1.
//   constraints  timings printed as actual vs target, never pass/fail. Only with PILOT_MEASURE=1.
//
// TARGET. With no PILOT_BASE_URL the suite starts its own server on PILOT_PORT (3089,
// next to the gate's 3088) and never reuses a stranger's. Set PILOT_BASE_URL to run
// the same tests against staging; it refuses production by host and by sign-in project.
const { defineConfig, devices } = require('@playwright/test');
const { BASE_URL, IS_LOCAL, IS_MOCK_AI } = require('./helpers/world');

const PORT = new URL(BASE_URL).port;
const projects = [{ name: 'code', testDir: './code', timeout: 4 * 60_000 }];
if (process.env.PILOT_AI === '1') projects.push({ name: 'ai', testDir: './ai', timeout: 20 * 60_000 });
// Fault matrix (scripts/fault-matrix.js): one student session under FAIL_AT. Mock AI only.
if (process.env.PILOT_FAULTS === '1') projects.push({ name: 'faults', testDir: './faults', timeout: 10 * 60_000 });
if (process.env.PILOT_MEASURE === '1') projects.push({ name: 'constraints', testDir: './constraints', timeout: 45 * 60_000 });

module.exports = defineConfig({
  testDir: '.',
  fullyParallel: true,
  // 4 since 2026-10-06: the API limit is per signed-in user now (ruling #91), and every
  // test signs in as its own student, so parallel tests no longer share one budget.
  workers: process.env.PILOT_WORKERS ? Number(process.env.PILOT_WORKERS) : 4,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: '../../test-results/pilot-results.json' }]],
  outputDir: process.env.PILOT_OUTPUT_DIR || '../../test-results/pilot',
  // Every click, fill and page load is bounded. Without these a click on a button that
  // never enables waits until the TEST (or worker fixture) timeout, which is how one
  // stuck setup step used to eat half an hour.
  use: { baseURL: BASE_URL, trace: 'retain-on-failure', actionTimeout: 20_000, navigationTimeout: 30_000, ...devices['Desktop Chrome'] },
  projects,
  webServer: IS_LOCAL ? {
    command: 'node server.js',
    cwd: require('path').join(__dirname, '..', '..'),
    // PILOT_DB_* = a NON-production Supabase project (staging). Its real sign-in is then
    // used instead of the fake one, so it needs all three values.
    // AUDIT: SUPABASE_* are passed EXPLICITLY (blank unless PILOT_DB_* is set). An
    // inherited .env points at the production database; dotenv never overrides a
    // variable that is already set, even to ''. Leave these lines alone.
    env: {
      PORT,
      TEST_MOCK_ANTHROPIC: IS_MOCK_AI ? '1' : '',
      SUMMIT_TEST_AUTH: '1',
      SENTRY_ENABLED: '0',
      // FAIL_AT / FAIL_TIMES / FAIL_HANG_MS: fault injection (lib/fault-inject.js).
      FAIL_AT: process.env.FAIL_AT || '',
      FAIL_TIMES: process.env.FAIL_TIMES || '1',
      FAIL_HANG_MS: process.env.FAIL_HANG_MS || '',
      // A fault run never reaches a paid model: a call the mock AI does not cover
      // fails on a blank key instead of billing one.
      ...(process.env.PILOT_FAULTS === '1' ? { ANTHROPIC_API_KEY: 'blank-for-fault-runs' } : {}),
      SUPABASE_URL: process.env.PILOT_DB_URL || '',
      SUPABASE_SERVICE_KEY: process.env.PILOT_DB_SERVICE_KEY || '',
      SUPABASE_ANON_KEY: process.env.PILOT_DB_ANON_KEY || '',
    },
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 60_000,
  } : undefined,
});
