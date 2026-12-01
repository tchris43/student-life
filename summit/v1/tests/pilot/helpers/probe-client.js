// A probe taken over HTTP, the way probe.html takes it, for a persona agent.
//
// WHY THIS EXISTS. The persona tools (tools/persona-mcp) let an agent sit the probe as
// a student without a browser. Every call here is one the probe page itself makes,
// with the same body, against a deployed Summit (staging). NO NEW ROUTE: if a step
// can't be done through the page's own routes, it doesn't belong here.
//
//   start   POST /api/probe/v2/start  {materialId, mode}     -> sessionId
//           POST /api/chat            {sessionId, messages}  'Begin.' opener -> first question
//   answer  POST /api/chat            history + the answer   -> the tutor's reply
//   finish  POST /api/probe/v2/finish {sessionId}            -> scoring, or the closing problem
//           POST /api/probe/v2/transfer {sessionId, answer}  -> the closing answer, then scoring
//   result  GET  /api/probe/v2/:id/result                    -> ready | incomplete | results_delayed
//
// The account is made by accounts.js createReadyAccount (Supabase admin + the app's own
// /api/me/* calls, exactly as signup leaves it) and signed in with a real token.
//
// AUDIT: the chat history lives in THIS object, as it does in the page. A persona
// process that restarts mid-probe loses it; the page rebuilds it from /transcript with
// buildResumeMessages, and this client does not. Resume is not a persona tool yet.
// AUDIT: like the page, no turnId is sent, so a retried answer can land twice.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createReadyAccount, signInToken } = require('./accounts');
const { buildResumeMessages } = require('../../../public/probe-resume-messages');

// AUDIT: same hard stop as world.js — a persona never touches production.
const PRODUCTION_HOSTS = ['summitproficiency.com'];

// The page's own tag filter, read out of probe.html so the two cannot drift: the
// persona sees exactly what a student's screen shows (no <mark> or [Probe …] tags).
function loadStripProbeTags() {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'public', 'probe.html'), 'utf8');
  const m = html.match(/function stripProbeTags\(text\) \{[\s\S]*?\r?\n    \}\r?\n/);
  if (!m) throw new Error('could not find stripProbeTags in public/probe.html — did it move?');
  return new Function(`${m[0]}; return stripProbeTags;`)();
}
const stripProbeTags = loadStripProbeTags();

/** Read the page's SSE stream the way probe.html's streamTurn does. */
async function readStream(res) {
  const out = { text: '', events: [] };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parts = buf.split('\n\n');
    buf = parts.pop();
    for (const p of parts) {
      const line = p.replace(/^data: /, '').trim();
      if (!line) continue;
      let evt; try { evt = JSON.parse(line); } catch (e) { continue; }
      if (evt.type === 'token') out.text += evt.content;
      else out.events.push(evt);
    }
  }
  return out;
}

class ProbeClient {
  /** @param {{ baseUrl: string, materialId: string, emailTemplate?: string }} opts */
  constructor({ baseUrl, materialId, emailTemplate }) {
    if (!baseUrl || !materialId) throw new Error('ProbeClient needs baseUrl and materialId');
    if (PRODUCTION_HOSTS.some((h) => baseUrl.includes(h))) throw new Error('Refusing to run a persona against production.');
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.materialId = materialId;
    this.emailTemplate = emailTemplate || 'summit-pilot+{tag}@example.com';
    this.creds = null;
    this.token = null;
    this.sessionId = null;
    this.messages = [];   // raw history, tags and all — what /api/chat expects back
  }

  /** A fresh staging student, as signup leaves one: terms + consent on file. */
  async signUp() {
    const tag = `persona-${crypto.randomBytes(4).toString('hex')}`;
    const email = this.emailTemplate.replace('{tag}', tag);
    const password = crypto.randomBytes(12).toString('base64url');
    this.creds = await createReadyAccount(this.baseUrl, { email, password });
    this.token = await signInToken(this.creds);
    return { email, userId: this.creds.userId };
  }

