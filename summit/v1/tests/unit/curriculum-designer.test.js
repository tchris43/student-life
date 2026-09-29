// Tests for the Curriculum Designer (Master Builder Phase 1):
//   1. classifyDesignTurn — the pure per-turn decision (proposal_ready /
//      proposal_invalid / elicit).
//   2. POST /api/projects/:id/curriculum/approve — validate + promote (AC6/F1).
//   3. PUT  /api/projects/:id/curriculum — edit-after-start (AC11-13/F3).
//
// Run: node --test tests/unit/curriculum-designer.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const db = require('../../db.js');
const { app } = require('../../server.js');
const {
  classifyDesignTurn,
  isApprovalHeaderTurn,
  handleDesignChat,
  DESIGN_ARCHITECT_PHASE,
  INTAKE_COMPLETE_TOOL_NAME,
  PROPOSE_CURRICULUM_TOOL_NAME,
} = require('../../lib/curriculum-designer.js');
const { validateDecompositionIntegrity } = require('../../lib/master-gameplan-schema.js');
const firstSessionProbe = require('../../lib/first-session-probe.js');

// A structurally + dependency-valid master_gameplan.
function validMaster() {
  return {
    scope: 'Intro micro',
    standard_of_mastery: { target: 'conceptual', mastery_unit: 'mechanisms', done_looks_like: 'derives it', depth: 'p1' },
    decomposition: [
      { unit_id: 'p1', label: 'Supply', depends_on: [] },
      { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] },
    ],
    curriculum: [
      { session_index: 1, units: ['p1', 'p2'], focus: 'market', rationale: 'foundation' },
    ],
    decomposed_source_material: 'supply up, demand down',
    completion: { model: 'fixed-arc', criteria: 'done when session_index > curriculum.length' },
  };
}
// An orphan (p3 never taught) → validateMaster hard error.
function invalidMaster() {
  const m = validMaster();
  m.decomposition.push({ unit_id: 'p3', label: 'Orphan', depends_on: [] });
  return m;
}

// =====================================================================
// 1. classifyDesignTurn (pure)
// =====================================================================
const vmOk = () => ({ valid: true });
const vmBad = () => ({ valid: false, errors: [{ code: 'orphan_unit', unit_id: 'p3' }] });

test('classifyDesignTurn: no tool call → elicit (validator not consulted)', () => {
  let called = false;
  const r = classifyDesignTurn({ toolDetected: false, toolInputParsed: null }, () => { called = true; return { valid: true }; });
  assert.equal(r.kind, 'elicit');
  assert.equal(called, false, 'validator must not run when no proposal was made');
});

test('classifyDesignTurn: valid proposal → proposal_ready with the draft', () => {
  const draft = validMaster();
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: draft }, vmOk);
  assert.equal(r.kind, 'proposal_ready');
  assert.equal(r.draft, draft);
});

test('classifyDesignTurn: invalid proposal → proposal_invalid with errors, no persist signal', () => {
  const draft = invalidMaster();
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: draft }, vmBad);
  assert.equal(r.kind, 'proposal_invalid');
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
});

// LOUD-TRUNCATION GUARD (todo #158). A cut-off / unparseable proposal turn must
// NEVER degrade to 'elicit' (the silent bug: the Architect narrates "locking the
// plan…" but nothing is ever emitted). It surfaces as 'proposal_error'.
test('classifyDesignTurn: tool detected but parse failed (null input) → proposal_error/unparsed (was: silent elicit)', () => {
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: null }, vmOk);
  assert.equal(r.kind, 'proposal_error');
  assert.equal(r.reason, 'unparsed');
});

test('classifyDesignTurn: stop_reason=max_tokens → proposal_error/truncated even if the tool block never completed', () => {
  // Truncated BEFORE the tool_use block finished: toolDetected may be false and
  // input null, yet the turn was cut off — must be loud, not elicit.
  const r = classifyDesignTurn({ toolDetected: false, toolInputParsed: null, stopReason: 'max_tokens' }, vmOk);
  assert.equal(r.kind, 'proposal_error');
  assert.equal(r.reason, 'truncated');
});

test('classifyDesignTurn: max_tokens takes priority even when a proposal did parse (partial/unsafe → error)', () => {
  const r = classifyDesignTurn({ toolDetected: true, toolInputParsed: validMaster(), stopReason: 'max_tokens' }, vmOk);
  assert.equal(r.kind, 'proposal_error');
  assert.equal(r.reason, 'truncated');
});

test('classifyDesignTurn: genuine elicit (end_turn, no tool) still → elicit (positive control)', () => {
  const r = classifyDesignTurn({ toolDetected: false, toolInputParsed: null, stopReason: 'end_turn' }, vmOk);
  assert.equal(r.kind, 'elicit');
});

// ---------------------------------------------------------------------
// EMPTY-TURN GUARD (2026-08-03, Taylor ruled). The dead-stop diagnosed in
// 52b0eb4: the Architect proposes the arc in prose, the learner says "looks
// good", and the next architect turn comes back with ZERO text and no tool
// call. That fell through to 'elicit' → nothing persisted, no Approve card,
// no error — the session waits forever (live: 6a6f387d, 84b25200).
//
// SCOPE, deliberately narrow: a long narrated proposal with no tool call is
// the NORMAL flow (a36b7c4f 5,291 chars, d9814855 3,953, dc64b0c7 3,515 all
// closed fine), so this guard fires ONLY on an empty/header-only turn and is
// OPT-IN per call site (`emptyTurnCheck`). The decompose turn must NOT opt in:
// its fullResponse is empty BY DESIGN (forced tool, no learner-visible text).
// ---------------------------------------------------------------------
test('classifyDesignTurn: architect turn with zero text and no tool → proposal_error/empty_turn (was: silent elicit)', () => {
  const r = classifyDesignTurn(
    { toolDetected: false, toolInputParsed: null, stopReason: 'end_turn', fullResponse: '' },
    vmOk,
    { emptyTurnCheck: true },
  );
  assert.equal(r.kind, 'proposal_error');
  assert.equal(r.reason, 'empty_turn');
});

test('classifyDesignTurn: header-only turn (no body) → proposal_error/empty_turn', () => {
  // Live shape: a 41-char turn that is nothing but the persona header.
  // c884ff18 and dc64b0c7 both produced one; they self-recovered only because
  // the learner happened to nudge again. Same defect — treat it as one.
  const r = classifyDesignTurn(
    { toolDetected: false, toolInputParsed: null, stopReason: 'end_turn', fullResponse: '[Master — Architect — July 17 — Approval]' },
    vmOk,
    { emptyTurnCheck: true },
  );
  assert.equal(r.kind, 'proposal_error');
  assert.equal(r.reason, 'empty_turn');
});

test('classifyDesignTurn: header PLUS real body → elicit (negative control — must not over-trigger)', () => {
  // Counter-example: this test fails if the guard strips more than one leading
  // bracketed line, or matches on length instead of emptiness.
  const r = classifyDesignTurn(
    {
      toolDetected: false,
      toolInputParsed: null,
      stopReason: 'end_turn',
      fullResponse: '[Master — Architect — July 27 — Approval]\n\nLocking it in.',
    },
    vmOk,
    { emptyTurnCheck: true },
  );
  assert.equal(r.kind, 'elicit');
});

test('classifyDesignTurn: long narrated proposal with no tool call → elicit (negative control — the normal flow)', () => {
  // The whole point of the narrow scope. a36b7c4f narrated 5,291 chars with no
  // tool call on that turn and closed fine. Fails if anyone re-adds a length
  // threshold here.
  const r = classifyDesignTurn(
    { toolDetected: false, toolInputParsed: null, stopReason: 'end_turn', fullResponse: 'x'.repeat(5291) },
    vmOk,
    { emptyTurnCheck: true },
  );
  assert.equal(r.kind, 'elicit');
});

test('classifyDesignTurn: empty text WITHOUT the opt-in → elicit (protects the decompose turn)', () => {
  // The decompose turn calls classifyDesignTurn with the same `result` object,
  // whose fullResponse is empty by design. Fails if the guard is ever made
  // unconditional.
  const r = classifyDesignTurn(
    { toolDetected: false, toolInputParsed: null, stopReason: 'end_turn', fullResponse: '' },
    vmOk,
  );
  assert.equal(r.kind, 'elicit');
});

