// Project-chat harness: the REAL /api/chat route (server.js), a scripted tutor and a scripted Jev.
//
// WHAT IS REAL: server.js, the whole chat route, the coach (lib/coach/*), the model-stream border
// (lib/model-stream.js reads the fake SDK's byte stream exactly as it reads Anthropic's), the Jev border
// (lib/jev.js with a fake fetch, so its answer-shape check runs).
// WHAT IS FAKE: the Anthropic SDK client (a scripted tutor), Jev's HTTP endpoint (a scripted Jev), and the
// database (an in-memory fake of the handful of db.js calls this route makes).
//
// HONEST LIMITS (outside-code border question 3): a fake tutor only does what a script says. It cannot
// show what the real tutor does with an 80,000-character prompt, and the fake Jev cannot be slow or send
// odd fields unless a script says so. The cloud smoke script (scripts/project-smoke-staging.js) is the
// check against the real ones.
//
// USE: const h = await startHarness({ tutor: [...scripts], jev: fn }); const r = await h.send('my answer'); await h.stop();
//   tutor: one entry per model call, consumed in order. An entry is { text, tool, thinking } or a function.
//          Every call is recorded in h.modelCalls (system prompt, messages, whether tools were offered).
//   jev:   (name, question, ctx) => noul probability, per question; default is "learner built nothing".
'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.SENTRY_ENABLED = '0';
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'harness-key';
process.env.TYPESAFE_API_KEY = 'harness-key';
delete process.env.TEST_MOCK_ANTHROPIC;
delete process.env.PROJECT_COACH_GATE;
delete process.env.PROJECT_COACH_MODE;
delete process.env.PROJECT_COACH_DRIVE;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_KEY;

const path = require('node:path');
const http = require('node:http');
const server = require('../../../server.js');
const db = require('../../../db.js');
const jevMod = require('../../../lib/jev.js');

const USER = 'harness-user';
const SESSION = '11111111-2222-4333-8444-555555555555';
const PROJECT = '99999999-2222-4333-8444-555555555555';

// One principle (u1) with two links the learner must produce.
const MASTER = {
  curriculum: [{ session_index: 1, units: ['u1'] }],
  decomposition: [{
    unit_id: 'u1',
    principle: 'Net income closes into retained earnings',
    scoring_path: [
      { kind: 'derivable', step_key: 's1', element: 'net income', canonical: 'Net income is added to retained earnings at year end.' },
      { kind: 'derivable', step_key: 's2', element: 'dividends', canonical: 'Dividends reduce retained earnings.' },
    ],
  }],
};

// ---- the scripted tutor: an Anthropic SDK client whose stream is what the real SDK's toReadableStream() yields
function sseStream(events) {
  const enc = new TextEncoder();
  return {
    controller: { abort() {} },
    toReadableStream() {
      let i = 0;
      return new ReadableStream({
        pull(ctl) { if (i < events.length) ctl.enqueue(enc.encode(JSON.stringify(events[i++]) + '\n')); else ctl.close(); },
      });
    },
  };
}

function eventsFor({ text = '', tool = null, thinking = '' }) {
  const ev = [{ type: 'message_start', message: { model: 'fake-tutor', usage: { input_tokens: 10, output_tokens: 1 } } }];
  let idx = 0;
  if (thinking) {
    ev.push({ type: 'content_block_start', index: idx, content_block: { type: 'thinking' } },
      { type: 'content_block_delta', index: idx, delta: { type: 'thinking_delta', thinking } },
      { type: 'content_block_stop', index: idx });
    idx++;
  }
  if (text) {
    ev.push({ type: 'content_block_start', index: idx, content_block: { type: 'text' } },
      { type: 'content_block_delta', index: idx, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: idx });
    idx++;
  }
  if (tool) {
    ev.push({ type: 'content_block_start', index: idx, content_block: { type: 'tool_use', id: 'toolu_fake', name: tool.name } },
      { type: 'content_block_delta', index: idx, delta: { type: 'input_json_delta', partial_json: JSON.stringify(tool.input || {}) } },
      { type: 'content_block_stop', index: idx });
  }
  ev.push({ type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 5 } },
    { type: 'message_stop' });
  return ev;
}

// ---- the scripted Jev: a fake fetch that answers each question by name
function jevFetch(jevFn, jevCalls) {
  return async (_url, init) => {
    const body = JSON.parse(init.body);
    jevCalls.push(body);
    const answers = {};
    for (const [name, q] of Object.entries(body.questions)) {
      if (q.type === 'noul') answers[name] = { type: 'noul', noul: jevFn(name, q, body) };
      else if (q.type === 'choice') {
        const opts = Array.isArray(q.criteria) ? q.criteria : Object.keys(q.criteria || {});
        const choice = String(opts[opts.length - 1] ?? 'other');
        answers[name] = { type: 'choice', choice, probabilities: { [choice]: 1 } };
      } else answers[name] = { type: 'score', score: 0 };
    }
    const payload = JSON.stringify({ answers, model: 'fake-jev' });
    return { ok: true, status: 200, text: async () => payload };
  };
}

