// @covers X7, M10
//
// SYMPTOM: a learner whose school runs its own AI vendor is still served by Summit's
// AI on most of the product — tutoring support, A4 scoring, the session summaries,
// the fluency drill and judge, the curriculum designer, the legacy probe chat and the
// Gap-Finder's per-turn classifier — because those call sites never told the gateway
// who the learner is. Their usage rows were also unflagged, so a school-key turn could
// be billed (ruling #122: ALL learner paths route through the school's vendor; school-
// key rows are excluded from the learner spend cap).
//
// WHAT THIS PINS:
//   1-5. each streamed / tool-call learner path passes the learner's identity
//        (sessionId and/or userId) to the gateway — the gateway's own routing is
//        pinned in school-ai-falls-back-to-summit.test.js
//   6.   streamed consumers carry a school turn's schoolOwnKey into their usage row
//   7.   A4 scoring and the session summary, end to end over HTTP with a configured
//        school: the SCHOOL client answers, Summit's is never called, and the usage
//        row is flagged
//   8.   the spend-cap exclusion exists (migration 110, SQL only, not applied)
//
// COUNTER-EXAMPLE: drop the identity from any one call site, or the flag from a
// consumer's usage row, or the migration, and the matching test goes red.
//
// Run: node --test tests/verify/school-learner-paths-on-summit-ai.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

delete process.env.TEST_MOCK_ANTHROPIC;
process.env.SUMMIT_TEST_AUTH = '1';
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'sk-ant-test-not-used';

const {
  turnEvents, sdkStream, streamModelFrom, makeRes, captureTokenUsage, quietly,
} = require('../contracts/helpers/stream-fakes.js');
const db = require('../../db.js');
const tokenUsage = require('../../token-usage.js');
const anthropic = require('../../lib/vendors/anthropic.js');
const fluency = require('../../lib/fluency-drill.js');
const designer = require('../../lib/curriculum-designer.js');
const probeChat = require('../../lib/probe-chat.js');
const gapTurn = require('../../lib/probe/modes/gapfinder/turn.js');
const fluencyCards = require('../../lib/fluency-cards.js');
const { app, __setMockAnthropicClient } = require('../../server.js');

const SID = '11111111-2222-4333-8444-555555555555';

/** callModel spy + a streamModel that can mark every turn as a school-key turn. */
function spyStreams(streams, { schoolTurns = false } = {}) {
  const calls = [];
  const queue = streams.slice();
  const callModel = async (sys, messages, opts) => { calls.push(opts); return queue.shift(); };
  const plain = streamModelFrom(callModel);
  const streamModel = async (...args) => {
    const t = await plain(...args);
    if (!schoolTurns) return t;
    return {
      read: () => t.read(),
      get usage() { return t.usage; },
      get firstContentAt() { return t.firstContentAt; },
      get stats() { return t.stats; },
      schoolOwnKey: true,
    };
  };
  return { calls, callModel, streamModel };
}

const knowsLearner = (opts) => !!(opts && (opts.sessionId || opts.userId));

// ── 1. fluency drill ────────────────────────────────────────────────────────────────

async function runDrill(schoolTurns) {
  const s = spyStreams([sdkStream(turnEvents({ text: ['Define elasticity.'] }))], { schoolTurns });
  const deps = { callModel: s.callModel, streamModel: s.streamModel, db: { appendFluencyRep: async () => ({ ok: true }) } };
  const usage = captureTokenUsage();
  try {
    await quietly(() => fluency.runDrill(deps, makeRes(), {
      sessionId: SID, systemPrompt: 'DRILL', messages: [{ role: 'user', content: 'go' }], nodeIndex: new Map(),
    }));
  } finally { usage.restore(); }
  return { calls: s.calls, usage: usage.rows };
}

test('1. fluency drill tells the gateway who the learner is', async () => {
  const r = await runDrill(false);
  assert.ok(knowsLearner(r.calls[0]), JSON.stringify(r.calls[0]));
});

// ── 2. curriculum designer ──────────────────────────────────────────────────────────

function designerDeps(s) {
  return {
    isValidSessionId: () => true,
    validateMaster: () => ({ valid: true }),
    PROPOSE_CURRICULUM_TOOL_SCHEMA: { type: 'object', properties: {} },
    callModel: s.callModel,
    streamModel: s.streamModel,
    db: {
      isEnabled: () => true,
      getSessionMeta: async () => ({ phase: 'design', userId: 'owner', projectId: 'proj1', gameplan: null }),
      getProfile: async () => ({ consentResearch: false }),
      getProject: async (u, p) => ({ id: p, scopeDescription: 's' }),
      getProjectSourceText: async () => 'SRC',
      updateSessionPhase: async () => {},
      updateSession: async () => {},
      recordChatExchange: () => {},
      recordEmptyTurnDiag: () => {},
      insertSessionStub: async () => {},
    },
  };
}

