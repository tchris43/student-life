// Tests for returning-session intake routing (bug fix 2026-05-28).
//
// Bug: /api/chat's first turn left existingSessionMeta=null (session not yet
// in the DB), so selectAgent1Prompt() never saw the session's projectId and
// always loaded agent1.md (full intake -> Priming) -- even for a returning
// project session that should open with agent1_returning (WelcomeBack). The
// fix re-reads the session meta after the first-turn stub insert.
//
// Strategy mirrors paywall-gate.test.js: spawn the real Express app in-process
// on a random port, mock db.* (mutable CommonJS exports), drive /api/chat with
// fetch, and assert on which db methods got called -- those calls reveal which
// A1 prompt path the server took:
//   - selectAgent1Prompt() calls db.getProjectMasterGameplan() ONLY once it
//     sees a non-null projectId (so it's the "did turn 1 see the project?"
//     signal -- this is the exact regression).
//   - buildA1ProjectContextBlock() calls db.getMostRecentScoreGaps() ONLY for
//     the agent1_returning path (so it's the "returning specifically chosen"
//     signal -- distinguishes returning from project-session-1).
//
// Origin: Taylor 2026-05-28.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';
// Pin the Curriculum Designer OFF for this suite. It is LIVE-ON in prod
// (CURRICULUM_DESIGNER_ENABLED=1 since 2026-07-14), and with it on a first turn
// on a null-master project routes to the DESIGN session, not the A1 intake these
// tests assert. The gate is read at server.js module-load, so this must be set
// before require() (dotenv does not override an already-set var). These tests
// isolate A1 intake/returning routing; the designer has its own coverage.
process.env.CURRICULUM_DESIGNER_ENABLED = '0';

const db = require('../../db.js');
const { app, selectAgent1Prompt, __setProjectA3Prompt } = require('../../server.js');

const ORIGINAL = {
  isEnabled: db.isEnabled,
  getSessionMeta: db.getSessionMeta,
  getProfile: db.getProfile,
  getProject: db.getProject,
  insertSessionStub: db.insertSessionStub,
  getProjectMasterGameplan: db.getProjectMasterGameplan,
  listProjectMemories: db.listProjectMemories,
  getMostRecentScoreGaps: db.getMostRecentScoreGaps,
  countClosedSessions: db.countClosedSessions,
  getProjectSourceText: db.getProjectSourceText,
  recordChatExchange: db.recordChatExchange,
  updateSessionPhase: db.updateSessionPhase,
  getProjectNextEpisode: db.getProjectNextEpisode,
  listActiveStyleNodes: db.listActiveStyleNodes,
  atomicDecrementCredit: db.atomicDecrementCredit,
  refundCreditAndLog: db.refundCreditAndLog,
};

function restoreDb() {
  Object.assign(db, ORIGINAL);
  __setProjectA3Prompt(null);
}

