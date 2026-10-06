// @covers X6
//
// CONTRACT — the prompt registry border: "which prompt text runs for this agent and
// this viewer?"
//
// WHAT THE BORDER IS. Every agent's system prompt is resolved here: the published
// file prompts/<agent>.md, or — ONLY for a browser that opted in with the
// summit_draft_optin cookie — an unpublished dev draft saved through the admin panel.
// Drafts live in an in-memory cache mirrored from the prompt_drafts table (or in
// prompts/<agent>.dev.md on a machine with no database).
//
// WHY IT IS SILENT-EXPENSIVE. On 2026-08-03 five probe-pipeline prompts ran
// unpublished drafts for REAL learners, with no signal. A learner must only ever get
// the published prompt. This file pins that, plus the draft cache the admin routes
// read and write, BEFORE these functions moved out of server.js (refactor step 1,
// Design B, rulings ledger #111). It reaches them the way their consumers do — the
// server.js exports and the admin HTTP routes — so it holds on both sides of the move.
//
// WHAT EACH TEST PINS, in plain words:
//   * not opted in -> the published file, even when a draft is saved
//   * opted in -> the draft when one exists, else the published file
//   * an agent that is NOT registered never gets a draft, opted in or not
//   * slash keys (demo/...) resolve to the prompts/demo/ folder
//   * the registered agent list, exactly (a dropped key = Scott's prompt unreachable)
//   * the cookie: only an exact summit_draft_optin=1 opts in
//   * the admin routes: save -> read back -> status -> delete one -> delete all,
//     all through the same cache the runtime resolves from
//
// HONEST FLOOR. The no-database branch (drafts as prompts/<agent>.dev.md files) is
// NOT exercised: testing it means writing a .dev.md into the real prompts/ folder,
// and a crashed test would leave a draft behind. It is dev-only (production always
// has a database). Boot-time rehydration from prompt_drafts is pinned directly
// against the registry module, in the post-move section at the bottom.
//
// Run: node --test tests/contracts/prompt-registry-border.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ADMIN_PW = 'contract-admin-pw';
process.env.ADMIN_PASSWORD = ADMIN_PW;

const db = require('../../db.js');
// The draft cache is consulted only when db.isEnabled(); a truthy mock client flips
// that on with no network. Released in the last test.
db.__setMockClient({});

const server = require('../../server.js');
const { loadActivePromptFor, browserOptedIntoDrafts, VALID_AGENTS, __seedDraftForTest } = server;

const PROMPTS_DIR = path.join(__dirname, '..', '..', 'prompts');
const published = (agent) => fs.readFileSync(path.join(PROMPTS_DIR, `${agent}.md`), 'utf8');
const DRAFT = '### CONTRACT DRAFT — NEVER FOR A LEARNER ###';

// ── resolution ───────────────────────────────────────────────────────────────────

test('not opted in: the published file, even with a draft saved', () => {
  __seedDraftForTest('agent_prober', DRAFT);
  try {
    assert.equal(loadActivePromptFor(false, 'agent_prober'), published('agent_prober'));
  } finally { __seedDraftForTest('agent_prober', null); }
  // COUNTER-EXAMPLE: default optedIn to true, or drop the `optedIn &&` guard, and the
  // draft reaches a learner (the 2026-08-03 bug).
});

test('opted in: the draft when saved, the published file when not', () => {
  assert.equal(loadActivePromptFor(true, 'agent_prober'), published('agent_prober'));
  __seedDraftForTest('agent_prober', DRAFT);
  try {
    assert.equal(loadActivePromptFor(true, 'agent_prober'), DRAFT);
  } finally { __seedDraftForTest('agent_prober', null); }
  assert.equal(loadActivePromptFor(true, 'agent_prober'), published('agent_prober'));
});

test('an agent NOT in the registered list never gets a draft, even opted in', () => {
  assert.equal(VALID_AGENTS.has('agent_probe_prose'), false, 'fixture: agent_probe_prose is unregistered');
  __seedDraftForTest('agent_probe_prose', DRAFT);
  try {
    assert.equal(loadActivePromptFor(true, 'agent_probe_prose'), published('agent_probe_prose'));
  } finally { __seedDraftForTest('agent_probe_prose', null); }
  // COUNTER-EXAMPLE: drop the VALID_AGENTS check and any key with a cache entry is served.
});

