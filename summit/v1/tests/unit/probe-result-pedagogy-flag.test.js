// @covers L50
// The probe page needs to know a session is a coding review (one scrollable chat, and a
// link to the upload page when the talk ends). The result read says so ONLY for a coding
// review: a Gap-Finder payload must stay exactly as it was.
// Run: node --test tests/unit/probe-result-pedagogy-flag.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { handleProbeV2Result } = require('../../lib/probe-v2.js');

const req = { user_id: 'u1', params: { sessionId: 's1' } };
function res() {
  const r = { _s: null, _j: null, status(c) { r._s = c; return r; }, json(b) { r._j = b; return r; } };
  return r;
}
const deps = (row) => ({ isValidSessionId: () => true, getProbeResult: async () => ({ userId: 'u1', ...row }) });

test('given a coding-review session mid-talk, when the page reads the result, then it says pedagogy codereview', async () => {
  const r = res();
  await handleProbeV2Result(req, r, deps({ phase: 'probe_v2_active', pedagogy: 'codereview' }));
  assert.equal(r._j.status, 'in_progress');
  assert.equal(r._j.pedagogy, 'codereview');
});

test('given a coding-review session whose report is ready, when the page reads the result, then it says pedagogy codereview', async () => {
  const r = res();
  await handleProbeV2Result(req, r, deps({ phase: 'probe_v2_report', pedagogy: 'codereview', studentReport: { s: 1 } }));
  assert.equal(r._j.status, 'ready');
  assert.equal(r._j.pedagogy, 'codereview');
});

test('given a Gap-Finder session, when the page reads the result, then the payload has no pedagogy key at all', async () => {
  for (const phase of ['probe_v2_active', 'probe_v2_report']) {
    const r = res();
    await handleProbeV2Result(req, r, deps({ phase, pedagogy: 'gapfinder', studentReport: { s: 1 } }));
    assert.ok(!('pedagogy' in r._j), phase);
  }
});