// Mocks for the first-turn /api/chat path. getSessionMeta is STATEFUL: it
// returns null until insertSessionStub runs (so isFirstTurn=true), then returns
// the freshly-inserted stub (what the fix's re-read picks up). This mirrors the
// real DB: the session row doesn't exist on the isFirstTurn check, but does on
// the post-insert re-read.
function installProjectMocks(record, { hasMaster, isBypass = true, phaseFlipFails = false, projectPrompt = true }) {
  db.isEnabled = () => true;
  // #305: the project track refuses to run without Scott's project-mode prompt.
  // Most tests here model it as published; the refusal has its own test below.
  __setProjectA3Prompt(() => (projectPrompt ? '# PROJECT MODE AGENT 3 (test stub)' : null));

  let insertedMeta = null;
  db.getSessionMeta = async () => insertedMeta;

  // Bypass user so the gate passes without credit math (decrement only fires
  // at end_intake, which a plain intake turn never reaches).
  db.getProfile = async (userId) => ({
    userId, creditBalance: 5, totalPaidSessions: 0, isBypass,
  });
  db.insertSessionStub = async (args) => {
    record.insertCalls.push(args);
    insertedMeta = {
      sessionId: args.sessionId,
      userId: args.userId,
      isBypassSession: args.isBypassSession,
      projectId: args.projectId ?? null,
      bypassProjectCurriculum: args.bypassProjectCurriculum ?? false,
      phase: 'intake',
      gameplan: null,
      consent: false,
    };
  };

  // Session-start gate now owner-checks a body projectId via getProject (404 if
  // null). These tests model the OWNER starting their own project session, so
  // return an owned project. (Added 2026-06-15 with the node-2 ownership fix.)
  db.getProject = async (userId, pid) => ({
    id: pid, name: 'P', scopeDescription: 's', masterGameplan: null,
  });

  // selectAgent1Prompt() reads this; only reachable with a non-null projectId.
  db.getProjectMasterGameplan = async (pid) => {
    record.masterCalls.push(pid);
    return hasMaster ? { curriculum: [], principle_hierarchy: [] } : null;
  };
  // buildA1ProjectContextBlock() reads these; only reached for agent1_returning.
  db.getMostRecentScoreGaps = async (pid) => { record.gapsCalls.push(pid); return []; };
  // Record args so tests can tell the standalone-in-project A1 block (scope
  // 'project') apart from the global-context block (scope 'global').
  db.listProjectMemories = async (args) => {
    record.memoryCalls = record.memoryCalls || [];
    record.memoryCalls.push(args);
    return [];
  };
  db.countClosedSessions = async () => 1;
  db.getProjectSourceText = async () => '';
  db.recordChatExchange = () => true;
  // #305 project track: a project WITH a master now skips intake and opens at
  // Agent 3, which flips the phase and assembles the gameplan as context.
  db.updateSessionPhase = async ({ phase }) => {
    record.phaseWrites = record.phaseWrites || [];
    record.phaseWrites.push(phase);
    if (phaseFlipFails) throw new Error('simulated phase write failure');
    if (insertedMeta) insertedMeta.phase = phase;
  };
  db.atomicDecrementCredit = async (userId) => {
    record.decrements = record.decrements || [];
    record.decrements.push(userId);
    return { success: true };
  };
  db.refundCreditAndLog = async (userId, sessionId, reason) => {
    record.refunds = record.refunds || [];
    record.refunds.push({ userId, reason });
    return { success: true };
  };
  db.getProjectNextEpisode = async (pid) => {
    record.episodeCalls = record.episodeCalls || [];
    record.episodeCalls.push(pid);
    // This session's world script is stored (closed sessions 1 -> session 2). Without
    // it the opening turn now waits on lib/episode-gate.js (Scott #308 q1, 2026-12-04);
    // that gate has its own test in tests/verify/session-opens-without-world-script.test.js.
    return { session_index: 2, world_episode: 'stub' };
  };
  db.listActiveStyleNodes = async () => [];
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

// POST a first-turn /api/chat. We assert on status + recorded db calls only;
// the db calls that reveal the prompt path all run BEFORE the SSE headers are
// sent, so they're populated by the time fetch() resolves on headers. (Matches
// paywall-gate.test.js, which also doesn't consume the SSE body.)
async function postFirstTurn({ headers = {}, body = {} } = {}) {
  const defaultBody = {
    sessionId: 'rs-' + Math.random().toString(36).slice(2, 10),
    testerName: 'test',
    consent: false,
    messages: [{ role: 'user', content: 'hi' }],
  };
  return fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ ...defaultBody, ...body }),
  });
}

// ---------------------------------------------------------------
// A1: first turn of a project WITH a master gameplan.
//
// REWRITTEN 2026-08-20 (#305). This used to assert the agent1_returning path.
// Scott's project-mode cut removes runtime Agent 1 and Agent 2 from exactly this
// case: a project with a committed master now opens at Agent 3, reading the
// gameplan directly. So the OLD assertion pinned behavior the cutover deletes.
//
// The bug it was originally guarding is still guarded, and that is the point of
// rewriting rather than deleting. The original counter-example: delete the
// `existingSessionMeta = await db.getSessionMeta()` re-read in /api/chat's
// first-turn gate -> meta stays null on turn 1 -> the project is never seen. That
// still fails this test, because seeing the projectId is what routes to the
// project track at all. Only the OBSERVABLE changed: 'took the returning intake'
// became 'took the project track'.
// ---------------------------------------------------------------
test('A1: first turn of project WITH master -> the PROJECT TRACK, not intake', async (t) => {
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-returning' },
    body: { projectId: 'p1' },
  });

  assert.equal(res.status, 200);
  assert.ok(record.masterCalls.includes('p1'),
    'the master gameplan must be read on turn 1 (proves the re-read saw the projectId)');
  assert.deepEqual(record.phaseWrites, ['loop'],
    'the project track flips straight to loop — no intake phase, exactly once');
  assert.ok((record.episodeCalls || []).includes('p1'),
    'the authored episode must be loaded (proves the project A3 context was assembled, not an A1 intake)');
});

// ---------------------------------------------------------------
// ---------------------------------------------------------------
// A2 (DON'T-BREAK-STANDALONE): first turn with NO projectId stays on agent1.
// Counter-example: if the re-read invented a projectId, standalone sessions
// would flip into returning-mode -> getProjectMasterGameplan would be called.
// ---------------------------------------------------------------
test('A2 standalone: first turn with no projectId -> agent1 (no project reads)', async (t) => {
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-standalone' },
    body: {}, // no projectId
  });

  assert.equal(res.status, 200);
  assert.equal(record.masterCalls.length, 0,
    'no projectId -> selectAgent1Prompt short-circuits to agent1, never reads the master gameplan');
});