test('classifyDesignTurn: empty turn does not mask a truncation (max_tokens still wins)', () => {
  const r = classifyDesignTurn(
    { toolDetected: false, toolInputParsed: null, stopReason: 'max_tokens', fullResponse: '' },
    vmOk,
    { emptyTurnCheck: true },
  );
  assert.equal(r.reason, 'truncated');
});

// ---------------------------------------------------------------------
// 1b. isApprovalHeaderTurn — the #255 re-commit trigger (2026-08-07)
//
// Counter-example for the whole block: swap the anchored leading-line regex
// for a bare `/approval/i.test(text)` and the Draft-turn cases below start
// force-committing plans the learner never agreed to.
// ---------------------------------------------------------------------

test('isApprovalHeaderTurn: Approval header → true (the commit turn)', () => {
  assert.equal(
    isApprovalHeaderTurn('[Master — Architect — July 17 — Approval]\n\nLocking it in now.'),
    true,
  );
});

test('isApprovalHeaderTurn: Draft header → false (prose-with-no-tool is the NORMAL flow)', () => {
  // The load-bearing negative. Taylor ruled 2026-08-07: only force after the
  // learner says yes. A true here would commit an unapproved plan.
  assert.equal(
    isApprovalHeaderTurn('[Master — Architect — July 17 — Draft]\n\nHere is the arc I propose…'),
    false,
  );
});

test('isApprovalHeaderTurn: "approval" in the BODY of a Draft turn → false (not a trigger)', () => {
  // Anchoring is the point — the word shows up in ordinary Draft prose.
  assert.equal(
    isApprovalHeaderTurn('[Master — Architect — Draft]\n\nOnce you approve this, approval locks the arc.'),
    false,
  );
});

test('isApprovalHeaderTurn: no header at all → false (honest floor — this turn still strands)', () => {
  // Documents the known hole rather than pretending it is covered: a commit turn
  // that omits its header is invisible to this net. Scott's prompt half keeps the
  // header reliable; the watchdog is the backstop.
  assert.equal(isApprovalHeaderTurn('Almost — drafting now. One moment.'), false);
});

test('isApprovalHeaderTurn: non-string input → false (never throws on a null turn)', () => {
  assert.equal(isApprovalHeaderTurn(null), false);
  assert.equal(isApprovalHeaderTurn(undefined), false);
});

test('isApprovalHeaderTurn: case and spacing variance in the header still matches', () => {
  assert.equal(isApprovalHeaderTurn('  [Master - Architect - approval]  \nCommitting.'), true);
});

// =====================================================================
// 2 + 3. Endpoints
// =====================================================================
const ORIGINAL = {
  isEnabled: db.isEnabled,
  getProject: db.getProject,
  getSessionMeta: db.getSessionMeta,
  setProjectMasterGameplan: db.setProjectMasterGameplan,
  updateSessionPhase: db.updateSessionPhase,
  countClosedSessions: db.countClosedSessions,
  getProjectDecomposedSource: db.getProjectDecomposedSource,
};
function restoreDb() { Object.assign(db, ORIGINAL); }

function baseMocks(rec) {
  db.isEnabled = () => true;
  db.getProject = async (userId, projectId) => ({ id: projectId, name: 'P', scopeDescription: 's', masterGameplan: null });
  db.setProjectMasterGameplan = async ({ projectId, gameplan }) => { rec.promotes.push({ projectId, gameplan }); };
  db.updateSessionPhase = async ({ sessionId, phase }) => { rec.phaseUpdates.push({ sessionId, phase }); };
  db.countClosedSessions = async () => rec.closedCount;
}

let server;
let baseUrl;
test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); }); });
});
test.after(() => { restoreDb(); return new Promise((resolve) => server.close(resolve)); });