test('a missing published file throws (ENOENT), it is never silently empty', () => {
  assert.throws(() => loadActivePromptFor(false, 'agent_that_does_not_exist'), (e) => e.code === 'ENOENT');
  // COUNTER-EXAMPLE: resolve prompts relative to the wrong folder (e.g. lib/) and
  // EVERY agent throws here — caught by the tests above, named here.
});

test('slash keys resolve into prompts/demo/', () => {
  assert.equal(
    loadActivePromptFor(false, 'demo/agent1_demo_standalone'),
    fs.readFileSync(path.join(PROMPTS_DIR, 'demo', 'agent1_demo_standalone.md'), 'utf8'),
  );
});

test('the registered agent list, exactly', () => {
  assert.deepEqual([...VALID_AGENTS], [
    'agent1', 'agent2', 'agent3', 'agent4',
    'agent1_returning', 'agent_probe_triage', 'agent3_single_gap',
    'agent_gapfinder', 'agent_pretest', 'agent_lecture',
    'agent_decomposer', 'agent_prober', 'agent_scorer',
    'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
    'demo/agent1_demo_standalone', 'demo/agent2_demo_standalone', 'demo/agent3_demo_standalone',
    'agent5', 'agent_fluency_drill', 'agent_master_architect', 'agent_master_intake',
    'agent_master_decomposer', 'agent_leaf_triage', 'agent3_project',
    'agent_master_architect_mode2',
    'agent_probe_decomposer', 'agent_probe_intake', 'agent_probe_architect',
  ]);
  // COUNTER-EXAMPLE: drop a key and that prompt can no longer be drafted, read, or
  // deleted from the admin panel (the agent_leaf_triage / agent3_project gap).
});

test('the opt-in cookie: only an exact summit_draft_optin=1', () => {
  const r = (cookie) => browserOptedIntoDrafts({ headers: cookie === undefined ? {} : { cookie } });
  assert.equal(r('summit_draft_optin=1'), true);
  assert.equal(r('a=b; summit_draft_optin=1'), true);
  assert.equal(r('summit_draft_optin=1; a=b'), true);
  assert.equal(r(undefined), false);
  assert.equal(r('summit_draft_optin=0'), false);
  assert.equal(r('summit_draft_optin=10'), false);
  assert.equal(r('summit_draft_optin_x=1'), false);
  assert.equal(r('xsummit_draft_optin=1'), false);
});

// ── the draft cache, through the admin routes ────────────────────────────────────

