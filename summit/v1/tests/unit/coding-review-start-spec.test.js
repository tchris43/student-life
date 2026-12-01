// @covers L52
// The start answer carries the problem text for a coding review only (Taylor 2026-12-01).
'use strict';
process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');
const { app } = require('../../server.js');
const REAL = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_KEY };
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
const KEYS = ['isEnabled', 'getProbeStartAgreements', 'getProbePayload', 'mintProbeV2Session', 'getOwnProbeSessionForMaterial'];
const ORIG = Object.fromEntries(KEYS.map((k) => [k, db[k]]));
let server; let base;
test.before(async () => { await new Promise((r) => { server = app.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); }); }); });
test.after(() => { Object.assign(db, ORIG); if (REAL.url) process.env.SUPABASE_URL = REAL.url; if (REAL.key) process.env.SUPABASE_SERVICE_KEY = REAL.key; return new Promise((r) => server.close(r)); });
function install(config) {
  db.isEnabled = () => true;
  db.getProbePayload = async () => ({ payload: { seeds: [] }, status: 'published', reportMode: 'none', config });
  db.getProbeStartAgreements = async () => ({ terms: true, consent: true });
  db.mintProbeV2Session = async () => {};
  db.getOwnProbeSessionForMaterial = async () => null;
}
const start = () => fetch(`${base}/api/probe/v2/start`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'u1' }, body: JSON.stringify({ materialId: 'm1' }) }).then((r) => r.json());

test('given a coding-review material with a spec, when a student starts, then the answer carries the spec', async () => {
  install({ pedagogy: 'codereview', spec: 'Write a roster app.' });
  assert.equal((await start()).spec, 'Write a roster app.');
});
test('given a Gap-Finder material, when a student starts, then the answer has no spec key', async () => {
  install({ spec: 'should never show' });
  assert.ok(!('spec' in await start()));
});