  async call(route, { method = 'POST', body } = {}) {
    const send = () => fetch(`${this.baseUrl}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    let res = await send();
    // Tokens last an hour; a long persona run outlives one. Sign in again once.
    if (res.status === 401 && this.creds) {
      this.token = await signInToken(this.creds);
      res = await send();
    }
    return res;
  }

  async json(res) {
    const body = await res.json().catch(() => ({}));
    return { status: res.status, ...body };
  }

  /** Chat turn with the current history. Returns what the student's screen shows. */
  async turn() {
    const res = await this.call('/api/chat', { body: { sessionId: this.sessionId, messages: this.messages, probeMode: null, testerName: this.name } });
    if (!res.ok) return { ok: false, ...(await this.json(res)) };
    const { text, events } = await readStream(res);
    if (text) this.messages.push({ role: 'assistant', content: text });
    const transfer = events.find((e) => e.type === 'transfer_problem');
    const scoring = events.some((e) => e.type === 'phase_transition' && e.to === 'scoring');
    const error = events.find((e) => e.type === 'error');
    return {
      ok: !error,
      shown: stripProbeTags(text),
      ...(transfer ? { closingProblem: transfer.problem } : {}),
      ...(scoring ? { probeEnded: true } : {}),
      ...(error ? { error: error.code || error.error || error.message || 'error' } : {}),
    };
  }

  /** Sign up, start the probe, and return its first question. */
  async start(name) {
    if (!this.token) await this.signUp();
    this.name = name;
    const res = await this.call('/api/probe/v2/start', { body: { materialId: this.materialId, mode: null } });
    const j = await this.json(res);
    if (res.status !== 200 || !j.sessionId) return { ok: false, ...j };
    // A new scan starts a new history; carrying the last one's turns into it is what
    // made a second start 400 (message_sequence_invalid) on the first persona run.
    this.sessionId = j.sessionId;
    this.messages = [];
    this.pendingClosingProblem = false;
    if (j.resumed) return { ok: false, error: 'resumed_session_not_supported', sessionId: j.sessionId };
    this.messages.push({ role: 'user', content: 'Begin.' });   // the page's hidden opener
    // The coding review also shows the problem above the first question (spec): the persona sees it too.
    this.spec = typeof j.spec === 'string' ? j.spec : null;
    return { sessionId: this.sessionId, disclosure: j.disclosure || null, ...(this.spec ? { spec: this.spec } : {}), ...(await this.turn()) };
  }

  async answer(text) {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    if (this.pendingClosingProblem) return this.answerClosingProblem(text);
    this.messages.push({ role: 'user', content: text });
    const r = await this.turn();
    // Refused turn (409, 429…): take the answer back off the history, or the next
    // send carries two student turns in a row and /api/chat 400s it.
    if (!r.shown && r.ok === false) this.messages.pop();
    if (r.closingProblem) this.pendingClosingProblem = true;
    return r;
  }

  /** The Finish button. May hand back a closing problem to answer before scoring. */
  async finish() {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    const j = await this.json(await this.call('/api/probe/v2/finish', { body: { sessionId: this.sessionId } }));
    if (j.status === 'transfer' && j.problem) this.pendingClosingProblem = true;
    return j.problem ? { ...j, closingProblem: j.problem } : j;
  }

  /** The closing problem's ONE unaided answer. No reply by design; scoring follows. */
  async answerClosingProblem(text) {
    const j = await this.json(await this.call('/api/probe/v2/transfer', { body: { sessionId: this.sessionId, answer: text } }));
    this.pendingClosingProblem = false;
    return j;
  }

  /**
   * The browser's reload button on an open probe (?sessionId in the url): the page asks
   * /result, then rebuilds its history from /transcript with buildResumeMessages and
   * shows the replayed turns WITHOUT calling the model (probe.html enterResumedSession).
   */
  async refresh() {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    const result = await this.json(await this.call(`/api/probe/v2/${encodeURIComponent(this.sessionId)}/result`, { method: 'GET' }));
    const tr = await this.call(`/api/probe/v2/${encodeURIComponent(this.sessionId)}/transcript`, { method: 'GET' });
    if (!tr.ok) return { ok: false, error: 'transcript_read_failed', status: tr.status, shown: '(Could not load your previous answers. Please refresh the page to pick up where you left off — your work is saved.)' };
    const j = await tr.json();
    const prior = (j.turns || []).filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string' && t.content.trim());
    this.messages = buildResumeMessages(prior);
    const transferProblem = (result.status === 'in_progress' && result.transferPending && result.transferProblem) || null;
    if (transferProblem) this.pendingClosingProblem = true;
    const lastTutor = [...prior].reverse().find((t) => t.role === 'assistant');
    return {
      resultStatus: result.status,
      replayedTurns: prior.length,
      lastShownOnScreen: lastTutor ? stripProbeTags(lastTutor.content) : null,
      ...(transferProblem ? { closingProblem: transferProblem } : {}),
    };
  }

  /** What the report screen polls. Also revives scoring that stalled. */
  async result() {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    return this.json(await this.call(`/api/probe/v2/${encodeURIComponent(this.sessionId)}/result`, { method: 'GET' }));
  }
}

module.exports = { ProbeClient, stripProbeTags, readStream };