// ---------------------------------------------------------------
// A3 (SESSION 1 BOUNDARY): first turn of a project that has NO master yet
// (session 1) must run full intake (agent1), NOT returning. selectAgent1Prompt
// still reads the master (gets null), but the returning context block must NOT
// be built.
// Counter-example: if session 1 were misrouted to agent1_returning,
// getMostRecentScoreGaps would fire.
// ---------------------------------------------------------------
test('A3 session-1 boundary: project WITHOUT master -> agent1, not returning', async (t) => {
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: false });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-session1' },
    body: { projectId: 'p1' },
  });

  assert.equal(res.status, 200);
  assert.ok(record.masterCalls.includes('p1'),
    'selectAgent1Prompt still reads the master to decide (gets null)');
  assert.equal(record.gapsCalls.length, 0,
    'no master -> agent1 (full intake), so the returning context block is NOT built');
});

// ---------------------------------------------------------------
// A4 (STANDALONE-IN-PROJECT MEMORY): first turn of a standalone-in-project
// session (projectId + bypassCurriculum) must inject the trimmed STANDALONE
// project block into A1 so prior project memory reaches the fresh intake --
// WITHOUT reading the curriculum/master. Signals:
//   - listProjectMemories called with scope:'project' + the session projectId
//     (proves buildA1ProjectContextBlock's bypass branch ran -- global context
//     uses scope:'global', so this is unique to the standalone block).
//   - getMostRecentScoreGaps NOT called (the FULL returning block was not built).
//   - getProjectMasterGameplan NOT called at all (bypass short-circuits both the
//     session-start gate's master read and selectAgent1Prompt).
// Counter-example: revert the call-site gate to `turnAgent === 'agent1_returning'`
// only -> buildA1ProjectContextBlock never runs for bypass -> no scope:'project'
// memory read -> this test fails (the original amnesia bug).
// ---------------------------------------------------------------
test('A4 standalone-in-project: bypass first turn -> A1 gets the STANDALONE memory block', async (t) => {
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [], memoryCalls: [] };
  installProjectMocks(record, { hasMaster: true });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-standalone-mem' },
    body: { projectId: 'p1', bypassCurriculum: true },
  });

  assert.equal(res.status, 200);
  const projectScopedMemoryRead = record.memoryCalls.some(
    (c) => c && c.scope === 'project' && c.projectId === 'p1',
  );
  assert.ok(projectScopedMemoryRead,
    'buildA1ProjectContextBlock bypass branch must read project-scoped memories (STANDALONE block built)');
  assert.equal(record.gapsCalls.length, 0,
    'standalone block must NOT build the full returning block (no score-gaps read)');
  assert.equal(record.masterCalls.length, 0,
    'bypass must not read the master gameplan (curriculum stays bypassed)');
});

// ---------------------------------------------------------------
// UNIT TABLE: selectAgent1Prompt() in isolation. Pins the selection logic.
// (Note: these would NOT have caught the original bug -- that was passing null
// INTO a correct function -- so they're documentation of intent, complementing
// the A1 integration regression above.)
// ---------------------------------------------------------------
test('selectAgent1Prompt: null meta -> agent1', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  assert.equal(await selectAgent1Prompt(null), 'agent1');
});

test('selectAgent1Prompt: meta with no projectId -> agent1', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  assert.equal(await selectAgent1Prompt({ userId: 'u1', projectId: null }), 'agent1');
});

test('selectAgent1Prompt: db disabled -> agent1 (even with projectId)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => false;
  assert.equal(await selectAgent1Prompt({ userId: 'u1', projectId: 'p1' }), 'agent1');
});

test('selectAgent1Prompt: standalone-in-project (bypassProjectCurriculum) -> agent1, no master read', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  let masterRead = 0;
  db.getProjectMasterGameplan = async () => { masterRead += 1; return { curriculum: [] }; };
  const result = await selectAgent1Prompt({ userId: 'u1', projectId: 'p1', bypassProjectCurriculum: true });
  assert.equal(result, 'agent1');
  assert.equal(masterRead, 0, 'bypass short-circuits before reading the master');
});

test('selectAgent1Prompt: projectId + master exists -> agent1_returning', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProjectMasterGameplan = async () => ({ curriculum: [], principle_hierarchy: [] });
  assert.equal(await selectAgent1Prompt({ userId: 'u1', projectId: 'p1' }), 'agent1_returning');
});

