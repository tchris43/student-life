// Tests for the Card Mode runtime (lib/fluency-cards.js). In-process, mock
// deps.db + fake callModelWithTool + fake req/res — proves the WIRING only;
// the judge's actual judgment quality is the eval's job
// (tests/eval_fluency_card_judge.js), per the plan's honest floor.
//
// Run: node --test tests/unit/fluency-cards.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  handleCardDeck, handleCardSubmit, buildCardDeck, parseJudgeResponse, JUDGE_TOOL, buildJudgeMessages,
} = require('../../lib/fluency-cards.js');

const FLAG = 'FLUENCY_ENCODING_ENABLED';
let saved;
test.beforeEach(() => { saved = process.env[FLAG]; process.env[FLAG] = '1'; });
test.afterEach(() => { if (saved === undefined) delete process.env[FLAG]; else process.env[FLAG] = saved; });

function fakeRes() {
  return {
    statusCode: null, jsonBody: null,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.jsonBody = o; return this; },
  };
}

const P = { projectId: 'proj-1' };
const NOW = Date.now();

// Two built leaves (traces) + one never-built canonical leaf. n1 has a fresh
// pass rep (retained, not automatic → due); n2 has no reps (UNKNOWN → due);
// n3 has NO trace → not drillable, must never surface as a card.
function mockDb({ repThrows = false } = {}) {
  const calls = [];
  return {
    calls,
    async getProject(userId, pid) { return userId === 'u' ? { id: pid } : null; },
    async getSessionMeta() { return { userId: 'u' }; },
    async listFluencyNodes() {
      return [
        { id: 'n1', nodeKey: 'k1', label: 'Marking the cell', type: 'leaf', canonicalText: 'Mark the current cell in the grid, not a local copy.', parentNodeKey: 'u1' },
        { id: 'n2', nodeKey: 'k2', label: 'Base cases', type: 'leaf', canonicalText: 'Wall/visited return False; E returns True.', parentNodeKey: 'u1' },
        { id: 'n3', nodeKey: 'k3', label: 'Unbuilt thing', type: 'leaf', canonicalText: 'never met', parentNodeKey: 'u1' },
      ];
    },
    async getFluencyRepsByNodeIds() {
      return [{ node_id: 'n1', assistance_level: 'none', outcome: 'pass', created_at: NOW }];
    },
    async getFluencySpeedItemsByNodeIds() { return []; },
    async getFluencyTracesByNodeIds(ids) {
      const out = {};
      if (ids.includes('n1')) out.n1 = { verbatimSnippet: 'spot is local so it never lands', reasoningTrace: null };
      if (ids.includes('n2')) out.n2 = { verbatimSnippet: 'walls and dots are both false', reasoningTrace: null };
      return out;
    },
    async appendFluencyRep(arg) {
      if (repThrows) throw new Error('db down');
      calls.push({ name: 'appendFluencyRep', arg });
      return { repId: 'r1' };
    },
  };
}

function judgeReturning(input) {
  return async (system, messages, tool) => ({
    content: [{ type: 'tool_use', id: 't1', name: tool.name, input }],
  });
}

// ---------- deck ----------

test('deck: auth/scope/entitlement gates at the head', async () => {
  const deps = { db: mockDb() };
  let res = fakeRes();
  await handleCardDeck({ user_id: null, body: { scope: P } }, res, deps);
  assert.equal(res.statusCode, 401);

  res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { scope: { projectId: 'p', sessionId: 's' } } }, res, deps);
  assert.equal(res.statusCode, 400);

  process.env[FLAG] = '0';
  res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { scope: P } }, res, deps);
  assert.equal(res.statusCode, 402);
  process.env[FLAG] = '1';

  res = fakeRes();
  await handleCardDeck({ user_id: 'intruder', body: { scope: P } }, res, deps);
  assert.equal(res.statusCode, 403);
});

test('deck: due drillable cards only, NO canonical text leaked (anti-cheat)', async () => {
  const res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { scope: P } }, res, { db: mockDb() });
  assert.equal(res.jsonBody.total, res.jsonBody.cards.length);
  const keys = res.jsonBody.cards.map((c) => c.node_key);
  assert.ok(keys.includes('k1') && keys.includes('k2'));
  // COUNTER-EXAMPLE: include n3 in the deck and this fails — cold-quizzing a
  // never-built canonical node is the #124 inversion.
  assert.ok(!keys.includes('k3'), 'unbuilt node must not surface');
  for (const card of res.jsonBody.cards) {
    assert.equal(card.canonicalText, undefined);
    assert.ok(!JSON.stringify(card).includes('Mark the current cell'), 'answer must never leave the server');
  }
});