const VALID_SID = 'design-sess-0001'; // passes isValidSessionId (8-64 [A-Za-z0-9_-])
function approve(userId, projectId, sessionId) {
  return fetch(`${baseUrl}/api/projects/${projectId}/curriculum/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ sessionId }),
  });
}
function editCurriculum(userId, projectId, gameplan) {
  return fetch(`${baseUrl}/api/projects/${projectId}/curriculum`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': userId },
    body: JSON.stringify({ gameplan }),
  });
}

// ---- approve (AC6/F1) ----
test('approve: valid draft → promotes master + closes design session + 200 started', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const draft = validMaster();
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: draft });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).started, true);
  assert.equal(rec.promotes.length, 1, 'master must be promoted');
  assert.deepEqual(rec.promotes[0].gameplan, draft);
  assert.ok(rec.phaseUpdates.some((u) => u.phase === 'design_closed'), 'design session must reach its terminal phase');
  restoreDb();
});

// NOTE: this file's env has DECOMPOSE_SPLIT_ENABLED ON (local .env sets it), so
// approve/PUT flag-off invariance is pinned in a DEDICATED file that forces the flag
// off before requiring the app: decompose-split-read-error-flag-off.test.js. (The
// promote tests above use prose-bearing drafts, so they never consult the stored read
// and are flag-agnostic.)

// AC6/AC6a REGRESSION (todo #133 — session-1 skip). The design session taught no
// curriculum rung, so approve must close it to the DISTINCT terminal phase
// 'design_closed' — NOT 'closed'. countClosedSessions filters phase='closed', so
// a design session closed to 'closed' inflates the rung count and the first
// teaching session opens at session_index 2 (session 1 skipped).
// COUNTER-EXAMPLE: revert server.js approve to updateSessionPhase({phase:'closed'})
// → this test fails (phase is 'closed', not 'design_closed').
test('approve: design session closes to design_closed, never plain closed (AC6/AC6a — no session-1 skip)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design_architect', gameplan: validMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 200);
  assert.equal(rec.phaseUpdates.length, 1, 'exactly one phase write on approve');
  assert.equal(rec.phaseUpdates[0].phase, 'design_closed', 'design session must NOT count as a taught rung');
  assert.notEqual(rec.phaseUpdates[0].phase, 'closed');
  restoreDb();
});

test('approve: invalid draft (orphan) → 409 curriculum_invalid, NOT promoted (F1)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: invalidMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0, 'a broken curriculum must never be promoted');
  restoreDb();
});

test('approve: no draft stored yet → 409 no_draft', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design', gameplan: null });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'no_draft');
  restoreDb();
});

test('approve: session belongs to a different project → 404 (no leak)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'OTHER', phase: 'design', gameplan: validMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 404);
  assert.equal(rec.promotes.length, 0);
  restoreDb();
});

test('approve: not a design session → 409 not_a_design_session', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'loop', gameplan: validMaster() });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'not_a_design_session');
  restoreDb();
});

// ---- edit-after-start (AC11-13/F3) ----
test('edit: valid curriculum → 200 updated + recomputed complete-state (AC12/AC13)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 1 }; // 1 closed session
  baseMocks(rec);
  const res = await editCurriculum('owner', 'proj1', validMaster()); // 1-rung arc
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.updated, true);
  assert.equal(json.curriculumRungs, 1);
  assert.equal(json.projectComplete, true, '1 closed >= 1 rung → complete (AC13 shrink-to-complete)');
  assert.equal(rec.promotes.length, 1);
  restoreDb();
});

test('edit: invalid curriculum (orphan) → 409, prior master untouched (F3)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const res = await editCurriculum('owner', 'proj1', invalidMaster());
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'curriculum_invalid');
  assert.equal(rec.promotes.length, 0, 'invalid edit must not write the master');
  restoreDb();
});

test('edit: missing gameplan body → 400', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const res = await fetch(`${baseUrl}/api/projects/proj1/curriculum`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': 'owner' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
  restoreDb();
});

// The two-call split moved the draft onto the ARCHITECT-phase row. Approve must
// accept it (set-membership gate, not exact `=== 'design'`).
// COUNTER-EXAMPLE: revert server.js approve gate to `!== DESIGN_PHASE` → 409 here.
test('approve: draft on a design_architect session → 200 promoted (two-call split gate fix)', async () => {
  const rec = { promotes: [], phaseUpdates: [], closedCount: 0 };
  baseMocks(rec);
  const draft = validMaster();
  db.getSessionMeta = async () => ({ sessionId: 's1', userId: 'owner', projectId: 'proj1', phase: 'design_architect', gameplan: draft });
  const res = await approve('owner', 'proj1', VALID_SID);
  assert.equal(res.status, 200, 'architect-phase design session must be approvable');
  assert.equal(rec.promotes.length, 1);
  assert.deepEqual(rec.promotes[0].gameplan, draft);
  restoreDb();
});

// =====================================================================
// 4. handleDesignChat — the two-call phase branch (intake vs architect).
//    Characterization tests: exercise the live handler with a mock Anthropic
//    stream + fake res; each carries its counter-example. (These are the load-
//    bearing state-machine spots the split introduced.)
// =====================================================================

// An SDK-Stream double: one JSON event per chunk, the way SDK 0.80's toReadableStream()
// frames them. Opened through the real border by designerDeps' streamModel.
const { openTurn } = require('../../lib/model-stream.js');
function makeStream(events) {
  const enc = new TextEncoder();
  return {
    toReadableStream() {
      let i = 0;
      return new ReadableStream({
        pull(controller) {
          if (i < events.length) controller.enqueue(enc.encode(JSON.stringify(events[i++])));
          else controller.close();
        },
      });
    },
  };
}
const textTurn = (t) => makeStream([
  { type: 'content_block_delta', delta: { type: 'text_delta', text: t } },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
]);
const toolTurn = (name, input) => makeStream([
  { type: 'content_block_start', content_block: { type: 'tool_use', name } },
  { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: JSON.stringify(input || {}) } },
  { type: 'content_block_stop' },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
]);

// Fake res: capture the SSE payloads the handler writes.
function makeRes() {
  const sse = [];
  return {
    sse,
    writeHead() {},
    write(chunk) { const m = /^data: ([\s\S]*)\n\n$/.exec(chunk); if (m) sse.push(JSON.parse(m[1])); },
    end() { this.ended = true; },
    status() { return { json() {} }; },
  };
}

// Mock deps for a RESUMED design turn (getSessionMeta non-null → skips the mint path).
function designerDeps({ session, stream, flipFails }) {
  const rec = { phaseUpdates: [], sessionUpdates: [], modelSystem: null, modelMessages: null, modelTools: null, exchanges: [] };
  const deps = {
    isValidSessionId: () => true,
    validateMaster: () => ({ valid: true }),
    PROPOSE_CURRICULUM_TOOL_SCHEMA: { type: 'object', properties: {} },
    // The handler reads model-stream TURNS; the fake SDK stream goes through the REAL border.
    streamModel: async (_sys, messages, opts) => { rec.modelSystem = _sys; rec.modelMessages = messages; rec.modelTools = opts.tools; return openTurn(stream); },
    db: {
      isEnabled: () => true,
      getSessionMeta: async () => session,
      getProfile: async () => ({ consentResearch: false }),
      getProject: async (u, p) => ({ id: p, scopeDescription: 's' }),
      getProjectSourceText: async () => 'SRC',
      updateSessionPhase: async (a) => { rec.phaseUpdates.push(a); if (flipFails) throw new Error('flip boom'); },
      updateSession: async (a) => { rec.sessionUpdates.push(a); },
      recordChatExchange: async (a) => { rec.exchanges.push(a); },
      insertSessionStub: async () => {},
    },
  };
  return { deps, rec };
}
function designReq(messages) {
  return { body: { messages: messages || [{ role: 'user', content: 'hi' }], sessionId: VALID_SID, projectId: 'proj1' }, user_id: 'owner' };
}

// -- INTAKE branch --
// COUNTER-EXAMPLE: if the intake branch flipped phase every turn, phaseUpdates > 0.
test('handleDesignChat[intake]: no tool → elicit; no flip, no signal, intake_complete tool offered', async () => {
  const { deps, rec } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('What are you learning?'),
  });
  const res = makeRes();
  await handleDesignChat(designReq(), res, deps);
  assert.equal(rec.phaseUpdates.length, 0, 'a plain elicit turn must not flip phase');
  assert.ok(!res.sse.some((e) => e.type === 'intake_complete'), 'no handoff signal on elicit');
  assert.ok(res.sse.some((e) => e.type === 'token'), 'intake text streamed');
  assert.equal(rec.modelTools[0].name, INTAKE_COMPLETE_TOOL_NAME, 'intake stage offers intake_complete only');
});

// COUNTER-EXAMPLE: if the handler ignored intake_complete → no flip + no signal.
test('handleDesignChat[intake]: intake_complete → flip to design_architect + signal (AC-S2)', async () => {
  const { deps, rec } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(INTAKE_COMPLETE_TOOL_NAME, {}),
  });
  const res = makeRes();
  await handleDesignChat(designReq(), res, deps);
  assert.deepEqual(rec.phaseUpdates.map((u) => u.phase), [DESIGN_ARCHITECT_PHASE], 'flips exactly to architect');
  assert.ok(res.sse.some((e) => e.type === 'intake_complete'), 'signals handoff so the client auto-fires');
});

// PROBE-FIRST (2026-07-21): the Architect must see the probe's diagnostic findings
// (project memory) so the arc is designed informed by the gaps. The Intake must
// NOT — that keeps its context byte-identical to before probe-first.
// COUNTER-EXAMPLE: injecting into both, or neither, defeats "informed by gaps"
// while leaving intake untouched.
test('handleDesignChat[architect]: probe findings injected into the Architect context', async () => {
  const { deps } = designerDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('Designing your arc...'),
  });
  // camelCase — the REAL db.listProjectMemories shape (db.js:2313-2320). This mock
  // was snake_case until 2026-07-29, which let the field-name bug pass here too.
  deps.db.listProjectMemories = async () => ([{ memoryText: 'Probe diagnostic findings:\nElasticity is shaky.' }]);
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  assert.ok(capturedSys.includes('learner_diagnostic'), 'architect context carries the diagnostic field');
  assert.ok(capturedSys.includes('Elasticity is shaky'), 'architect context carries the probe findings text');
});

// DB-READ FAILURE ≠ "no probe ran" (2026-07-29). listProjectMemories returns null
// on a DB error (db.js:2305-2311), which was byte-identical to "this project has no
// probe memory" — so a transient read miss made the Architect ASSERT to the learner
// "No diagnostic probe ran before this session." Same false-denial failure the
// source-file path already fixed at curriculum-designer.js:348-350. The read now
// retries once, then marks the diagnostic UNAVAILABLE rather than absent.
// COUNTER-EXAMPLE: drop the retry (call count 1) or let a null read fall through to
// a plain absent diagnostic — either makes this red.
test('handleDesignChat[architect]: diagnostic read failure → retried, then marked unavailable (never a false "no probe ran")', async () => {
  const { deps } = designerDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('Designing your arc...'),
  });
  let reads = 0;
  deps.db.listProjectMemories = async () => { reads += 1; return null; }; // null === DB error
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  assert.equal(reads, 2, 'a failed diagnostic read is retried once before degrading');
  assert.ok(capturedSys.includes(firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE),
    'a failed read must present as UNAVAILABLE, not as an absent diagnostic');
  // The labeling sentence is prose INSTRUCTION and outranks the JSON value: firing it
  // on an unavailable read would tell the Architect the learner completed a probe and
  // to treat the marker as evidence — a false assertion replacing the false denial.
  // COUNTER-EXAMPLE: gate the sentence on a bare `probeFindings` truthy check → red.
  assert.equal(capturedSys.includes('treat it as evidence'), false,
    'the probe-evidence labeling must NOT fire when the diagnostic could not be read');
});

// The other side of the same fork: a SUCCESSFUL read with no probe memory is a
// genuine absence and must stay absent — otherwise every no-probe project gets a
// spurious "unavailable" marker and the Architect stops sizing cleanly.
test('handleDesignChat[architect]: successful read with no probe memory → diagnostic stays null (genuine absence)', async () => {
  const { deps } = designerDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('Designing your arc...'),
  });
  deps.db.listProjectMemories = async () => ([{ memoryText: 'unrelated session note' }]);
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  assert.equal(capturedSys.includes(firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE), false,
    'a clean read with no probe memory is a real absence, not an unavailable diagnostic');
});

// INTAKE GETS PRESENCE ONLY (Taylor 2026-07-29, registry F2). The learner who just
// finished a probe needs to hear the gaps weren't forgotten — but the Intake is an
// ANSWER-BLIND listener by character (agent_master_intake.md:21,:37), so it gets a
// boolean that a probe ran, never the findings. Taylor ruled presence-only over the
// full map precisely to keep that character intact.
// COUNTER-EXAMPLE: leak the gap text into the intake context and the second assertion
// goes red; drop the flag and the first does.
test('handleDesignChat[intake]: probe PRESENCE injected, findings text never is', async () => {
  const { deps } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('What are you hoping to learn?'),
  });
  deps.db.listProjectMemories = async () => ([{ memoryText: 'Probe diagnostic findings:\nElasticity is shaky.' }]);
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq(), makeRes(), deps);
  assert.match(capturedSys, /"diagnostic_present":\s*true/, 'intake must know a probe ran');
  assert.equal(capturedSys.includes('Elasticity is shaky'), false,
    'intake is answer-blind — it must NEVER receive the findings text');
  assert.equal(capturedSys.includes('learner_diagnostic'), false,
    'the full gap-map field stays Architect-only');
});

// PRESENT-ONLY-WHEN-TRUE. `diagnostic_present: false` would be a NEGATIVE CLAIM in the
// prompt of every non-probe project (the majority path) with no Intake rule governing
// it — an unprompted model can volunteer "no diagnostic was run," the same false denial
// fixed on the Architect in e22615e. The flag is a licence to acknowledge, never a
// claim of absence, so it is emitted ONLY when findings are in hand.
// COUNTER-EXAMPLE: `context.diagnostic_present = !!probeFindings` → red.
test('handleDesignChat[intake]: clean read, no probe memory → flag omitted (never a false claim)', async () => {
  const { deps } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('What are you hoping to learn?'),
  });
  deps.db.listProjectMemories = async () => ([{ memoryText: 'unrelated session note' }]);
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq(), makeRes(), deps);
  assert.equal(capturedSys.includes('diagnostic_present'), false,
    'no probe memory → the flag is absent, not false');
});

// The false-denial rule again, on the intake side: a READ FAILURE must not report
// `false`, or intake tells a learner who just finished a probe that none ran — the
// exact failure just fixed on the Architect. Unknown → the field is OMITTED, so the
// prompt has nothing to assert from.
// COUNTER-EXAMPLE: set diagnostic_present = !!probeFindings unconditionally → red.
test('handleDesignChat[intake]: diagnostic read failure → field omitted, never a false "no probe"', async () => {
  const { deps } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('What are you hoping to learn?'),
  });
  deps.db.listProjectMemories = async () => null; // null === DB error
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq(), makeRes(), deps);
  assert.equal(capturedSys.includes('diagnostic_present'), false,
    'an unreadable diagnostic must omit the flag, not report false');
  assert.equal(capturedSys.includes(firstSessionProbe.PROBE_DIAGNOSTIC_UNAVAILABLE), false,
    'the unavailable marker is Architect-side only — intake never sees prose');
});

// STALE-TITLE FIX (2026-07-29): this used to read "probe findings NOT injected (intake
// context unchanged)", which now contradicts shipped behavior — the intake DOES get a
// presence flag. What it actually pins is narrower and still load-bearing: the full
// gap-map FIELD stays Architect-only. Left mis-titled, a future agent could "restore"
// the intake to no-injection at all.
test('handleDesignChat[intake]: the learner_diagnostic field stays Architect-only', async () => {
  const { deps } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('What are you hoping to learn?'),
  });
  // camelCase — the REAL db.listProjectMemories shape (db.js:2313-2320). This mock
  // was snake_case until 2026-07-29, which let the field-name bug pass here too.
  deps.db.listProjectMemories = async () => ([{ memoryText: 'Probe diagnostic findings:\nElasticity is shaky.' }]);
  let capturedSys = '';
  const inner = deps.streamModel;
  deps.streamModel = async (sys, messages, opts) => { capturedSys = sys; return inner(sys, messages, opts); };
  await handleDesignChat(designReq(), makeRes(), deps);
  assert.ok(!capturedSys.includes('learner_diagnostic'), 'intake context must not include the diagnostic field');
});

// COUNTER-EXAMPLE: signalling before/regardless of the flip write → intake_complete
// would appear even when the flip failed, stranding the learner between agents.
test('handleDesignChat[intake]: phase-flip failure → error signal, NOT intake_complete (F-S3)', async () => {
  const { deps } = designerDeps({
    session: { phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(INTAKE_COMPLETE_TOOL_NAME, {}),
    flipFails: true,
  });
  const res = makeRes();
  await handleDesignChat(designReq(), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'error' && e.error === 'handoff_failed'), 'surfaces the handoff failure');
  assert.ok(!res.sse.some((e) => e.type === 'intake_complete'), 'must NOT signal handoff when the flip did not persist');
});

// -- ARCHITECT branch --
// COUNTER-EXAMPLE: no primer injection → the model call ends on the intake summary
// (assistant), which the API rejects (no trailing user turn) → 400 in prod.
test('handleDesignChat[architect]: opening turn (trailing assistant) → server injects user primer (F-S2)', async () => {
  const messages = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'six-field summary…' }];
  const { deps, rec } = designerDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('Here is a first draft…'),
  });
  const res = makeRes();
  await handleDesignChat(designReq(messages), res, deps);
  const last = rec.modelMessages[rec.modelMessages.length - 1];
  assert.equal(last.role, 'user', 'the architect model call must end on a user turn');
  assert.match(last.content, /begin the design/i);
  assert.equal(rec.modelMessages.length, messages.length + 1, 'primer appended for the model call only');
  assert.ok(!/begin the design/i.test(rec.exchanges[0].userContent || ''), 'primer is NOT persisted to the transcript');
  assert.equal(rec.modelTools[0].name, PROPOSE_CURRICULUM_TOOL_NAME, 'architect stage offers propose_curriculum');
});

// COUNTER-EXAMPLE: if the draft persisted with phase:'design' (the pre-split
// constant), the session would silently revert from architect to intake.
test('handleDesignChat[architect]: valid propose_curriculum → proposal_ready + draft kept on design_architect', async () => {
  const draft = validMaster();
  const messages = [{ role: 'user', content: 'looks good' }]; // trailing user → no primer
  const { deps, rec } = designerDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, draft),
  });
  const res = makeRes();
  await handleDesignChat(designReq(messages), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'proposal_ready'), 'surfaces the proposal');
  assert.equal(rec.sessionUpdates.length, 1);
  assert.equal(rec.sessionUpdates[0].phase, DESIGN_ARCHITECT_PHASE, 'draft persisted without clobbering the architect phase');
  assert.deepEqual(rec.sessionUpdates[0].gameplan, draft);
  assert.equal(rec.modelMessages.length, messages.length, 'no primer when a real user turn is present');
});

// -- ARCHITECT branch, DECOMPOSE-SPLIT ON (todo #158, dark flag) --
// Augments designerDeps with the flag-on deps + the project prose/source db methods.
function splitDeps(opts) {
  const { deps, rec } = designerDeps(opts);
  deps.decomposeSplitEnabled = true;
  deps.validateMasterProposal = () => ({ valid: true });          // legacy no-prose validator (fallback)
  deps.validateMasterProposalNoDecomp = () => ({ valid: true });  // Option A (#195 item 5) propose validator
  deps.PROPOSE_CURRICULUM_TOOL_SCHEMA_NO_PROSE = { type: 'object', properties: {}, required: [] };
  deps.PROPOSE_CURRICULUM_TOOL_SCHEMA_NO_PROSE_NO_DECOMP = { type: 'object', properties: {}, required: [] };
  deps.DECOMPOSE_SOURCE_TOOL_SCHEMA = {
    type: 'object',
    properties: { decomposed_source_material: { type: 'string' }, decomposition: { type: 'array' } },
    required: ['decomposed_source_material', 'decomposition'],
    additionalProperties: false,
  };
  rec.storedProse = opts.storedProse === undefined ? null : opts.storedProse;
  // Prose + decomposition are written atomically (setProjectDecomposeOutput), so a test
  // that stores prose implies a stored decomposition unless it explicitly overrides
  // storedDecomp (e.g. the legacy prose-only-row case: storedProse set, storedDecomp:null).
  rec.storedDecomp = opts.storedDecomp !== undefined
    ? opts.storedDecomp
    : (rec.storedProse != null ? [{ unit_id: 'p1', label: 'A', depends_on: [] }] : null);
  rec.decompStores = [];
  // #195 item 9: real decomposition-integrity validator by default (so a bad decomposition
  // is genuinely caught); overridable per-test.
  deps.validateDecompositionIntegrity = opts.validateDecompositionIntegrity || validateDecompositionIntegrity;
  // Propose-time dependency gate (2026-07-31): server.js wires the REAL checker, and the
  // gate fails CLOSED when it is absent — so the harness must wire it too or every flag-on
  // propose test would fail with `dependency_checker_unwired`. Overridable per-test.
  deps.checkDependencyCompleteness = opts.checkDependencyCompleteness
    || require('../../lib/master-gameplan-schema.js').checkDependencyCompleteness;
  deps.db.getProjectDecomposedSource = async () => rec.storedProse;
  deps.db.getProjectDecomposition = async () => rec.storedDecomp;
  deps.db.setProjectDecomposedSource = async (pid, text) => { rec.decompStores.push({ pid, text }); };
  // Option A atomic combined write (prose + decomposition in one call).
  deps.db.setProjectDecomposeOutput = async (pid, { prose, decomposition }) => { rec.decompStores.push({ pid, text: prose, decomposition }); };
  deps.db.listProjectSourceFiles = async () => (opts.sourcePresent === false ? [] : [{ filename: 'src.pdf' }]);
  // ---- map-reduce decompose (migration 062) ----
  // Default sourceText stays tiny ⇒ planChunks returns ONE chunk ⇒ every pre-existing
  // test above keeps taking the exact single-shot path. Only a test that passes a big
  // `sourceText` reaches the chunked flow.
  rec.sourceText = opts.sourceText !== undefined ? opts.sourceText : 'SRC';
  rec.progress = opts.progress !== undefined ? opts.progress : null;
  rec.chunkStores = [];
  rec.progressCleared = 0;
  deps.db.getProjectSourceText = async () => rec.sourceText;
  deps.db.getDecomposeProgress = async () => {
    if (opts.progressReadThrows) throw new Error('progress read boom');
    return rec.progress;
  };
  deps.db.setDecomposeChunk = async (pid, { chunkIndex, units, prose, plan }) => {
    if (opts.chunkStoreThrows) throw new Error('chunk store boom');
    const existing = rec.progress || { plan: plan || null, chunks: {} };
    existing.plan = (existing.plan && existing.plan.length) ? existing.plan : plan;
    existing.chunks = { ...(existing.chunks || {}), [String(chunkIndex)]: { units, prose } };
    rec.progress = existing;
    rec.chunkStores.push({ pid, chunkIndex, units, prose });
    return {
      updated: true,
      doneChunks: Object.keys(existing.chunks).length,
      totalChunks: existing.plan.length,
    };
  };
  deps.db.clearDecomposeProgress = async () => { rec.progressCleared += 1; rec.progress = null; return { cleared: true }; };
  return { deps, rec };
}

// ===========================================================================
// MAP-REDUCE DECOMPOSE (Taylor ruled 2026-07-29) — chunked turns + reconcile
// ===========================================================================

// A source big enough to need N chunks, with real markdown headings so the planner
// takes the heading path (the Isaiah shape).
function bigSource(chapters = 31, charsEach = 6500) {
  let out = '';
  for (let i = 1; i <= chapters; i += 1) {
    out += `# Chapter ${i}\n` + 'word '.repeat(Math.ceil(charsEach / 5)) + '\n\n';
  }
  return out;
}

