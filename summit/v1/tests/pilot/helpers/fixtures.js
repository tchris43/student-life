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

// The published probe is remembered per target in a gitignored file, so a run on a
// real model pays the decomposer once, not every run. Delete the file to republish
// (e.g. after a decomposer change).
const PROBE_CACHE = path.join(__dirname, '..', '..', '..', 'test-results', 'pilot-probe-cache.json');
function readProbeCache() { try { return JSON.parse(fs.readFileSync(PROBE_CACHE, 'utf8')); } catch { return {}; } }

/** Turn a failed shared setup into a SETUP skip inside the test that needed it. */
function needProbe(test, shared) {
  if (shared.error) W.setupSkip(test, shared.error);
  return shared;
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
    const result = { error: null, url: null, title: null, prof: null, world };
    // A throwaway `test`-shaped object: setupSkip throws, we keep the message.
    const recorder = { skip: (_c, reason) => { throw new Error(reason); } };
    try {
      const cached = W.USE_FAKE_AUTH ? null : readProbeCache()[W.BASE_URL];
      if (cached && !W.IS_MOCK_AI) {
        const prof = await W.newBrowserFor(browser, world);
        await W.logIn(prof.page, cached.creds);
        Object.assign(result, { url: cached.url, title: cached.title, prof });
      } else {
        const prof = await W.newPerson(recorder, browser, world, { label: 'prof', role: 'Instructor' });
        const probe = await W.publishProbe(recorder, prof.page);
        Object.assign(result, probe, { prof });
        if (!W.USE_FAKE_AUTH && !W.IS_MOCK_AI) {
          const all = readProbeCache();
          all[W.BASE_URL] = { url: probe.url, title: probe.title, creds: prof.creds };
          fs.mkdirSync(path.dirname(PROBE_CACHE), { recursive: true });
          fs.writeFileSync(PROBE_CACHE, JSON.stringify(all, null, 2));
        }
      }
    } catch (e) {
      result.error = String(e.message || e).replace(/^SETUP:\s*/, '');
    }
    await use(result);
    if (result.prof) await result.prof.context.close();
  }, { scope: 'worker', timeout: 8 * 60_000 }],
});

module.exports = { test, expect: base.expect, needProbe };