test('deck: UNKNOWN-retention (never drilled) built node sorts before retained node', async () => {
  const res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { scope: P } }, res, { db: mockDb() });
  // queue order: UNKNOWN bucket (n2, never drilled) < NOT_AUTOMATIC (n1)
  assert.deepEqual(res.jsonBody.cards.map((c) => c.node_key), ['k2', 'k1']);
});

test('deck: empty scope → empty deck, not an error', async () => {
  const db = mockDb();
  db.listFluencyNodes = async () => [];
  const res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { scope: P } }, res, { db });
  assert.equal(res.statusCode, null); // json() without status = 200 path
  assert.deepEqual(res.jsonBody, { cards: [], total: 0 });
});

// ---------- deck: ALL mode (the dashboard button — one combined deck) ----------

// Two scopes: a project (n1 built+due) and a standalone session (s1 built,
// never drilled → UNKNOWN bucket → sorts FIRST globally).
function mockDbAll() {
  const base = mockDb();
  base.listFluencyScopesForUser = async (userId) => {
    if (userId !== 'u') return [];
    return [
      {
        scopeId: 'proj-1',
        scopeType: 'project',
        nodes: [{ id: 'n1', nodeKey: 'k1', label: 'Marking the cell', type: 'leaf', canonicalText: 'x', parentNodeKey: 'u1' }],
      },
      {
        scopeId: 'sess-9',
        scopeType: 'session',
        nodes: [{ id: 's1', nodeKey: 'j1', label: 'Other domain thing', type: 'leaf', canonicalText: 'y', parentNodeKey: 'v1' }],
      },
    ];
  };
  base.getFluencyTracesByNodeIds = async (ids) => {
    const out = {};
    if (ids.includes('n1')) out.n1 = { verbatimSnippet: 'a', reasoningTrace: null };
    if (ids.includes('s1')) out.s1 = { verbatimSnippet: 'b', reasoningTrace: null };
    return out;
  };
  return base;
}

test('deck ALL: one combined deck, global priority order, each card carries ITS scope', async () => {
  const res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { all: true } }, res, { db: mockDbAll() });
  // COUNTER-EXAMPLE: build per-scope decks and concat by scope and this fails —
  // the never-drilled session node (UNKNOWN) must outrank the retained project node.
  assert.deepEqual(res.jsonBody.cards.map((c) => c.node_key), ['j1', 'k1']);
  assert.deepEqual(res.jsonBody.cards[0].scope, { sessionId: 'sess-9' });
  assert.deepEqual(res.jsonBody.cards[1].scope, { projectId: 'proj-1' });
});

test('deck ALL: gates — 401 unauthenticated, 402 flag off; no scope needed', async () => {
  let res = fakeRes();
  await handleCardDeck({ user_id: null, body: { all: true } }, res, { db: mockDbAll() });
  assert.equal(res.statusCode, 401);
  process.env[FLAG] = '0';
  res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { all: true } }, res, { db: mockDbAll() });
  assert.equal(res.statusCode, 402);
  process.env[FLAG] = '1';
});

test('deck ALL: user with no scopes → empty deck, not an error', async () => {
  const db = mockDbAll();
  db.listFluencyScopesForUser = async () => [];
  const res = fakeRes();
  await handleCardDeck({ user_id: 'u', body: { all: true } }, res, { db });
  assert.deepEqual(res.jsonBody, { cards: [], total: 0 });
});

// ---------- submit: verdicts + rep logging ----------

test('submit: pass round 1 → verdict pass, rep (pass, none), no answer leaked', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'mark maze[r][c], not the local var' } },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'pass' }) },
  );
  assert.deepEqual(res.jsonBody, { verdict: 'pass' });
  assert.equal(db.calls.length, 1);
  assert.deepEqual(db.calls[0].arg, { nodeId: 'n1', assistanceLevel: 'none', outcome: 'pass' });
});