const unit = (id, deps_on = []) => ({
  unit_id: id,
  label: `Unit ${id}`,
  depends_on: deps_on,
  canonical_branch: { label: `L${id}`, canonical_text: `C${id}`, reasoning: 'why', material_type: 'principle' },
  leaves: [],
});

// THE CORE PROPERTY: a normal-sized source must NOT take the chunked path.
// COUNTER-EXAMPLE: lower CHUNK_MAX below a typical source and every existing project
// starts paying multi-turn decompose for no reason.
test('map-reduce: a normal-sized source still decomposes in ONE shot (no chunk staging)', async () => {
  const DECOMP = [unit('p1')];
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr1', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE', decomposition: DECOMP }),
    storedProse: null,
    sourceText: 'a modest source',
  });
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  assert.equal(rec.chunkStores.length, 0, 'must not stage chunks for a small source');
  assert.equal(rec.decompStores.length, 1, 'writes the real artifacts directly');
});

// A big source stages chunk 0 and does NOT write the finished columns — the invariant
// that stops approve from promoting a partial decomposition.
// COUNTER-EXAMPLE: write to setProjectDecomposeOutput per chunk → the gate sees
// "decomposed" after chunk 1 and the arc silently omits every later chapter.
test('map-reduce: a big source stages chunk 0 and writes NOTHING to the finished columns', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr2', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'CHUNK0 PROSE', decomposition: [unit('p1')] }),
    storedProse: null,
    sourceText: bigSource(),
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);

  assert.equal(rec.modelTools[0].name, 'decompose_source');
  assert.equal(rec.chunkStores.length, 1, 'stages exactly one chunk');
  assert.equal(rec.chunkStores[0].chunkIndex, 0);
  assert.deepEqual(rec.decompStores, [], 'the finished columns stay empty mid-run');
  assert.ok(res.sse.some((e) => e.type === 'source_decomposed'), 'client must auto-fire the next chunk');
  const prog = res.sse.find((e) => e.type === 'decompose_progress');
  assert.ok(prog && prog.totalChunks > 1, 'reports chunk progress');
});

