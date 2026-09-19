// CONTRACT TEST — the two endpoints that carry the door flags to a browser.
//
// WHY THIS EXISTS. The blast-radius pass on the 2026-09-18 learner-door change found that
// both surfaces the flags ride on are shared, and that every existing test which touches
// them stubs the response rather than exercising it:
//
//   * `availableModes` — professor.html:1203 and :1219 read it by MEMBERSHIP, and five
//     browser specs hard-code the stub `availableModes: ['gapfinder']`, so not one of
//     them would notice if the server started shipping 'pretest' to every professor.
//   * the `/payload` body — decomposition-view.html:706 and probe-design.html:555 read
//     named fields off it. Adding `doorFlags` is inert for them ONLY because nobody
//     deep-equals the whole body; that is an assumption worth pinning rather than
//     re-deriving.
//
// So this is ONE test on each surface asserting the invariant its consumers rely on, not
// one test per consumer. The load-bearing direction is OFF: with no flag set, a professor
// may create exactly one mode and the learner page is told exactly one door is shut.
//
// THE HONEST FLOOR, stated rather than papered over. This covers the OFF path at the
// endpoint level and cannot cover the ON path there: DOOR_FLAGS is captured once at boot
// (server.js:146), so flipping process.env inside a running process cannot move it. The
// ON path is proven at the module level in door-flags.test.js, at the page level in
// dashboard-pretest-door.spec.js, and — for the professor's probe-design screen — only
// by the manual check NEEDS-SERVER.md described. Nothing here drives a real browser.
//
// Harness mirrors probe-v2-routes.test.js: real app on an ephemeral port, the test-auth
// header, db.* mocked directly.
//
// Origin: Taylor 2026-09-18 (blast-radius on the learner Pre-Test door).

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
// Belt and braces: this file asserts the OFF path, so it must not inherit an ON flag from
// a developer's shell. Deleted BEFORE server.js is required, since DOOR_FLAGS is read at
// module-eval time — setting it afterwards would be a no-op and the test would lie.
delete process.env.PRE_TEST_DOOR_ENABLED;
delete process.env.DEEP_CONCEPT_DOOR_ENABLED;

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = {
  listProbeMaterials: db.listProbeMaterials,
  getProbeMaterialConfig: db.getProbeMaterialConfig,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

const AUTH = { 'X-Test-User-Id': 'u-door-contract' };

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => { restoreDb(); return new Promise((r) => server.close(r)); });

const get = (path, headers = {}) => fetch(`${baseUrl}${path}`, { headers });

// ===== SURFACE 1 — GET /api/door-flags, the learner page's only source =====

// CE: return the raw env strings, or default a field to true, or gate the route behind
// auth (dashboard.html calls it with a plain fetch and would fail closed forever).
test('door-flags: unauthenticated, and both doors shut by default', async () => {
  const res = await get('/api/door-flags');
  assert.equal(res.status, 200, 'the learner page calls this without an Authorization header');
  assert.deepEqual(await res.json(), { preTest: false, deepConcept: false });
});

// CE: send `{ preTest: 'false' }` or `{ preTest: 0 }`. dashboard.html compares with
// === true, so a non-boolean is safe — but it is safe by ACCIDENT unless pinned here.
test('door-flags: the fields are real booleans, never env strings', async () => {
  const body = await (await get('/api/door-flags')).json();
  for (const k of ['preTest', 'deepConcept']) {
    assert.equal(typeof body[k], 'boolean', `${k} must be a boolean`);
  }
});

// ===== SURFACE 2 — availableModes, which professor.html reads by membership =====

// CE: drop the `extraProbeModes()` guard and push 'pretest' unconditionally, or let a
// stray flag leak into this process. Five browser specs stub this response and would all
// stay green; this is the only thing that would go red.
test('availableModes: with no flag set, a professor may create exactly one mode', async (t) => {
  t.after(restoreDb);
  db.listProbeMaterials = async () => [];
  const res = await get('/api/probe/v2/materials', AUTH);
  assert.equal(res.status, 200);
  const { availableModes } = await res.json();
  assert.deepEqual(availableModes, ['gapfinder']);
});

// CE: reverse the push order so extraProbeModes() runs before 'gapfinder' is seeded, or
// let a mistake in door-flags.js take the one real mode away. professor.html hides the
// whole picker when only one option exists, so losing gapfinder is silent, not loud.
test('availableModes: gapfinder is always present and always first', async (t) => {
  t.after(restoreDb);
  db.listProbeMaterials = async () => [];
  const { availableModes } = await (await get('/api/probe/v2/materials', AUTH)).json();
  assert.equal(availableModes[0], 'gapfinder');
});

// ===== SURFACE 3 — the /payload body, which gained a field =====

// CE: replace the five named fields with a whole-body rewrite, or drop one while adding
// doorFlags. decomposition-view.html and probe-design.html each read a different subset
// by name, so a dropped field renders an empty page rather than erroring.
test('payload: doorFlags is ADDITIVE — every field its two consumers read survives', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => ({
    payload: { seeds: [1] }, status: 'ready', reportMode: 'completion', title: 'Hashing',
  });
  const res = await get('/api/probe/v2/material/m1/payload', AUTH);
  assert.equal(res.status, 200);
  const body = await res.json();
  for (const k of ['payload', 'status', 'reportMode', 'designable', 'title']) {
    assert.ok(Object.hasOwn(body, k), `the ${k} field must survive — a consumer reads it by name`);
  }
  assert.deepEqual(body.doorFlags, { preTest: false, deepConcept: false },
    'probe-design.html reads body.doorFlags and shows one door when it is absent or off');
});

// CE: hand the client the raw env, or a nested/renamed shape. probe-design.html's gate
// tests `incoming.preTest === true` on exactly this object; a shape change is silent
// there — it simply keeps showing one door forever, which looks like the flag working.
test('payload: doorFlags is the same shape /api/door-flags serves', async (t) => {
  t.after(restoreDb);
  db.getProbeMaterialConfig = async () => ({ payload: {}, status: 'ready', reportMode: 'completion' });
  const fromPayload = (await (await get('/api/probe/v2/material/m1/payload', AUTH)).json()).doorFlags;
  const fromEndpoint = await (await get('/api/door-flags')).json();
  assert.deepEqual(fromPayload, fromEndpoint,
    'one product decision — the two surfaces must never disagree within a process');
});