test('submit: fail → real_answer is the server-held ground truth + rep (fail, none)', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'no idea' } },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'fail' }) },
  );
  assert.equal(res.jsonBody.verdict, 'fail');
  assert.equal(res.jsonBody.real_answer, 'Mark the current cell in the grid, not a local copy.');
  assert.deepEqual(db.calls[0].arg, { nodeId: 'n1', assistanceLevel: 'none', outcome: 'fail' });
});

test('submit: pushback round 1 → pushback_text through, NO rep logged yet', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'you mark it' } },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'pushback', pushback_text: 'Mark WHAT, exactly?' }) },
  );
  assert.deepEqual(res.jsonBody, { verdict: 'pushback', pushback_text: 'Mark WHAT, exactly?' });
  assert.equal(db.calls.length, 0, 'rep lands on the resolving round, not the pushback');
});

test('submit: pass on round 2 (after pushback) → weak pass (assistance conceptual)', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    {
      user_id: 'u',
      body: {
        scope: P, node_key: 'k1', answer: 'maze[r][c] = "." — the grid, not the local',
        first_answer: 'you mark it', pushback_text: 'Mark WHAT, exactly?',
      },
    },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'pass' }) },
  );
  assert.deepEqual(res.jsonBody, { verdict: 'pass' });
  assert.deepEqual(db.calls[0].arg, { nodeId: 'n1', assistanceLevel: 'conceptual', outcome: 'pass' });
});

test('submit: judge tries a SECOND pushback on round 2 → coerced to fail + real answer', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    {
      user_id: 'u',
      body: {
        scope: P, node_key: 'k1', answer: 'still vague',
        first_answer: 'you mark it', pushback_text: 'Mark WHAT, exactly?',
      },
    },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'pushback', pushback_text: 'again?' }) },
  );
  // COUNTER-EXAMPLE: let round-2 pushback through and this fails — the second
  // submit MUST resolve (Taylor's ruling #5).
  assert.equal(res.jsonBody.verdict, 'fail');
  assert.equal(res.jsonBody.real_answer, 'Mark the current cell in the grid, not a local copy.');
  assert.deepEqual(db.calls[0].arg, { nodeId: 'n1', assistanceLevel: 'none', outcome: 'fail' });
});

test('submit: pushback with EMPTY question text → coerced to fail (unusable pushback)', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'x' } },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'pushback', pushback_text: '  ' }) },
  );
  assert.equal(res.jsonBody.verdict, 'fail');
});

// ---------- submit: failure modes ----------

test('submit: unknown node_key → 400 unknown_node (ignored nodes resolve here too)', async () => {
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'nope', answer: 'x' } },
    res, { db: mockDb(), callModelWithTool: judgeReturning({ verdict: 'pass' }) },
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.jsonBody.error, 'unknown_node');
});

test('submit: judge call throws → 502 judge_failed, NO rep logged', async () => {
  const db = mockDb();
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'x' } },
    res, { db, callModelWithTool: async () => { throw new Error('api down'); } },
  );
  assert.equal(res.statusCode, 502);
  assert.equal(db.calls.length, 0, 'a failed judge must not write a rep');
});

test('submit: judge returns no tool_use → 502 judge_failed', async () => {
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'x' } },
    res, { db: mockDb(), callModelWithTool: async () => ({ content: [{ type: 'text', text: 'prose' }] }) },
  );
  assert.equal(res.statusCode, 502);
});

test('submit: rep-write failure is fail-soft — verdict still renders', async () => {
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: 'right answer' } },
    res, { db: mockDb({ repThrows: true }), callModelWithTool: judgeReturning({ verdict: 'pass' }) },
  );
  assert.deepEqual(res.jsonBody, { verdict: 'pass' });
});

test('submit: no ground truth anywhere → 409 not_judgeable', async () => {
  const db = mockDb();
  db.listFluencyNodes = async () => [
    { id: 'n9', nodeKey: 'k9', label: 'Ghost', type: 'leaf', canonicalText: null, parentNodeKey: 'u1' },
  ];
  db.getFluencyTracesByNodeIds = async () => ({});
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k9', answer: 'x' } },
    res, { db, callModelWithTool: judgeReturning({ verdict: 'pass' }) },
  );
  assert.equal(res.statusCode, 409);
});