// The turn only sees ITS OWN slice — this is the whole point of the build.
// COUNTER-EXAMPLE: pass the full source and the tool call overflows exactly as before.
test('map-reduce: a chunk turn receives only its slice of the source', async () => {
  const src = bigSource();
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr3', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'P', decomposition: [unit('p1')] }),
    storedProse: null,
    sourceText: src,
  });
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  const sysPrompt = rec.modelSystem || '';
  assert.ok(sysPrompt.length < src.length, 'system prompt must not contain the whole source');
  assert.ok(/"total":\s*\d+/.test(sysPrompt) || sysPrompt.includes('chunk'), 'chunk metadata is present');
});

// Carry-forward: chunk 2 sees earlier units' skeletons, and NOT the earlier prose.
// COUNTER-EXAMPLE: carry the prose forward and context grows with total source size —
// the exact overflow the chunking removes.
test('map-reduce: a later chunk carries prior UNITS forward but never prior PROSE', async () => {
  const src = bigSource();
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr4', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'P2', decomposition: [unit('p9', ['p1'])] }),
    storedProse: null,
    sourceText: src,
    progress: {
      plan: null,
      chunks: { 0: { units: [unit('p1')], prose: 'EARLIER_PROSE_SENTINEL' } },
    },
  });
  // plan must exist for the gate to resume — mirror what setDecomposeChunk stored.
  const { planChunks } = require('../../lib/source-truncate.js');
  deps.db.getDecomposeProgress = async () => ({
    plan: planChunks(src),
    chunks: { 0: { units: [unit('p1')], prose: 'EARLIER_PROSE_SENTINEL' } },
  });

  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  const sysPrompt = rec.modelSystem || '';
  assert.ok(sysPrompt.includes('p1'), 'prior unit_id must be carried forward');
  assert.ok(!sysPrompt.includes('EARLIER_PROSE_SENTINEL'), 'prior PROSE must NOT be carried forward');
  assert.equal(rec.chunkStores[0].chunkIndex, 1, 'resumes at the next missing chunk');
});

// RESUME (decision 3): a mid-run gap re-runs the MISSING chunk, not the next index.
// COUNTER-EXAMPLE: use doneKeys.length instead of lowest-missing → a lost chunk-0 write
// is skipped forever and its chapters are never decomposed.
test('map-reduce: resume targets the lowest MISSING chunk, not the count', async () => {
  const src = bigSource();
  const { planChunks } = require('../../lib/source-truncate.js');
  const plan = planChunks(src);
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr5', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'P', decomposition: [unit('pX')] }),
    storedProse: null,
    sourceText: src,
  });
  // chunk 1 present, chunk 0 missing (a lost write / tab race).
  deps.db.getDecomposeProgress = async () => ({ plan, chunks: { 1: { units: [unit('p5')], prose: 'B' } } });
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  assert.equal(rec.chunkStores[0].chunkIndex, 0, 'must re-run the missing chunk 0');
});

