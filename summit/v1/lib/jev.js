// ==== Jev door — the one place Summit asks TypeSafe's Jev typed questions ====
// PUBLIC API
//   jevAsk(questions, { stage, history, problem, code }, opts?) → Promise<answers>
//     opts.model  — pin a Jev model for this call (the scorer pins jev-1.13.0, #378);
//                   default JEV_MODEL env, else jev-latest
//     opts.knownNames — the learner's own names, replaced with [NAME] before sending
//     opts.record — called once per SUCCESSFUL call with { model, modelReported,
//                   requestId, latencyMs, answers } so a caller can store an auditable
//                   row (#378: "log every answer with request_id, model version, p").
//                   A throwing record() is logged and swallowed — logging never fails a turn.
//     questions: name → { type: 'noul' | 'choice' | 'score', instructions, criteria }
//       (the MODE writes these; this file never knows what a question means)
//     answers: name → { type: 'noul', noul: p } | { type: 'choice', choice, probabilities }
//       | { type: 'score', score }  — every question answered, in its own type, or it throws
//   JevUnavailableError — every failure, with .reason: no_key | timeout | network |
//     http_<status> | bad_shape. No Claude stand-in, ever (ruling #153, #117 pattern).
//   __setJevTransport({ fetch, timeoutMs, retryDelayMs }) — tests only (null clears)
// USED BY: lib/ai-gateway.js re-exports it, so every model-ish call still has one door.
// HIDES: the TypeSafe URL, the key (TYPESAFE_API_KEY, env only), the request body, the
//   timeout and retry, the mock (TEST_MOCK_ANTHROPIC=1), and the answer-shape check.
// =====================================================================
//
// WHAT JEV MAY RECEIVE (ruling #152): stage, chat history, problem and code — copied
// field by field, so a userId / name / email a caller adds never leaves Summit.
//
// THE THREE BORDER QUESTIONS (CLAUDE.md "outside-code borders"):
// 1. If Jev's answer format changes, one place breaks: checkAnswers below, and it
//    throws bad_shape instead of letting a blank judgment through.
// 2. If a request runs twice: Jev only reads, so a repeat costs one more call and
//    nothing else. Rate limits and 5xx get ONE more try; a timeout does not (a second
//    wait doubles the stall on a live turn).
// 3. The tests run against a fake fetch and the mock. Neither can send what the real
//    one might: extra answer fields, a probability outside 0..1 as a string, a slow
//    200, an HTML error page. Ruling #60 wants an opt-in live call; none exists yet.
'use strict';

const { deidentify } = require('./jev-deidentify.js');

const API = process.env.TYPESAFE_API_URL || 'https://api.typesafe.ai/v1/systemone';
const MODEL = process.env.JEV_MODEL || 'jev-latest';
// AUDIT: 5 s is a guess. Play-test 1 measured ~290 ms per decision through the local
// server; a turn waiting longer than this is better failed loud than stalled.
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRY_DELAY_MS = 500;

class JevUnavailableError extends Error {
  constructor(reason, detail) {
    super(`Jev is unavailable (${reason})${detail ? ': ' + detail : ''}`);
    this.name = 'JevUnavailableError';
    this.reason = reason;
  }
}

let transport = null;
function __setJevTransport(t) { transport = t || null; }

// The fields ruling #152 lets out of Summit, and nothing else — each de-identified
// (#392 item 3): emails, account ids, student ids and the learner's names never leave.
// history entries are rebuilt as { role, content } so an id riding on a message stays home.
function stateFor(input, knownNames) {
  const { stage, history, problem, code } = input || {};
  const clean = (s) => deidentify(s, { knownNames });
  return {
    stage,
    history: Array.isArray(history) ? history.map((h) => ({ role: h && h.role, content: clean(h && h.content) })) : history,
    problem: clean(problem),
    code: clean(code),
  };
}