test('selectAgent1Prompt: projectId + no master -> agent1', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProjectMasterGameplan = async () => null;
  assert.equal(await selectAgent1Prompt({ userId: 'u1', projectId: 'p1' }), 'agent1');
});

test('selectAgent1Prompt: getProjectMasterGameplan throws -> agent1 (safe fallback)', async (t) => {
  t.after(restoreDb);
  db.isEnabled = () => true;
  db.getProjectMasterGameplan = async () => { throw new Error('db down'); };
  assert.equal(await selectAgent1Prompt({ userId: 'u1', projectId: 'p1' }), 'agent1');
});

// =====================================================================
// WHERE THE PROJECT TRACK CHARGES ITS CREDIT (#305)
// =====================================================================
// A standalone session commits its credit at end_intake. The project track has
// no intake, so that line is never reached — every project session would have
// run FREE, silently, with no error anywhere. Taylor ruled the charge moves to
// the phase flip, which is this track's equivalent commitment point.
//
// This is a financial boundary, so it is pinned rather than trusted.

test('CREDIT: a paying learner is charged exactly once on the project track', async (t) => {
  // Counter-example: leaving the charge at end_intake (i.e. not adding it here).
  // Every project session after the first would be free and nothing would fail.
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true, isBypass: false });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-paying' },
    body: { projectId: 'p1' },
  });

  assert.equal(res.status, 200);
  assert.deepEqual(record.decrements, ['u-paying'], 'charged exactly once');
  assert.equal((record.refunds || []).length, 0, 'no refund on the happy path');
});

test('CREDIT: a bypass session is NOT charged', async (t) => {
  // Same exemption end_intake already honors. Counter-example: charging
  // unconditionally at the flip — every bypass-granted user would start paying.
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true, isBypass: true });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-bypass' },
    body: { projectId: 'p1' },
  });

  assert.equal(res.status, 200);
  assert.equal((record.decrements || []).length, 0);
});

test('CREDIT: a failed phase flip refunds and refuses the turn', async (t) => {
  // THE assertion protecting against a DOUBLE charge. The flip is what makes the
  // charge once-per-session: it is guarded on phase === 'intake', which stops
  // being true only once the write lands. Counter-example: charging and letting a
  // failed write through — the next turn re-enters the branch and bills the
  // learner a second time for the same session, with nothing to detect it.
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true, isBypass: false, phaseFlipFails: true });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-paying' },
    body: { projectId: 'p1' },
  });

  assert.equal(res.status, 503, 'the turn is refused rather than run half-started');
  assert.deepEqual(record.decrements, ['u-paying']);
  assert.equal(record.refunds.length, 1, 'the charge is given back');
  assert.equal(record.refunds[0].reason, 'project_track_phase_flip_failed');
});

test('CREDIT: a standalone session is untouched by any of this', async (t) => {
  // The project track must not change what standalone sessions do. Counter-example:
  // hoisting the charge out of the projectTrack branch — every standalone intake
  // would be billed at turn 1 instead of at end_intake, i.e. before the learner
  // has committed to anything.
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true, isBypass: false });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-standalone' },
    body: {},                       // no projectId -> standalone
  });

  assert.equal(res.status, 200);
  assert.equal((record.decrements || []).length, 0, 'standalone still charges at end_intake');
  assert.equal((record.phaseWrites || []).length, 0, 'and never flips the phase early');
});

test("PRECONDITION: without Scott's project prompt the session is REFUSED, not charged", async (t) => {
  // Taylor ruled B (refuse) over A (fall back to the standalone prompt). The
  // fallback would have produced a fluent, confident, WRONG session — the
  // standalone Agent 3 expects an Agent-2 brief it can never receive, and nothing
  // about that failure looks like a failure.
  //
  // Counter-example for the ORDER: checking the precondition after the credit
  // block. The learner would be billed for a session that is then refused.
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true, isBypass: false, projectPrompt: false });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-paying' },
    body: { projectId: 'p1' },
  });

  assert.equal(res.status, 503);
  assert.equal((record.decrements || []).length, 0, 'refused BEFORE any charge');
  assert.equal((record.phaseWrites || []).length, 0, 'and before any state change');
});

test('PRECONDITION: a standalone session runs fine without the project prompt', async (t) => {
  // The gate must be scoped to the project track. Counter-example: checking the
  // precondition before the projectTrack branch — every standalone session in
  // Summit would 503 until Scott published a prompt they do not use.
  const record = { insertCalls: [], masterCalls: [], gapsCalls: [] };
  installProjectMocks(record, { hasMaster: true, isBypass: false, projectPrompt: false });
  t.after(restoreDb);

  const res = await postFirstTurn({
    headers: { 'X-Test-User-Id': 'u-standalone' },
    body: {},
  });

  assert.equal(res.status, 200);
});