async function runDesigner(schoolTurns) {
  const s = spyStreams([sdkStream(turnEvents({ text: ['What are you learning?'] }))], { schoolTurns });
  const usage = captureTokenUsage();
  try {
    await quietly(() => designer.handleDesignChat(
      { body: { messages: [{ role: 'user', content: 'hi' }], sessionId: SID, projectId: 'proj1' }, user_id: 'owner' },
      makeRes(), designerDeps(s)));
  } finally { usage.restore(); }
  return { calls: s.calls, usage: usage.rows };
}

test('2. curriculum designer tells the gateway who the learner is', async () => {
  const r = await runDesigner(false);
  assert.ok(r.calls.length >= 1);
  assert.ok(knowsLearner(r.calls[0]), JSON.stringify(r.calls[0]));
});

// ── 3. legacy probe chat (triage) ───────────────────────────────────────────────────

test('3. legacy probe chat tells the gateway who the learner is', async () => {
  const s = spyStreams([sdkStream(turnEvents({ text: ['Tell me more.'] }))]);
  const validate = Object.assign(() => true, { errors: null });
  const deps = {
    isValidSessionId: () => true,
    callModel: s.callModel,
    streamModel: s.streamModel,
    PROBE_REPORT_TOOL_SCHEMA: { type: 'object', required: ['gaps'], properties: { gaps: { type: 'string' } } },
    MARK_GAP_CLOSED_TOOL_SCHEMA: { type: 'object', required: ['close_summary'], properties: { close_summary: { type: 'string' } } },
    validateProbeReportFn: validate,
    validateMarkGapClosedFn: validate,
    db: {
      isEnabled: () => true,
      getSessionMeta: async () => ({ phase: 'probe_triage', user_id: 'u1', probeReport: null }),
      getProfile: async () => ({ consentResearch: true }),
      recordChatExchange: () => {},
      setProbeReport: async () => {},
      updateSessionPhase: async () => {},
      recordExperimentEvent: async () => {},
      insertGenerationFailure: async () => {},
    },
  };
  const usage = captureTokenUsage();
  try {
    await quietly(() => probeChat.handleProbeChat(
      { user_id: 'u1', body: { sessionId: SID, messages: [{ role: 'user', content: 'x' }] } }, makeRes(), deps));
  } finally { usage.restore(); }
  assert.ok(knowsLearner(s.calls[0]), JSON.stringify(s.calls[0]));
});

// ── 4. Gap-Finder per-turn classifier ───────────────────────────────────────────────

test('4. the Gap-Finder per-turn classifier passes the sessionId', async () => {
  const seen = [];
  const deps = { callModelWithTool: async (_s, _m, _t, opts) => { seen.push(opts); return { content: [] }; } };
  await gapTurn._classifyProbeTurn(deps, { sessionId: SID, principleList: 'p1', learnerTurn: 'l', agentTurn: 'a' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].sessionId, SID);
});

// ── 5. fluency card judge ───────────────────────────────────────────────────────────

test('5. the fluency card judge tells the gateway who the learner is', async () => {
  const prevFlag = process.env.FLUENCY_ENCODING_ENABLED;
  process.env.FLUENCY_ENCODING_ENABLED = '1';
  const seen = [];
  const deps = {
    callModelWithTool: async (_s, _m, _t, opts) => { seen.push(opts); return { content: [] }; },
    db: {
      getProject: async () => ({ id: 'proj1' }),
      listFluencyNodes: async () => [{ id: 'n-1', nodeKey: 'k1', label: 'L', canonicalText: 'truth', kind: 'conceptual' }],
      getFluencyTracesByNodeIds: async () => ({}),
      appendFluencyRep: async () => ({ ok: true }),
    },
  };
  const res = makeRes();
  try {
    await quietly(() => fluencyCards.handleCardSubmit(
      { user_id: 'u-learner', body: { scope: { projectId: 'proj1' }, node_key: 'k1', answer: 'my answer' } }, res, deps));
  } finally {
    if (prevFlag === undefined) delete process.env.FLUENCY_ENCODING_ENABLED; else process.env.FLUENCY_ENCODING_ENABLED = prevFlag;
  }
  assert.equal(seen.length, 1, JSON.stringify(res.body));
  assert.ok(knowsLearner(seen[0]), JSON.stringify(seen[0]));
});

// ── 6. usage rows carry a school turn's flag ────────────────────────────────────────

test('6. fluency drill and designer flag a school-key turn\'s usage row (and only that)', async () => {
  const drillSchool = await runDrill(true);
  const drillSummit = await runDrill(false);
  assert.equal(drillSchool.usage[0].schoolOwnKey, true, JSON.stringify(drillSchool.usage));
  assert.equal('schoolOwnKey' in drillSummit.usage[0], false);
  const designSchool = await runDesigner(true);
  const designSummit = await runDesigner(false);
  assert.equal(designSchool.usage[0].schoolOwnKey, true, JSON.stringify(designSchool.usage));
  assert.equal('schoolOwnKey' in designSummit.usage[0], false);
});