async function jevAsk(questions, input, opts = {}) {
  if (!questions || typeof questions !== 'object' || !Object.keys(questions).length) {
    throw new JevUnavailableError('bad_request', 'no questions');
  }
  const startedAt = Date.now();
  const model = (opts && opts.model) || MODEL;
  const reply = (process.env.TEST_MOCK_ANTHROPIC === '1' && !transport)
    ? { answers: mockAnswers(questions), model: 'mock', request_id: null }
    : await askTypeSafe(questions, stateFor(input, opts && opts.knownNames), model);
  const answers = reply.answers;
  checkAnswers(questions, answers);
  const latencyMs = Date.now() - startedAt;
  console.log(`[jev] ${Object.keys(questions).length} questions in ${latencyMs}ms`);
  if (opts && typeof opts.record === 'function') {
    try {
      // AUDIT: modelReported / requestId are read from fields we have NOT seen the
      // production API send (the one recorded reply, docs/jev/gate-test-move4.json,
      // carries `model` and no id). Absent → null, never a guess. Ruling #60's opt-in
      // live test is what settles their real names.
      opts.record({
        model,
        modelReported: typeof reply.model === 'string' ? reply.model : null,
        requestId: typeof reply.request_id === 'string' ? reply.request_id
          : (typeof reply.id === 'string' ? reply.id : null),
        latencyMs,
        answers,
      });
    } catch (e) {
      console.error(`[jev] record() threw: ${e && e.message}`);
    }
  }
  return answers;
}

async function askTypeSafe(questions, state, model) {
  const key = process.env.TYPESAFE_API_KEY;
  if (!key) throw new JevUnavailableError('no_key');
  const fetchFn = (transport && transport.fetch) || globalThis.fetch;
  const timeoutMs = (transport && transport.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const retryDelayMs = transport && transport.retryDelayMs != null ? transport.retryDelayMs : DEFAULT_RETRY_DELAY_MS;
  const body = JSON.stringify({ model, state, questions });

  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    let res;
    let text;
    try {
      res = await fetchFn(API, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body, signal: ctl.signal });
      text = await res.text();
    } catch (e) {
      // AUDIT: the error message is not carried: it can echo request details.
      throw new JevUnavailableError(ctl.signal.aborted ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
    if (res.ok) {
      try { return JSON.parse(text) || {}; } catch (_) { throw new JevUnavailableError('bad_shape', 'not JSON'); }
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 1) throw new JevUnavailableError('http_' + res.status);
    await new Promise((r) => setTimeout(r, retryDelayMs));
  }
}

// Every question answered, each in its own type (ruling #60's runtime shape check).
function checkAnswers(questions, answers) {
  if (!answers || typeof answers !== 'object') throw new JevUnavailableError('bad_shape', 'no answers');
  const isP = (x) => typeof x === 'number' && x >= 0 && x <= 1;
  for (const [name, q] of Object.entries(questions)) {
    const a = answers[name];
    const ok = a && a.type === q.type && (
      (q.type === 'noul' && isP(a.noul))
      || (q.type === 'choice' && typeof a.choice === 'string')
      || (q.type === 'score' && typeof a.score === 'number'));
    if (!ok) throw new JevUnavailableError('bad_shape', name);
  }
}

// Mock mode: neutral answers in the real shape, so the gate exercises the same check.
function mockAnswers(questions) {
  const out = {};
  for (const [name, q] of Object.entries(questions)) {
    if (q.type === 'noul') out[name] = { type: 'noul', noul: 0.5 };
    else if (q.type === 'choice') {
      const options = Array.isArray(q.criteria) ? q.criteria : Object.keys(q.criteria || {});
      const choice = String(options[options.length - 1] ?? 'other');
      out[name] = { type: 'choice', choice, probabilities: { [choice]: 1 } };
    } else out[name] = { type: 'score', score: 0 };
  }
  return out;
}

module.exports = { jevAsk, JevUnavailableError, __setJevTransport };