// ---- the in-memory database: only the calls the loop-phase project route makes
function installDb(state) {
  const orig = {};
  const stub = (name, fn) => { orig[name] = db[name]; db[name] = fn; };
  stub('isEnabled', () => true);
  stub('getSessionMeta', async () => state.meta);
  stub('getProject', async () => ({ id: PROJECT, userId: USER, masterGameplan: MASTER, master_gameplan: MASTER, name: 'Harness project' }));
  stub('getProjectMasterGameplan', async () => MASTER);
  stub('countClosedSessions', async () => 0);
  stub('getLatestProjectCoachTurn', async () => [...state.coachRows].reverse().find((r) => r.state) || null);
  stub('insertProjectCoachTurn', async (r) => { state.coachRows.push(r); return true; });
  stub('recordChatExchange', (a) => { state.exchanges.push(a); return true; });
  stub('setSessionCloseState', async (...a) => { state.closeStates.push(a); return true; });
  stub('recordTokenUsage', async () => true);
  return () => { for (const [k, v] of Object.entries(orig)) db[k] = v; };
}

async function startHarness({ tutor = [], jev = () => 0.05, meta = {}, env = {}, opener = '⟦1/1⟧ Welcome back. Let\'s start with net income: what happens to it at year end?' } = {}) {
  const state = {
    meta: {
      sessionId: SESSION, userId: USER, projectId: PROJECT, phase: 'loop', gameplan: null, isBypassSession: true,
      accessMode: 'bypass', pendingClose: null, bypassProjectCurriculum: false, ...meta,
    },
    coachRows: [], exchanges: [], closeStates: [],
  };
  const modelCalls = [];
  const jevCalls = [];
  const queue = tutor.slice();
  const prevEnv = {};
  for (const [k, v] of Object.entries(env)) { prevEnv[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }

  const restoreDb = installDb(state);
  server.__setProjectA3Prompt(() => 'HARNESS PROJECT TUTOR PROMPT');
  server.__setMockAnthropicClient({
    messages: {
      async create(params) {
        modelCalls.push({ system: JSON.stringify(params.system), messages: params.messages, tools: params.tools || null, params });
        const next = queue.shift();
        if (!next) throw new Error('harness: the tutor script ran out (the route made one more model call than scripted)');
        const spec = typeof next === 'function' ? next(params) : next;
        return sseStream(eventsFor(spec));
      },
    },
  });
  jevMod.__setJevTransport({ fetch: jevFetch(jev, jevCalls), timeoutMs: 2000, retryDelayMs: 1 });

  const httpServer = http.createServer(server.app);
  await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${httpServer.address().port}`;
  const history = [{ role: 'user', content: 'Ready to start.' }, { role: 'assistant', content: opener }];

  // send(learnerText) -> { status, tokens, text, done, events, raw }
  async function send(learnerText) {
    history.push({ role: 'user', content: learnerText });
    const res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Test-User-Id': USER },
      body: JSON.stringify({ messages: history, sessionId: SESSION, consent: false, projectId: PROJECT }),
    });
    const raw = await res.text();
    const events = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('data: ')) { try { events.push(JSON.parse(line.slice(6))); } catch (_) { /* ping */ } }
    }
    const tokens = events.filter((e) => e.type === 'token').map((e) => e.content);
    const done = events.find((e) => e.type === 'done') || null;
    const errorEvent = events.find((e) => e.type === 'error') || null;
    const out = { status: res.status, tokens, text: tokens.join(''), done, error: errorEvent, events, raw };
    // The learner's screen keeps what was shown; the next send carries it as the assistant turn.
    if (res.status === 200 && out.text) history.push({ role: 'assistant', content: done && typeof done.fullResponse === 'string' ? done.fullResponse : out.text });
    else if (res.status === 200) history.push({ role: 'assistant', content: '(blank)' });
    return out;
  }

  async function stop() {
    await new Promise((r) => httpServer.close(r));
    restoreDb();
    server.__setMockAnthropicClient(null);
    server.__setProjectA3Prompt(null);
    jevMod.__setJevTransport(null);
    for (const [k, v] of Object.entries(prevEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }

  return { send, stop, state, modelCalls, jevCalls, history, MASTER };
}

module.exports = { startHarness, MASTER, SESSION, USER, PROJECT, eventsFor };
