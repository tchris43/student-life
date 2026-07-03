// Tests for the Fluency scope-ownership gate (the IDOR fix). PURE-ish (mock deps.db).
//
// Run: node --test tests/unit/fluency-scope.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { ownsScope } = require('../../lib/fluency-scope.js');

// CE: dropping the getProject null-check → a non-owner reads/writes another's scope.
test('ownsScope: project — owned only when getProject returns a row', async () => {
  const deps = { db: { getProject: async (u, p) => (u === 'u1' ? { id: p } : null) } };
  assert.equal(await ownsScope(deps, 'u1', { projectId: 'p1' }), true);
  assert.equal(await ownsScope(deps, 'intruder', { projectId: 'p1' }), false);
});

// CE: comparing to the wrong field / skipping the match → cross-user session access.
test('ownsScope: session — owned only when session.userId matches the caller', async () => {
  const deps = { db: { getSessionMeta: async () => ({ userId: 'u1' }) } };
  assert.equal(await ownsScope(deps, 'u1', { sessionId: 's1' }), true);
  assert.equal(await ownsScope(deps, 'other', { sessionId: 's1' }), false);
});

test('ownsScope: missing user / scope / empty scope → false (fail closed)', async () => {
  const deps = { db: { getProject: async () => ({ id: 'p' }), getSessionMeta: async () => ({ userId: 'u1' }) } };
  assert.equal(await ownsScope(deps, null, { projectId: 'p1' }), false);
  assert.equal(await ownsScope(deps, 'u1', null), false);
  assert.equal(await ownsScope(deps, 'u1', {}), false);
});

test('ownsScope: missing session row → false', async () => {
  const deps = { db: { getSessionMeta: async () => null } };
  assert.equal(await ownsScope(deps, 'u1', { sessionId: 's1' }), false);
});