// RECONCILE: once every chunk is in, the final turn merges and writes ONCE.
// COUNTER-EXAMPLE: forget clearDecomposeProgress and stale staging survives into the
// next run; forget the atomic write and the arc never gets its decomposition.
test('map-reduce: with all chunks staged, the next turn RECONCILES and writes once', async () => {
  const src = bigSource();
  const { planChunks } = require('../../lib/source-truncate.js');
  const plan = planChunks(src);
  const chunks = {};
  plan.forEach((c, i) => { chunks[i] = { units: [unit(`p${i}`)], prose: `PROSE${i}` }; });
  const MERGED = plan.map((c, i) => unit(`p${i}`));

  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr6', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'LINKING', decomposition: MERGED }),
    storedProse: null,
    sourceText: src,
  });
  deps.db.getDecomposeProgress = async () => ({ plan, chunks });

  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);

  assert.equal(rec.chunkStores.length, 0, 'reconcile does not stage another chunk');
  assert.equal(rec.decompStores.length, 1, 'reconcile writes the finished artifacts exactly once');
  const stored = rec.decompStores[0];
  assert.deepEqual(stored.decomposition, MERGED, 'the merged decomposition replaces the per-chunk work');
  plan.forEach((c, i) => {
    assert.ok(stored.text.includes(`PROSE${i}`), `chunk ${i} prose must survive into the merged prose`);
  });
  assert.ok(stored.text.endsWith('LINKING'), 'the reconcile turn linking prose goes last');
  assert.equal(rec.progressCleared, 1, 'staging is cleared after a successful reconcile');
});

// Reconcile must not be handed the raw source — it works on the accumulated units.
// COUNTER-EXAMPLE: leave includeSource true on reconcile and the whole corpus lands in
// context on the most expensive turn of the run.
test('map-reduce: the reconcile turn does NOT receive the raw source', async () => {
  const src = bigSource();
  const { planChunks } = require('../../lib/source-truncate.js');
  const plan = planChunks(src);
  const chunks = {};
  plan.forEach((c, i) => { chunks[i] = { units: [unit(`p${i}`)], prose: `PROSE${i}` }; });

  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr7', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'L', decomposition: [unit('p0')] }),
    storedProse: null,
    sourceText: src,
  });
  deps.db.getDecomposeProgress = async () => ({ plan, chunks });
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), makeRes(), deps);
  const sysPrompt = rec.modelSystem || '';
  assert.ok(sysPrompt.length < src.length / 2, 'reconcile must not carry the source');
  assert.ok(/RECONCILE PASS/.test(sysPrompt), 'reconcile instruction is appended');
});

// A failed chunk store must NOT advance — otherwise the chunk is silently skipped.
// COUNTER-EXAMPLE: emit source_decomposed before/regardless of the store and the gate
// moves on, leaving a hole no later turn fills.
test('map-reduce: a failed chunk store is loud and does not advance', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr8', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'P', decomposition: [unit('p1')] }),
    storedProse: null,
    sourceText: bigSource(),
    chunkStoreThrows: true,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'proposal_error' && e.reason === 'store_failed'), 'store failure is loud');
  assert.ok(!res.sse.some((e) => e.type === 'source_decomposed'), 'must not signal advance on a failed store');
  assert.deepEqual(rec.decompStores, [], 'nothing lands in the finished columns');
});

// Cross-chunk depends_on must validate against the MERGED set.
// COUNTER-EXAMPLE: validate the chunk alone → every chunk after the first is rejected
// for "dangling" depends_on, and a big source can never finish decomposing.
test('map-reduce: a chunk depending on an earlier chunk\'s unit passes integrity', async () => {
  const src = bigSource();
  const { planChunks } = require('../../lib/source-truncate.js');
  const plan = planChunks(src);
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'mr9', gameplan: null },
    // p9 depends on p1, which lives in chunk 0 — NOT in this chunk's own array.
    stream: toolTurn('decompose_source', { decomposed_source_material: 'P', decomposition: [unit('p9', ['p1'])] }),
    storedProse: null,
    sourceText: src,
  });
  deps.db.getDecomposeProgress = async () => ({ plan, chunks: { 0: { units: [unit('p1')], prose: 'A' } } });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.ok(
    !res.sse.some((e) => e.type === 'proposal_error'),
    'a legitimate cross-chunk dependency must not be rejected',
  );
  assert.equal(rec.chunkStores.length, 1, 'the chunk is staged');
});

// AC1: first architect turn, source present, nothing stored → DECOMPOSE turn. It forces
// the decompose_source tool, stores the prose, signals source_decomposed, and does NOT
// propose or persist a transcript exchange.
// COUNTER-EXAMPLE: if the flag didn't gate a decompose turn, modelTools would be
// propose_curriculum and nothing would be stored.
test('handleDesignChat[architect+split]: no stored prose + source → decompose turn stores prose + decomposition + source_decomposed', async () => {
  const DECOMP = [{ unit_id: 'p1', label: 'A', depends_on: [] }];
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    // Option A (#195 item 5): the Decomposer emits BOTH prose AND the structured decomposition.
    stream: toolTurn('decompose_source', { decomposed_source_material: 'FACTS + TERMS + EXAMPLES', decomposition: DECOMP }),
    storedProse: null,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.equal(rec.modelTools[0].name, 'decompose_source', 'forces the decompose tool');
  assert.deepEqual(rec.decompStores, [{ pid: 'proj1', text: 'FACTS + TERMS + EXAMPLES', decomposition: DECOMP }], 'stores prose + decomposition atomically');
  assert.ok(res.sse.some((e) => e.type === 'source_decomposed'), 'signals the client to fire the propose turn');
  assert.ok(!res.sse.some((e) => e.type === 'proposal_ready'), 'decompose turn does not propose');
  assert.equal(rec.exchanges.length, 0, 'decompose turn is not persisted to the transcript');
});

// PROGRESS UI (2026-08-05): the decompose turn forces a tool, so it streams no text
// and the client previously showed the generic thinking cursor for ~5 minutes per
// chunk — the longest wait in the product looked identical to the shortest.
// decompose_start is what lets the client swap in a wait built for minutes.
// COUNTER-EXAMPLE: emit it unconditionally (outside `if (decomposeMode)`) and the
// second assertion fails — a propose/elicit turn would raise a five-minute loader
// over a turn that answers in seconds.
test('handleDesignChat[architect+split]: decompose turn signals decompose_start BEFORE the model call; a propose turn does not', async () => {
  const DECOMP = [{ unit_id: 'p1', label: 'A', depends_on: [] }];
  const { deps } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE', decomposition: DECOMP }),
    storedProse: null,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);

  const start = res.sse.find((e) => e.type === 'decompose_start');
  assert.ok(start, 'decompose turn must announce itself');
  // Ordering is the whole point: announced BEFORE the work, not alongside the
  // result. If it arrived after source_decomposed the loader would appear only
  // once the wait was already over.
  assert.ok(
    res.sse.indexOf(start) < res.sse.findIndex((e) => e.type === 'source_decomposed'),
    'must precede source_decomposed, or it cannot cover the wait it exists for',
  );
  // Single-chunk source: no real denominator, so the client must not be handed
  // one to render. NULL here is what stops the UI inventing "1 of 1".
  assert.equal(start.totalChunks, null, 'single-chunk run reports no chunk total');
  assert.equal(start.reconcile, false);

  // A turn that is NOT decomposing must stay silent — otherwise every ordinary
  // design reply raises a multi-minute loader.
  const { deps: proposeDeps } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: textTurn('just talking through the arc with you'),
    storedProse: 'ALREADY DECOMPOSED',
  });
  const res2 = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res2, proposeDeps);
  assert.ok(!res2.sse.some((e) => e.type === 'decompose_start'), 'non-decompose turn must not announce a decompose');
});

// Option A (#195 item 5) GUARD: the decompose turn emitted prose but NO decomposition →
// loud 'empty_decompose', NOTHING stored (never a partial decomposition).
// COUNTER-EXAMPLE: drop the decompOk guard → prose stores with a null decomposition →
// approve later reads a null decomposition and 409s, or worse promotes a prose-only master.
test('handleDesignChat[architect+split]: decompose emits prose but NO decomposition → empty_decompose, nothing stored', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE ONLY' }),
    storedProse: null,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'proposal_error' && e.reason === 'empty_decompose'), 'incomplete decompose is loud');
  assert.deepEqual(rec.decompStores, [], 'nothing stored when the decomposition is missing');
  assert.ok(!res.sse.some((e) => e.type === 'source_decomposed'), 'must NOT signal decomposed on a partial emit');
});

// #195 item 9: the Decomposer emits a structurally-INVALID decomposition (a depends_on
// referencing a non-existent unit) → do NOT store → proposal_error 'decomposition_invalid'.
// Because nothing is stored, the learner's next retry re-enters the gate with NO stored
// decomposition → re-decomposes: the route back to the Decomposer.
// COUNTER-EXAMPLE: drop the integrity check → the bad decomposition stores, the gate reads
// it as "done", and approve 409s forever with no way to redo it.
test('handleDesignChat[architect+split]: decompose emits INVALID decomposition → decomposition_invalid, nothing stored (item 9 re-run)', async () => {
  const badDecomp = [{ unit_id: 'p1', label: 'A', depends_on: ['ghost'] }]; // depends on a unit that doesn't exist
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj-item9-invalid', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE', decomposition: badDecomp }),
    storedProse: null,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'proposal_error' && e.reason === 'decomposition_invalid'), 'an invalid decomposition is loud');
  assert.deepEqual(rec.decompStores, [], 'nothing stored → the next retry re-decomposes (route back to the Decomposer)');
  assert.ok(!res.sse.some((e) => e.type === 'source_decomposed'), 'must NOT signal decomposed on an invalid decomposition');
});

