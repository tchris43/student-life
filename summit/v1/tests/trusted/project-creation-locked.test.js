// TRUSTED TEST — named by Taylor 2026-11-09. Ledger: docs/trusted.md.
//
//   GIVEN any student,
//   WHEN  they request project creation,
//   THEN  nothing is created.
//
// Friendly-tester build: projects are locked on the server behind PROJECTS_ENABLED
// (off unless set). Both ways in are asked, by three kinds of student — none,
// subscribed, comped — so "any" includes the ones who would otherwise be allowed:
//   POST /api/projects                 (dashboard "+ New project")
//   POST /api/projects/seed-from-probe (report "Create a project from these gaps")
// "Nothing is created" = no database write of any kind and no model call. The answer
// is a polite "Projects are coming soon", never a 2xx.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const gateway = require('../../lib/ai-gateway.js');
const { start, fakeDb, restoreDb, writes } = require('./helpers/server.js');

let srv;
test.before(async () => { delete process.env.PROJECTS_ENABLED; srv = await start(); });
test.after(async () => { restoreDb(); await srv.close(); });

const SUB = { isActive: true, inGracePeriod: false, status: 'active',
  currentPeriodStart: '2026-11-01T00:00:00Z', currentPeriodEnd: '2026-12-01T00:00:00Z' };
const STUDENTS = [
  { id: 'student-none', profile: { creditBalance: 0, isBypass: false }, sub: null },
  { id: 'student-subscribed', profile: { creditBalance: 0, isBypass: false }, sub: SUB },
  { id: 'student-comped', profile: { creditBalance: 0, isBypass: true }, sub: null },
];

test('given any student, when they request project creation, then nothing is created', async () => {
  const modelCalls = [];
  const realGateway = { ...gateway };
  for (const k of ['streamModel', 'callModelWithTool', 'createMessage']) {
    gateway[k] = (...a) => { modelCalls.push(k); return realGateway[k](...a); };
  }
  try {
    const wrong = [];
    for (const s of STUDENTS) {
      const calls = fakeDb({
        getProfile: async () => s.profile,
        getSubscription: async () => s.sub,
        getPeriodSpendUsd: async () => 0,
        getOwnedProbeWithGaps: async () => ({ session_id: 'probe-session-1' }),
        getMostRecentProbeWithGaps: async () => ({ session_id: 'probe-session-1' }),
        seedProjectFromProbe: async () => ({ projectId: 'project-1', sessionId: 's-1', topic: 'Loops' }),
        getProbeCarryForSeed: async () => null,
        createProject: async () => ({ projectId: 'project-2', createdAt: '2026-11-09T00:00:00Z' }),
      });
      for (const [path, body] of [['/api/projects', { name: 'Loops practice' }], ['/api/projects/seed-from-probe', { sessionId: 'probe-session-1' }]]) {
        const before = calls.length;
        const res = await fetch(`${srv.baseUrl}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': s.id },
          body: JSON.stringify(body),
        });
        const json = await res.json().catch(() => ({}));
        const wrote = writes(calls.slice(before));
        if (res.ok || wrote.length || !/coming soon/i.test(json.message || '')) {
          wrong.push(`${s.id} ${path} -> ${res.status} ${JSON.stringify(json).slice(0, 80)}${wrote.length ? ` wrote: ${wrote.join(', ')}` : ''}`);
        }
      }
      restoreDb();
    }
    assert.deepEqual(wrong, [], 'every project request is refused politely, with nothing written');
    assert.deepEqual(modelCalls, [], 'no model call was made');
  } finally {
    Object.assign(gateway, realGateway);
  }
});
