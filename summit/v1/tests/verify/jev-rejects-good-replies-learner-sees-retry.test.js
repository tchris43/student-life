// @covers L10
// Symptom: learners saw the tutor's rejected draft, then "Wait, let me try that again.", then a template, all in
// one message (Scott #401, live session 2026-12-07). The Jev check rejected most drafts. Taylor ruled 2026-12-08:
// switch the check off on prod. PROJECT_COACH_GATE=0 must make the tutor's reply go out as written.
// HONEST LIMIT: server.js cannot be required here, so the second test checks the wiring in the source text;
// it proves the guard exists, not that a live turn passes. That needs the staging smoke.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const drive = require('../../lib/coach/project-coach-drive.js');

test('gateEnabled: on by default, off for 0/false/off', () => {
  assert.strictEqual(typeof drive.gateEnabled, 'function', 'gateEnabled is not exported');
  assert.strictEqual(drive.gateEnabled({}), true);
  assert.strictEqual(drive.gateEnabled({ PROJECT_COACH_GATE: '1' }), true);
  for (const v of ['0', 'false', 'no', 'off', ' OFF ']) assert.strictEqual(drive.gateEnabled({ PROJECT_COACH_GATE: v }), false, v);
});

test('server.js only runs settleReply when the gate is enabled', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const i = src.indexOf('projectCoachWatch.settleReply(');
  assert.ok(i > 0, 'settleReply call not found');
  const before = src.slice(Math.max(0, i - 400), i);
  assert.match(before, /projectDrive\.gateEnabled\(\)/, 'settleReply is not guarded by gateEnabled');
});