// #195 item 9 SCOPE: a decomposition that is INTERNALLY valid but would fail a
// CURRICULUM-sequencing check (a unit with no curriculum yet = orphan) still STORES — the
// decompose gate must NOT reject on curriculum-dependent errors (those are the Architect's
// job at approve, and a re-decompose can't fix them).
// COUNTER-EXAMPLE: if validateDecompositionIntegrity ran the full check, this stores nothing
// (every unit is orphan with an empty curriculum) → the Decomposer could never succeed.
test('handleDesignChat[architect+split]: internally-valid decomposition stores (curriculum-sequencing errors NOT checked here)', async () => {
  const okDecomp = [
    { unit_id: 'p1', label: 'A', depends_on: [] },
    { unit_id: 'p2', label: 'B', depends_on: ['p1'] },
  ];
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj-item9-valid', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE', decomposition: okDecomp }),
    storedProse: null,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'source_decomposed'), 'a clean decomposition stores + signals');
  assert.equal(rec.decompStores.length, 1, 'stored — no false rejection on the (absent) curriculum');
});

// AC2: prose already stored → straight to PROPOSE (idempotent, no re-decompose).
test('handleDesignChat[architect+split]: prose already stored → propose turn, no re-decompose', async () => {
  const draft = { scope: 'x', standard_of_mastery: {}, decomposition: [{ unit_id: 'p1', label: 'A', depends_on: [] }], curriculum: [{ session_index: 1, units: ['p1'] }] };
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn('propose_curriculum', draft),
    storedProse: 'ALREADY DECOMPOSED',
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: '[continue design]' }]), res, deps);
  assert.equal(rec.modelTools[0].name, 'propose_curriculum', 'proposes, does not decompose');
  assert.ok(res.sse.some((e) => e.type === 'proposal_ready'), 'emits the proposal');
  assert.deepEqual(rec.decompStores, [], 'no re-decompose when prose already stored');
});

// #195 item 5 LEGACY-ROW FIX: a row with prose stored but NO decomposition (a pre-Option-A
// #158 row, or any partial state) must RE-DECOMPOSE — not skip to propose and 409 forever.
// COUNTER-EXAMPLE: gate on prose presence alone → decomposeMode false → propose with no
// decomposition → approve 409s permanently, project bricked.
test('handleDesignChat[architect+split]: prose stored but decomposition MISSING → re-decomposes (legacy-row fix)', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj-legacy', gameplan: null },
    stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE', decomposition: [{ unit_id: 'p1', label: 'A', depends_on: [] }] }),
    storedProse: 'LEGACY PROSE ONLY',
    storedDecomp: null, // the legacy state: prose present, decomposition column NULL
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: '[continue design]' }]), res, deps);
  assert.equal(rec.modelTools[0].name, 'decompose_source', 're-decomposes to backfill the missing decomposition');
  assert.ok(res.sse.some((e) => e.type === 'source_decomposed'), 'signals decomposed after the backfill');
  assert.equal(rec.decompStores.length, 1, 'stored the backfilled prose + decomposition');
});

// AC4: source-less project → skip decompose entirely, propose directly.
test('handleDesignChat[architect+split]: no source → skip decompose, propose directly', async () => {
  const draft = { scope: 'x', standard_of_mastery: {}, decomposition: [{ unit_id: 'p1', label: 'A', depends_on: [] }], curriculum: [{ session_index: 1, units: ['p1'] }] };
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn('propose_curriculum', draft),
    storedProse: null,
    sourcePresent: false,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.equal(rec.modelTools[0].name, 'propose_curriculum', 'no source → no decompose turn');
  assert.deepEqual(rec.decompStores, [], 'nothing decomposed');
});

// F1: a truncated decompose turn surfaces proposal_error and stores nothing (the loud
// guard covers the decompose turn too).
test('handleDesignChat[architect+split]: truncated decompose → proposal_error, nothing stored', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: makeStream([
      { type: 'content_block_start', content_block: { type: 'tool_use', name: 'decompose_source' } },
      { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"decomposed_source_material":"partial' } },
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
    ]),
    storedProse: null,
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'go' }]), res, deps);
  assert.ok(res.sse.some((e) => e.type === 'proposal_error' && e.reason === 'truncated'), 'truncated decompose is loud');
  assert.deepEqual(rec.decompStores, [], 'nothing stored on a truncated decompose');
});

// #187 RE-DECOMPOSE COST LOOP — the read-error-vs-absent distinction (PRIMARY fix).
// A getProjectDecomposedSource READ ERROR (helper throws) must NOT be treated as
// "not yet decomposed" → must NOT re-decompose. The gate falls through to PROPOSE
// instead, so a good write + a flapping read can't spin forced-32k Opus calls.
// COUNTER-EXAMPLE: revert the gate's catch to leave storedProse null (the old
// behavior) → decomposeMode becomes true on a read error → this decomposes (modelTools
// = decompose_source, a store happens) → the loop is back.
test('handleDesignChat[architect+split]: prose READ ERROR → propose (does NOT re-decompose)', async () => {
  const draft = { scope: 'x', standard_of_mastery: {}, decomposition: [{ unit_id: 'p1', label: 'A', depends_on: [] }], curriculum: [{ session_index: 1, units: ['p1'] }] };
  const { deps, rec } = splitDeps({
    session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: 'proj-readerr', gameplan: null },
    stream: toolTurn('propose_curriculum', draft),
    storedProse: null,
  });
  // The read of stored prose ERRORS (transient blip), rather than returning null.
  deps.db.getProjectDecomposedSource = async () => { throw new Error('read replica lag'); };
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: '[continue design]' }]), res, deps);
  assert.equal(rec.modelTools[0].name, 'propose_curriculum', 'a read error falls through to propose, never re-decomposes');
  assert.deepEqual(rec.decompStores, [], 'no decompose store on a read error');
  assert.ok(!res.sse.some((e) => e.type === 'source_decomposed'), 'no source_decomposed (would auto-fire the loop)');
});

// #187 BACKSTOP CAP — even if some UNFORESEEN cause keeps re-entering decomposeMode
// (here: stored prose reads null forever), consecutive forced decomposes are bounded.
// The first REDECOMPOSE_CAP (3) run; the next refuses loudly (redecompose_capped) with
// NO model call.
// COUNTER-EXAMPLE: drop the tickRedecompose gate → the 4th call decomposes again
// (modelTools set, a store happens) instead of capping.
test('handleDesignChat[architect+split]: consecutive re-decomposes are capped (no infinite forced calls)', async () => {
  const CAP_PROJECT = 'proj-cap-loop-187'; // unique → no cross-test counter contamination
  const runOnce = async () => {
    const { deps, rec } = splitDeps({
      session: { phase: DESIGN_ARCHITECT_PHASE, userId: 'owner', projectId: CAP_PROJECT, gameplan: null },
      stream: toolTurn('decompose_source', { decomposed_source_material: 'PROSE', decomposition: [{ unit_id: 'p1', label: 'A', depends_on: [] }] }),
      storedProse: null, // never becomes non-null → the pathological stuck case
    });
    const res = makeRes();
    await handleDesignChat(designReq([{ role: 'user', content: '[continue design]' }]), res, deps);
    return { res, rec };
  };
  // First 3 forced decomposes are allowed (each stores + signals).
  for (let i = 1; i <= 3; i += 1) {
    const { res, rec } = await runOnce();
    assert.equal(rec.modelTools[0].name, 'decompose_source', `attempt ${i} decomposes`);
    assert.ok(res.sse.some((e) => e.type === 'source_decomposed'), `attempt ${i} signals`);
  }
  // The 4th is refused — loud, and crucially NO model call.
  const { res, rec } = await runOnce();
  assert.ok(res.sse.some((e) => e.type === 'proposal_error' && e.reason === 'redecompose_capped'), 'over-cap attempt is loud');
  assert.equal(rec.modelTools, null, 'the capped attempt makes NO model call (no forced-32k spend)');
  assert.deepEqual(rec.decompStores, [], 'the capped attempt stores nothing');
});

