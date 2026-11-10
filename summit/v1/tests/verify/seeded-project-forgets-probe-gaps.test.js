// @covers L24
//
// BUG (Taylor, 2026-09-30, a real BYU professor's account): "create a project from
// these gaps" made a project that knows nothing about the gaps. Michael's probe
// mapped six areas and flagged four; the project it seeded opened with "I don't
// have a source or topic loaded for this session yet. What are you here to learn?"
//
// CAUSE: POST /api/projects/seed-from-probe creates the project and records WHICH
// probe it came from (projects.seeded_from_probe_session_id), and nothing ever reads
// that column again. The design path for a project reads a probe's findings from a
// project-scoped learner memory ("Probe diagnostic findings: ..."), which the
// course-probe path writes at scoring time (server.js onScored). The seed path never
// wrote one, so the Architect designs blind and the Intake has no topic.
//
// THE CONTRACT:
//   C1  seeding writes the probe's findings memory onto the NEW project, in the exact
//       shape the design path reads (buildProbeMemoryText → extractProbeFindings)
//   C2  seeding twice (success.html reload, double click) writes it ONCE
//   C3  a placeholder-named project takes the probe material's TITLE as its name and
//       scope — and the material's TEXT is never copied in. The material is usually a
//       professor's exam; its text in a learner project hands the tutor the questions.
//   C4  a carry failure never fails the seed: the learner still gets their project
//   C5  a probe the caller does not own carries nothing (defense in depth — the
//       handler already ownership-checks before the RPC)
//
// RED BEFORE GREEN: today the handler calls the RPC and returns, so C1 sees no
// memory written and C3 sees no rename. C2/C4/C5 pass vacuously today and exist to
// stop the fix from duplicating memories, failing seeds, or crossing users.
//
// NOT COVERED: whether the Intake then SAYS anything about the gaps. It receives only
// `diagnostic_present` (Taylor's 2026-07-29 presence-only ruling) and Scott's intake
// prompt does not read that field yet — a prompt decision, routed separately.

'use strict';

// Projects are locked by default (PROJECTS_ENABLED, 2026-11-09); this file tests the
// routes as they behave once switched on. The lock itself: tests/trusted/project-creation-locked.test.js.
process.env.PROJECTS_ENABLED = '1';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');
const firstSessionProbe = require('../../lib/first-session-probe.js');

const ORIGINAL = { ...db };
function restoreDb() {
  for (const k of Object.keys(db)) if (!(k in ORIGINAL)) delete db[k];
  Object.assign(db, ORIGINAL);
}

let server;
let baseUrl;