test('submit: empty answer / bad scope → 400 before any read', async () => {
  const res = fakeRes();
  await handleCardSubmit(
    { user_id: 'u', body: { scope: P, node_key: 'k1', answer: '   ' } },
    res, { db: mockDb(), callModelWithTool: judgeReturning({ verdict: 'pass' }) },
  );
  assert.equal(res.statusCode, 400);
});

// ---------- tool shape ----------

test('JUDGE_TOOL schema is flat: no top-level allOf, no nested objects', () => {
  assert.equal(JUDGE_TOOL.input_schema.allOf, undefined);
  for (const prop of Object.values(JUDGE_TOOL.input_schema.properties)) {
    assert.notEqual(prop.type, 'object');
  }
  assert.deepEqual(JUDGE_TOOL.input_schema.properties.verdict.enum, ['pass', 'fail', 'pushback']);
});

test('parseJudgeResponse: missing/garbled input → null (drives the 502 path)', () => {
  assert.equal(parseJudgeResponse({ content: [] }), null);
  assert.equal(parseJudgeResponse({ content: [{ type: 'tool_use', name: 'judge_card', input: {} }] }), null);
  assert.equal(parseJudgeResponse(null), null);
});

// =================================================================
// #268 — the card judge reads the AUTHORED kind, never re-infers it
// =================================================================
// #249's principle: decide recall-vs-conceptual ONCE, at decompose time. The card
// judge was doing the opposite — inferring it from the label and the ground truth on
// every card while the authored mark sat unused — and the deck payload dropped `kind`
// before it reached the UI, so the client could not render a recall card differently.

test('#268: the deck payload carries the authored kind to the UI', () => {
  const nodes = [
    { id: 1, nodeKey: 'n.recall', parentNodeKey: 't1', type: 'leaf', label: 'Nisroch', kind: 'recall', canonicalText: 'a temple' },
    { id: 2, nodeKey: 'n.concept', parentNodeKey: 't1', type: 'leaf', label: 'why it fits', kind: 'conceptual', canonicalText: 'because' },
    { id: 3, nodeKey: 'n.legacy', parentNodeKey: 't1', type: 'leaf', label: 'legacy', kind: null, canonicalText: 'old' },
  ];
  const traces = { 1: { reasoningTrace: 'built' }, 2: { reasoningTrace: 'built' }, 3: { reasoningTrace: 'built' } };
  const deck = buildCardDeck(nodes, traces, {}, {}, Date.now());
  const byKey = Object.fromEntries(deck.map((c) => [c.node_key, c]));
  assert.equal(byKey['n.recall'].kind, 'recall');
  assert.equal(byKey['n.concept'].kind, 'conceptual');
  // An unmarked leaf takes the safe default rather than null/undefined reaching the UI.
  assert.equal(byKey['n.legacy'].kind, 'conceptual');
  // CE: fails if `kind` is dropped from the payload again — the client then cannot tell
  // a bare fact from a built meaning, which is the pre-#268 state.
});

test('#268: a branch never reports recall — conceptual by definition', () => {
  const nodes = [{ id: 1, nodeKey: 't1', parentNodeKey: null, type: 'trunk', label: 'Trunk', kind: 'recall', canonicalText: 'k' }];
  const deck = buildCardDeck(nodes, { 1: { reasoningTrace: 'built' } }, {}, {}, Date.now());
  assert.equal(deck[0].kind, 'conceptual');
});

test('#268: the judge is TOLD the kind rather than inferring it', () => {
  const msgs = buildJudgeMessages({
    label: 'Nisroch', groundTruth: 'the temple of his god', answer: 'a temple',
    pushbackAllowed: true, kind: 'recall',
  });
  const text = JSON.stringify(msgs);
  assert.match(text, /CARD KIND \(authored, do NOT second-guess\): recall/);
  // CE: fails if the kind stops reaching the message — the judge would go back to
  // deriving it from the label, which is what #249 forbids and #268 removes.
});

test('#268: an absent kind resolves to conceptual in the judge message', () => {
  const msgs = buildJudgeMessages({
    label: 'why it fits', groundTruth: 'because the boast names the fall', answer: 'dunno',
    pushbackAllowed: true,
  });
  assert.match(JSON.stringify(msgs), /CARD KIND \(authored, do NOT second-guess\): conceptual/);
});