// ── 7. A4 scoring and the summary, end to end over HTTP ─────────────────────────────

const SCHOOL_KEY = 'sk-ant-school-paths-777';
const ORIGINAL_DB = { ...db };
const ORIGINAL_TU = { recordTokenUsage: tokenUsage.recordTokenUsage, recordFromResponse: tokenUsage.recordFromResponse };
let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });
});
test.after(() => {
  Object.assign(db, ORIGINAL_DB);
  Object.assign(tokenUsage, ORIGINAL_TU);
  __setMockAnthropicClient(null);
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, null);
  for (const k of ['SCHOOL_AI_SETTINGS_ENABLED', 'SCHOOL_AI_SETTINGS', 'SCHOOL_AI_KEY_PATHS']) delete process.env[k];
  return new Promise((resolve) => server.close(resolve));
});

function configureSchool() {
  process.env.SCHOOL_AI_SETTINGS_ENABLED = '1';
  process.env.SCHOOL_AI_SETTINGS = JSON.stringify({ schools: [
    { id: 'paths-school', vendor: 'anthropic', apiKeyEnv: 'SCHOOL_AI_KEY_PATHS', userIds: ['u-school'] }] });
  process.env.SCHOOL_AI_KEY_PATHS = SCHOOL_KEY;
  const summit = { calls: 0, messages: { create: async () => { summit.calls += 1; throw new Error('Summit client must not be used'); } } };
  __setMockAnthropicClient(summit);
  return summit;
}

function recordingSchool(answer) {
  const school = { calls: 0, messages: { create: async () => { school.calls += 1; return answer; } } };
  anthropic.__setSchoolClientForTest(SCHOOL_KEY, school);
  return school;
}

test('7a. A4 scoring for a school learner runs on the SCHOOL client, and its usage row is flagged', async () => {
  const summit = configureSchool();
  const school = recordingSchool({
    content: [{ type: 'tool_use', id: 'tu', name: 'record_score', input: { score: 70, starting_point: 40, reasoning: 'r', gaps: 'g' } }],
    usage: { input_tokens: 5, output_tokens: 5 }, model: 'claude-sonnet-4-6', stop_reason: 'tool_use',
  });
  const metered = [];
  tokenUsage.recordFromResponse = (_r, meta) => { metered.push(meta); return true; };
  db.isEnabled = () => true;
  db.recordTokenUsage = () => {};
  db.getSession = async () => ({
    meta: { sessionId: 'school-paths-score1', userId: 'u-school', projectId: null, gameplan: null, consent: true },
    messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a' }],
  });
  db.createScore = async () => ({ id: 'score-row-1' });
  db.listProjectMemories = async () => [];
  db.recordMemory = async () => ({ memoryId: 'm1', createdAt: 't' });
  const r = await fetch(`${baseUrl}/api/session/score`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user-id': 'u-school' },
    body: JSON.stringify({ sessionId: 'school-paths-score1' }),
  });
  await r.text();
  assert.equal(school.calls, 1, 'the school client answered');
  assert.equal(summit.calls, 0, "Summit's client was never called");
  const scoreRow = metered.find((m) => m.endpoint === 'score');
  assert.ok(scoreRow && scoreRow.schoolOwnKey === true, JSON.stringify(metered));
});

test('7b. the session summary for a school learner runs on the SCHOOL client, and its usage row is flagged', async () => {
  const summit = configureSchool();
  const school = recordingSchool({ content: [{ type: 'text', text: 'summary' }], usage: { input_tokens: 2, output_tokens: 2 }, model: 'claude-x' });
  const rows = [];
  tokenUsage.recordTokenUsage = (row) => { rows.push(row); };
  const r = await fetch(`${baseUrl}/api/session/summary`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user-id': 'u-school' },
    body: JSON.stringify({ sessionId: SID, messages: [{ role: 'user', content: 'q' }] }),
  });
  assert.equal(r.status, 200, await r.text());
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(school.calls, 1);
  assert.equal(summit.calls, 0);
  const row = rows.find((x) => x.endpoint === 'summary');
  assert.ok(row && row.schoolOwnKey === true, JSON.stringify(rows));
});

// ── 8. the spend-cap exclusion ──────────────────────────────────────────────────────

test('8. migration 110 excludes school-key rows from the learner spend cap (SQL only, not applied)', () => {
  const dir = path.join(__dirname, '..', '..', 'migrations');
  const file = fs.readdirSync(dir).find((f) => /^110_.*\.sql$/.test(f));
  assert.ok(file, 'migration 110 exists');
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.subscription_period_spend/);
  assert.match(sql, /COALESCE\(t\.school_own_key, false\) = false/);
  // keeps every exclusion it already had (migration 108)
  assert.match(sql, /NOT IN \('probe_decompose', 'probe_decompose_split'\)/);
});
