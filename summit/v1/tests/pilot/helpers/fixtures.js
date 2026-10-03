// Playwright fixtures for the pilot suite.
//
// `world`        the fake sign-in service's accounts, one per test.
// `sharedProbe`  ONE instructor + ONE published probe per worker, reused by every test
//                that only needs "a probe exists". Publishing runs the decomposer, which
//                is minutes and (on a real model) money — doing it per test would make
//                a staging run cost ~15x more for no extra signal. Tests that change the
//                probe itself (closing it, counting its students) publish their own.

const base = require('@playwright/test');
const W = require('./world');

/** Turn a failed shared setup into a SETUP skip inside the test that needed it. */
function needProbe(test, shared) {
  if (shared.error) W.setupSkip(test, shared.error);
  return shared;
}

const test = base.test.extend({
  world: async ({}, use) => { await use(W.newWorld()); },

  sharedProbe: [async ({ browser, playwright }, use) => {
    const request = await playwright.request.newContext();
    await W.assertRemoteIsNotProduction(request);
    await request.dispose();

    const world = W.newWorld();
    const result = { error: null, url: null, title: null, prof: null, world };
    // A throwaway `test`-shaped object: setupSkip throws, we keep the message.
    const recorder = { skip: (_c, reason) => { throw new Error(reason); } };
    try {
      const prof = await W.newPerson(recorder, browser, world, { label: 'prof', role: 'Instructor' });
      const probe = await W.publishProbe(recorder, prof.page);
      Object.assign(result, probe, { prof });
    } catch (e) {
      result.error = String(e.message || e).replace(/^SETUP:\s*/, '');
    }
    await use(result);
    if (result.prof) await result.prof.context.close();
  }, { scope: 'worker', timeout: 8 * 60_000 }],
});

module.exports = { test, expect: base.expect, needProbe };