test.before(async () => {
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

const USER = 'learner-1';
const STUDENT_REPORT = 'You can trace most of these programs correctly. Missed TypeError.';

function seedReq() {
  return fetch(`${baseUrl}/api/projects/seed-from-probe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': USER },
    body: JSON.stringify({ sessionId: 'probe-1' }),
  });
}

// One learner, one scored probe, one freshly seeded project with the RPC's
// placeholder name. Returns the write log so each test can assert on it.
function mockWorld({
  probeOwner = USER,
  existingMemories = [],
  carryThrows = false,
  topic = 'Your Summit project',
} = {}) {
  const log = { memories: [], updates: [], sourceFiles: [], sourceTextReads: 0 };
  db.isEnabled = () => true;
  db.getProfile = async () => ({ userId: USER, creditBalance: 0, isBypass: false, consentResearch: true });
  db.getSubscription = async () => ({
    isActive: true, inGracePeriod: false, status: 'active',
    currentPeriodStart: '2026-09-01T00:00:00Z',
    currentPeriodEnd: '2026-10-01T00:00:00Z',
  });
  db.getPeriodSpendUsd = async () => 0;
  db.getOwnedProbeWithGaps = async (userId, sessionId) => (
    userId === USER && sessionId === 'probe-1' ? { session_id: 'probe-1' } : null
  );
  db.seedProjectFromProbe = async () => ({ projectId: 'proj-1', sessionId: 'stub-1', topic });
  db.getProbeCarryForSeed = async (sessionId) => {
    if (carryThrows) throw new Error('db down');
    if (sessionId !== 'probe-1') return null;
    return {
      userId: probeOwner,
      studentReport: STUDENT_REPORT,
      gapClasses: [{ principle_id: 'p4_imports_defs_calls', class: 'term' }],
      materialTitle: 'CS 111 - Exam 1 V3',
    };
  };
  db.listProjectMemories = async () => existingMemories;
  db.recordMemory = async (row) => { log.memories.push(row); return { memoryId: 'm1' }; };
  db.updateProject = async (row) => { log.updates.push(row); return { updated: true }; };
  db.createProjectSourceFile = async (row) => { log.sourceFiles.push(row); return {}; };
  db.getProbeMaterialSourceText = async () => { log.sourceTextReads += 1; return 'EXAM TEXT'; };
  return log;
}

// C1 — the load-bearing one. CE: drop the carry call from the handler → no memory.
test('C1: seeding writes the probe findings memory onto the new project', async (t) => {
  t.after(restoreDb);
  const log = mockWorld();
  const res = await seedReq();
  assert.equal(res.status, 200);
  assert.equal(log.memories.length, 1, 'exactly one findings memory written');
  const m = log.memories[0];
  assert.equal(m.projectId, 'proj-1');
  assert.equal(m.userId, USER);
  // The design path must be able to read it back as findings.
  const findings = firstSessionProbe.extractProbeFindings([{ memoryText: m.memoryText }]);
  assert.ok(findings && findings.includes(STUDENT_REPORT), 'reads back as probe findings');
  assert.equal(m.consent, true, 'tagged with the learner research consent');
});

// C2 — CE: skip the already-present check → a reload writes a second copy.
test('C2: seeding again does not write a second findings memory', async (t) => {
  t.after(restoreDb);
  const already = firstSessionProbe.buildProbeMemoryText(STUDENT_REPORT, null);
  const log = mockWorld({ existingMemories: [{ memoryText: already }] });
  const res = await seedReq();
  assert.equal(res.status, 200);
  assert.equal(log.memories.length, 0);
});

// C3 — CE: copy the material text in as a source file, or skip the rename.
test('C3: placeholder project takes the material title, never its text', async (t) => {
  t.after(restoreDb);
  const log = mockWorld();
  const res = await seedReq();
  const body = await res.json();
  assert.equal(log.updates.length, 1, 'project renamed once');
  assert.equal(log.updates[0].fields.name, 'CS 111 - Exam 1 V3');
  assert.equal(log.updates[0].fields.scopeDescription, 'CS 111 - Exam 1 V3');
  assert.equal(body.topic, 'CS 111 - Exam 1 V3', 'response carries the real name');
  assert.equal(log.sourceFiles.length, 0, 'no source file created');
  assert.equal(log.sourceTextReads, 0, 'material text never read');
});

// C3b — a project the RPC already named from a real topic keeps its name.
test('C3b: a project with a real topic is not renamed', async (t) => {
  t.after(restoreDb);
  const log = mockWorld({ topic: 'Recursion' });
  await seedReq();
  assert.equal(log.updates.length, 0);
});

// C4 — CE: let the carry error propagate → 500 seed_failed.
test('C4: a carry failure still returns the project', async (t) => {
  t.after(restoreDb);
  mockWorld({ carryThrows: true });
  const res = await seedReq();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.projectId, 'proj-1');
});

// C5 — CE: drop the owner check inside the carry → another user's report lands here.
test('C5: a probe owned by someone else carries nothing', async (t) => {
  t.after(restoreDb);
  const log = mockWorld({ probeOwner: 'someone-else' });
  await seedReq();
  assert.equal(log.memories.length, 0);
  assert.equal(log.updates.length, 0);
});

// C6 — the firewall lives in getProbeCarryForSeed's COLUMN LIST, which every test
// above mocks out. Pin it at the db layer with a fake client.
// CE: select('*'), or adding probe_prof_report / probe_payload / source_text.
test('C6: the carry read never selects the prof report, payload, or source text', async (t) => {
  restoreDb();
  const selects = [];
  const rows = {
    sessions: {
      user_id: USER,
      probe_student_report: STUDENT_REPORT,
      probe_gap_classes: [{ principle_id: 'p4', class: 'term' }],
      probe_principle_gaps: [{ principle_id: 'p4', name: 'Imports, defs and calls', score: 55 }],
      material_id: 'mat-1',
    },
    probe_materials: { title: 'CS 111 - Exam 1 V3' },
  };
  db.__setMockClient({
    from(table) {
      const ctx = { table, fields: null };
      const b = {
        select(f) { ctx.fields = f; return b; },
        eq() { return b; },
        async maybeSingle() { selects.push(ctx); return { data: rows[table], error: null }; },
      };
      return b;
    },
  });
  t.after(() => db.__setMockClient(null));
  const carry = await db.getProbeCarryForSeed('probe-1');
  for (const s of selects) {
    assert.ok(s.fields && !s.fields.includes('*'), `${s.table}: no wildcard select`);
    for (const banned of ['probe_prof_report', 'probe_payload', 'source_text']) {
      assert.ok(!s.fields.includes(banned), `${s.table}: FIREWALL — must not select ${banned}`);
    }
  }
  assert.equal(carry.materialTitle, 'CS 111 - Exam 1 V3');
  // Labels come from the learner-facing gap names, so the memory line is not a bare id.
  assert.equal(carry.gapClasses[0].label, 'Imports, defs and calls');
  const text = firstSessionProbe.buildProbeMemoryText(carry.studentReport, carry.gapClasses);
  assert.ok(text.includes('- Imports, defs and calls (term) [p4]'));
});
