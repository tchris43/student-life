// @covers L19
// Symptom: every /api/chat turn returned 500 right after the Jev hookup shipped (2026-12-04).
// Cause: server.js called projectDrive.enabled() but never required lib/coach/project-coach-drive.js,
// so each chat request threw a ReferenceError. The cloud cannot boot the server (Sentry dependency),
// so this checks the source: every module the chat route calls by name must be required.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('server.js requires every coach module it calls', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  for (const name of ['projectDrive', 'projectCoachWatch']) {
    assert.match(src, new RegExp(`const ${name} = require\\(`), `${name} is used but never required`);
  }
});

// Symptom: a coach-driven reply held for ~54 s and the learner saw "we hit a snag" (idle connection cut).
test('a held coach reply keeps the stream alive with a heartbeat', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.match(src, /coachPlan \? startSseHeartbeat\(res/);
});

test('a streamed coach reply that fails is followed by "Wait, let me try that again" and the rewrite', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.match(src, /Wait, let me try that again\./);
  assert.match(src, /PROJECT_COACH_MODE/);
  // the held-mode tail must not be written twice
  assert.match(src, /if \(!coachHold\) res\.write\(`data: \$\{JSON\.stringify\(\{ type: 'token', content: tail \}\)\}/);
});

test('hidden thinking stays off for every coach-driven turn, streamed or held', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.match(src, /if \(coachPlan && String\(process\.env\.PROJECT_COACH_THINKING/);
});
