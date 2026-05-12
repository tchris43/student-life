// Playwright config — minimal scope for now: chromium only, smoke tests in
// tests/browser/. Server is started in TEST_MOCK_ANTHROPIC=1 mode so tests
// don't hit the real Anthropic API. Tests inject markdown directly via
// window.appendMessage rather than going through the chat round-trip, so the
// mock mode is just there to keep the server happy.
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'cross-env TEST_MOCK_ANTHROPIC=1 node server.js',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