// -- PROPOSE-TIME DEPENDENCY GATE (2026-07-31) --------------------------------
//
// Bug this pins: on the flag-on path the propose validator is SHAPE-only (the draft
// carries no decomposition), so dependency-completeness was deferred to approve. An
// orphaning curriculum therefore persisted as the draft, surfaced an Approve button,
// and 409'd on click with no route back. Reproduced live 2026-07-31 on project
// e4f32e05 — 8 units decomposed, 4 taught, orphan_unit x4.
//
// COUNTER-EXAMPLE (what makes these fail): drop the checkDependencyCompleteness call
// from the architect branch, or let it run but still persist the draft — tests 1 and 2
// go red. Restore the early `return` instead of the decision.kind downgrade and the
// "exchange still persists" assertions go red (that was a real bug caught pre-test:
// returning skips persistDesignExchange and silently drops the Architect's turn).

const { checkDependencyCompleteness } = require('../../lib/master-gameplan-schema.js');

// The flag-on propose draft carries NO decomposition — it lives on the project.
function proposeDraftNoDecomp() {
  const d = validMaster();
  delete d.decomposition;
  delete d.decomposed_source_material;
  return d;
}

test('propose gate: curriculum that orphans a stored unit → proposal_invalid, draft NOT persisted', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, proposeDraftNoDecomp()),
    storedProse: 'supply up, demand down', // prose present ⇒ propose turn, not decompose
    // Stored decomposition has a third unit the curriculum never teaches.
    storedDecomp: [
      { unit_id: 'p1', label: 'Supply', depends_on: [] },
      { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] },
      { unit_id: 'p3', label: 'Orphan', depends_on: [] },
    ],
  });
  deps.checkDependencyCompleteness = checkDependencyCompleteness;
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'looks good' }]), res, deps);

  assert.ok(res.sse.some((e) => e.type === 'proposal_invalid'), 'surfaces proposal_invalid');
  assert.ok(!res.sse.some((e) => e.type === 'proposal_ready'), 'must NOT surface an Approve button');
  assert.equal(rec.sessionUpdates.length, 0, 'unapprovable draft must never persist');
  const errs = res.sse.find((e) => e.type === 'proposal_invalid').errors;
  assert.ok(errs.some((e) => JSON.stringify(e).includes('p3')), 'names the orphaned unit');
  // The turn the learner just had must still reach the transcript.
  assert.equal(rec.exchanges.length, 1, 'the conversational exchange still persists');
});

test('propose gate: decomposition read failure → proposal_error, draft NOT persisted (fail loud)', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, proposeDraftNoDecomp()),
    storedProse: 'supply up, demand down', // prose present ⇒ propose turn, not decompose
  });
  deps.checkDependencyCompleteness = checkDependencyCompleteness;
  deps.db.getProjectDecomposition = async () => { throw new Error('read boom'); };
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'looks good' }]), res, deps);

  const err = res.sse.find((e) => e.type === 'proposal_error');
  assert.ok(err, 'surfaces proposal_error');
  assert.equal(err.reason, 'decomposition_unavailable');
  assert.ok(!res.sse.some((e) => e.type === 'proposal_ready'), 'a plan we cannot verify gets no Approve button');
  assert.equal(rec.sessionUpdates.length, 0, 'unverified draft must never persist');
  assert.equal(rec.exchanges.length, 1, 'the conversational exchange still persists');
});

test('propose gate: dependency-complete curriculum still proposes normally (no over-trigger)', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, proposeDraftNoDecomp()),
    storedProse: 'supply up, demand down', // prose present ⇒ propose turn, not decompose
    storedDecomp: [
      { unit_id: 'p1', label: 'Supply', depends_on: [] },
      { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] },
    ],
  });
  deps.checkDependencyCompleteness = checkDependencyCompleteness;
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'looks good' }]), res, deps);

  assert.ok(res.sse.some((e) => e.type === 'proposal_ready'), 'a clean curriculum still reaches the learner');
  assert.equal(rec.sessionUpdates.length, 1, 'clean draft persists');
  assert.equal(rec.sessionUpdates[0].phase, DESIGN_ARCHITECT_PHASE);
});

// -- PROPOSE GATE, intent-check follow-ups (2026-07-31) ------------------------

// COUNTER-EXAMPLE: let an absent decomposition fall through to the check with [] and this
// goes red — the check would return curriculum_unit_not_in_decomposition (an INVALID, not
// an ERROR), and because curriculum/units both have minItems 1 no curriculum could ever
// satisfy it, so the Architect would retry against an unsatisfiable gate forever.
test('propose gate: decomposition absent (never written) → proposal_error decomposition_missing', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, proposeDraftNoDecomp()),
    // The reachable trigger: a flag-on project with NO source file. sourcePresent false
    // ⇒ the decompose gate skips (AC4 safe-degrade) ⇒ propose runs with nothing stored.
    // (prose-present + decomposition-null instead re-decomposes upstream — the legacy-row
    // fix above — so it never reaches this gate.)
    sourcePresent: false,
    storedProse: null,
    storedDecomp: null, // genuine absence, NOT a read failure
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'looks good' }]), res, deps);

  const err = res.sse.find((e) => e.type === 'proposal_error');
  assert.ok(err, 'surfaces proposal_error, not proposal_invalid');
  assert.equal(err.reason, 'decomposition_missing');
  assert.ok(!res.sse.some((e) => e.type === 'proposal_invalid'), 'must NOT report it as a fixable curriculum problem');
  assert.equal(rec.sessionUpdates.length, 0, 'draft must not persist');
  assert.equal(rec.exchanges.length, 1, 'the conversational exchange still persists');
});

// COUNTER-EXAMPLE: restore the `typeof … === 'function'` skip-guard and this goes red —
// an unwired checker would silently pass the draft through, re-opening the dead-end.
test('propose gate: checker unwired → fails CLOSED, no Approve button', async () => {
  const { deps, rec } = splitDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, proposeDraftNoDecomp()),
    storedProse: 'supply up, demand down',
    storedDecomp: [{ unit_id: 'p1', label: 'Supply', depends_on: [] }, { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] }],
  });
  deps.checkDependencyCompleteness = undefined; // simulate a caller that forgot to wire it
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'looks good' }]), res, deps);

  assert.ok(!res.sse.some((e) => e.type === 'proposal_ready'), 'an unverifiable plan gets no Approve button');
  const inv = res.sse.find((e) => e.type === 'proposal_invalid');
  assert.ok(inv, 'surfaces the failure');
  assert.ok(JSON.stringify(inv.errors).includes('dependency_checker_unwired'), 'names the cause');
  assert.equal(rec.sessionUpdates.length, 0, 'draft must not persist');
});

// ONE OWNER. The root schema is additionalProperties:true, so the Architect CAN emit a
// decomposition inline even though the propose validator drops it from properties. Approve
// prefers an inline decomposition over the stored one, so if it survived onto the draft this
// gate and approve would validate DIFFERENT decompositions.
// COUNTER-EXAMPLE: drop the strip and this goes red — the persisted draft keeps the
// Architect's inline decomposition, which approve would then use instead of the stored one.
test('propose gate: an Architect-supplied inline decomposition is stripped from the draft', async () => {
  const sneaky = proposeDraftNoDecomp();
  sneaky.decomposition = [{ unit_id: 'BOGUS', label: 'Not the Decomposer\'s', depends_on: [] }];
  const { deps, rec } = splitDeps({
    session: { phase: 'design_architect', userId: 'owner', projectId: 'proj1', gameplan: null },
    stream: toolTurn(PROPOSE_CURRICULUM_TOOL_NAME, sneaky),
    storedProse: 'supply up, demand down',
    storedDecomp: [{ unit_id: 'p1', label: 'Supply', depends_on: [] }, { unit_id: 'p2', label: 'Demand', depends_on: ['p1'] }],
  });
  const res = makeRes();
  await handleDesignChat(designReq([{ role: 'user', content: 'looks good' }]), res, deps);

  assert.ok(res.sse.some((e) => e.type === 'proposal_ready'), 'checked against the STORED decomposition, so it passes');
  assert.equal(rec.sessionUpdates.length, 1, 'draft persisted');
  assert.ok(!('decomposition' in rec.sessionUpdates[0].gameplan),
    'the Decomposer is the sole owner — no inline decomposition survives onto the draft');
});
