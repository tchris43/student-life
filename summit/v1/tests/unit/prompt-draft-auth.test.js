// @covers A3 (seeded from risk_register.md — claim not yet confirmed by a human)
// Regression tests for the scoped DRAFT_PASSWORD credential (checkPromptAccess).
//
// Security boundary: a draft-only credential (DRAFT_PASSWORD) may author/read/test
// dev drafts but must NEVER be able to publish-to-live or delete drafts. Those two
// endpoints stay on checkAdminPassword. This pins that wall.
//
// Strategy (mirrors paywall-gate.test.js):
//  - Spawn the real Express app in-process via app.listen(0)
//  - Set ADMIN_PASSWORD + a DISTINCT DRAFT_PASSWORD in env (read at request time)
//  - Mock db so POST /api/prompt has no external side effect
//  - Hit the endpoints with each credential, assert status
//
// Origin: Taylor 2026-07-06 — scoped draft credential so Scott can test prompts
// on his own browser without the admin password (can't publish, by construction).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const ADMIN_PW = 'admin-secret-xyz';
const DRAFT_PW = 'draft-only-abc'; // MUST differ from ADMIN_PW or the scoping is moot
process.env.ADMIN_PASSWORD = ADMIN_PW;
process.env.DRAFT_PASSWORD = DRAFT_PW;
delete process.env.GITHUB_TOKEN; // so an ADMIN publish deterministically 503s (config), not 401 (auth)

const db = require('../../db.js');
const { app } = require('../../server.js');

const ORIGINAL = { isEnabled: db.isEnabled, upsertDraft: db.upsertDraft };
function restoreDb() { Object.assign(db, ORIGINAL); }

let server;
let baseUrl;

test.before(async () => {
  // DB "enabled" but upsert is a no-op → POST /api/prompt only touches the
  // in-memory _draftCache, no real DB write.
  db.isEnabled = () => true;
  db.upsertDraft = async () => {};
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

test.after(() => {
  restoreDb();
  return new Promise((resolve) => server.close(resolve));
});

function req(method, path, pw, body) {
  const headers = {};
  if (pw !== undefined) headers['x-admin-password'] = pw;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

// --- The load-bearing assertions --------------------------------------------

// Counter-example: swap POST /api/prompt to checkAdminPassword → draft pw 401s → red.
test('DRAFT_PASSWORD CAN save a dev draft (POST /api/prompt) → 200', async () => {
  const res = await req('POST', '/api/prompt', DRAFT_PW, { agent: 'agent1', prompt: 'hello draft' });
  assert.equal(res.status, 200);
});

// Counter-example: widen publish to checkPromptAccess → draft pw passes auth →
// no longer 401 → red. THIS is the "Scott can't go live" wall.
test('DRAFT_PASSWORD CANNOT publish (POST /api/prompt/publish) → 401', async () => {
  const res = await req('POST', '/api/prompt/publish', DRAFT_PW, { agent: 'agent1', prompt: 'x' });
  assert.equal(res.status, 401);
});

// Counter-example: widen delete to checkPromptAccess → draft pw passes → red.
test('DRAFT_PASSWORD CANNOT delete a draft (DELETE /api/prompt/draft) → 401', async () => {
  const res = await req('DELETE', '/api/prompt/draft?agent=agent1', DRAFT_PW);
  assert.equal(res.status, 401);
});

// --- Guardrails around the boundary -----------------------------------------

// Admin still passes the AUTH on publish (blocked only on missing GITHUB_TOKEN),
// proving publish's 401 above is auth-based, not incidental.
test('ADMIN_PASSWORD passes publish auth (→ 503 on missing GITHUB_TOKEN, not 401)', async () => {
  const res = await req('POST', '/api/prompt/publish', ADMIN_PW, { agent: 'agent1', prompt: 'x' });
  assert.equal(res.status, 503);
});

// Admin still works on the draft-scoped endpoints (widening didn't lock admin out).
test('ADMIN_PASSWORD still CAN save a dev draft (POST /api/prompt) → 200', async () => {
  const res = await req('POST', '/api/prompt', ADMIN_PW, { agent: 'agent1', prompt: 'admin draft' });
  assert.equal(res.status, 200);
});

// Negative: a wrong password is rejected on the draft endpoint.
test('wrong password is rejected on POST /api/prompt → 401', async () => {
  const res = await req('POST', '/api/prompt', 'nope-wrong', { agent: 'agent1', prompt: 'x' });
  assert.equal(res.status, 401);
});