test('admin routes: save, read back, status, resolve, delete one, delete all — one shared cache', async () => {
  const orig = { isEnabled: db.isEnabled, upsertDraft: db.upsertDraft, deleteDraft: db.deleteDraft };
  db.isEnabled = () => true;
  const dbWrites = [];
  db.upsertDraft = async (agent, content) => { dbWrites.push(['upsert', agent, content]); };
  db.deleteDraft = async (agent) => { dbWrites.push(['delete', agent]); };
  const srv = await new Promise((resolve) => { const s = server.app.listen(0, () => resolve(s)); });
  const base = `http://localhost:${srv.address().port}`;
  const call = (method, p, body) => fetch(base + p, {
    method,
    headers: { 'x-admin-password': ADMIN_PW, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    // nothing saved
    assert.equal((await call('GET', '/api/prompt/draft?agent=agent1')).status, 404);
    assert.deepEqual(await (await fetch(`${base}/api/prompt/draft-status`)).json(), { active: false });

    // save two
    assert.equal((await call('POST', '/api/prompt', { agent: 'agent1', prompt: 'D1' })).status, 200);
    assert.equal((await call('POST', '/api/prompt', { agent: 'agent_scorer', prompt: 'DS' })).status, 200);
    assert.deepEqual(dbWrites.slice(0, 2), [['upsert', 'agent1', 'D1'], ['upsert', 'agent_scorer', 'DS']]);

    // read back, status, runtime resolution all see the same cache
    assert.deepEqual(await (await call('GET', '/api/prompt/draft?agent=agent1')).json(), { agent: 'agent1', prompt: 'D1' });
    assert.deepEqual(await (await fetch(`${base}/api/prompt/draft-status`)).json(),
      { active: true, agent1: { active: true }, agent_scorer: { active: true } });
    assert.equal(loadActivePromptFor(true, 'agent1'), 'D1');
    assert.equal(loadActivePromptFor(false, 'agent1'), published('agent1'));

    // an unregistered agent is refused
    assert.equal((await call('POST', '/api/prompt', { agent: 'agent_probe_prose', prompt: 'x' })).status, 400);

    // delete one: the other stays
    assert.equal((await call('DELETE', '/api/prompt/draft?agent=agent1')).status, 200);
    assert.equal((await call('GET', '/api/prompt/draft?agent=agent1')).status, 404);
    assert.equal(loadActivePromptFor(true, 'agent1'), published('agent1'));
    assert.equal(loadActivePromptFor(true, 'agent_scorer'), 'DS');

    // delete all: every registered agent is cleared in the DB and the cache
    assert.equal((await call('DELETE', '/api/prompt/draft?agent=all')).status, 200);
    assert.equal(loadActivePromptFor(true, 'agent_scorer'), published('agent_scorer'));
    assert.deepEqual(await (await fetch(`${base}/api/prompt/draft-status`)).json(), { active: false });
    const deletedAll = dbWrites.filter((w) => w[0] === 'delete').map((w) => w[1]);
    assert.deepEqual(deletedAll.slice(1), [...VALID_AGENTS]);
  } finally {
    Object.assign(db, orig);
    await new Promise((r) => srv.close(r));
  }
  // COUNTER-EXAMPLE: give the admin routes their own copy of the cache (the obvious
  // mistake when the cache moves into a module) and the save succeeds but the
  // runtime keeps serving the published prompt — loadActivePromptFor(true) fails here.
});

// ── post-move: the registry module itself ────────────────────────────────────────
// Added AFTER the move (2026-10-05). These reach functions that had no consumer
// observable from outside server.js before it, so they could not be pinned first.
// The code under them moved verbatim; these keep it that way from here on.

const registry = require('../../lib/prompt-registry.js');

test('server.js re-exports the registry, not a copy', () => {
  assert.equal(server.loadActivePromptFor, registry.loadActivePromptFor);
  assert.equal(server.browserOptedIntoDrafts, registry.browserOptedIntoDrafts);
  assert.equal(server.VALID_AGENTS, registry.VALID_AGENTS);
  assert.equal(server.__seedDraftForTest, registry.__seedDraftForTest);
  // COUNTER-EXAMPLE: leave a second VALID_AGENTS or loader in server.js and the
  // admin routes and the runtime can disagree about which agents exist.
});

test('getDraftPromptForAgent: draft only for an opted-in browser AND a registered agent', () => {
  const optedIn = { headers: { cookie: 'summit_draft_optin=1' } };
  const notOptedIn = { headers: {} };
  registry.setCachedDraft('agent5', DRAFT);
  registry.setCachedDraft('agent_probe_prose', DRAFT);
  try {
    assert.equal(registry.getDraftPromptForAgent(optedIn, 'agent5'), DRAFT);
    assert.equal(registry.getDraftPromptForAgent(notOptedIn, 'agent5'), null);
    assert.equal(registry.getDraftPromptForAgent(optedIn, 'agent_probe_prose'), null);
  } finally {
    registry.setCachedDraft('agent5', null);
    registry.setCachedDraft('agent_probe_prose', null);
  }
  assert.equal(registry.getDraftPromptForAgent(optedIn, 'agent5'), null, 'no draft -> null, caller uses the file');
  // COUNTER-EXAMPLE: drop the browserOptedIntoDrafts check and the second assertion
  // hands a learner the draft.
});

test('rehydrateDraftCache loads every saved draft into the cache the runtime reads', async () => {
  const orig = db.getAllDrafts;
  db.getAllDrafts = async () => [{ agent: 'agent2', content: 'R2' }, { agent: 'agent4', content: 'R4' }];
  try {
    assert.equal(await registry.rehydrateDraftCache(), 2);
    assert.equal(loadActivePromptFor(true, 'agent2'), 'R2');
    assert.equal(loadActivePromptFor(false, 'agent2'), published('agent2'));
  } finally {
    db.getAllDrafts = orig;
    registry.setCachedDraft('agent2', null);
    registry.setCachedDraft('agent4', null);
  }
});

test('the published path is the v1 prompts folder, not lib/prompts', () => {
  assert.equal(registry.livePromptPath('agent1'), path.join(PROMPTS_DIR, 'agent1.md'));
  assert.equal(registry.devPromptPath('agent1'), path.join(PROMPTS_DIR, 'agent1.dev.md'));
});

test('teardown: mock DB client released', () => {
  db.__setMockClient(null);
});
