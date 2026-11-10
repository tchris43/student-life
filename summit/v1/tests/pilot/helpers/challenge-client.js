// A challenge-mode interview taken over HTTP, the way challenge.html takes it, for a
// persona agent. Sibling of probe-client.js (Gap-Finder); same account + token
// plumbing, different page.
//
// Every call is one challenge.html itself makes, with the same body. NO NEW ROUTE.
//
//   pick     POST /api/challenge/problems {audience:'self', difficulty, focus} -> materialId
//            GET  /api/probe/v2/material/:id/status   (poll until published / failed)
//   start    POST /api/probe/v2/start {materialId}     -> sessionId, opening
//            GET  /api/challenge/sessions/:id/problem  -> the problem panel
//   answer   POST /api/chat {sessionId, messages, editor, turnId}
//   finish   POST /api/probe/v2/finish {sessionId, editor}
//   result   GET  /api/probe/v2/:id/result             -> ready (review) | incomplete | results_delayed
//
// The history ("convo") starts with the engine's opening line as an ASSISTANT turn,
// no hidden 'Begin.' — that is what challenge.html sends, unlike probe.html.
//
// AUDIT: self-serve generation is PAID (the generator + verifier run on Summit's key)
// and capped per account per day (challengeMaterial.DAILY_LIMIT). One persona process
// = one fresh account, so the cap is never the thing that stops a run.
// AUDIT: refresh mirrors challenge.html's boot on ?sessionId: a finished or scoring
// interview goes to the review; otherwise the transcript is replayed AS-IS into the
// history (challenge.html does not use buildResumeMessages). If the page changes its
// resume path, change this with it.

const crypto = require('crypto');
const { ProbeClient } = require('./probe-client');

const POLL_MS = 4000;
const POLL_TRIES = 90;   // the page's own limits (waitForProblem, showReview)
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

class ChallengeClient extends ProbeClient {
  constructor(opts) {
    // materialId is optional here: without one, start() picks a fresh self-serve problem.
    super({ ...opts, materialId: opts.materialId || 'pending-self-serve' });
    if (!opts.materialId) this.materialId = null;
    this.editor = '';           // the code box; persists across turns like the page's textarea
    this.pendingTurn = null;    // the page's duplicate-send guard (#158)
  }

  /** The "pick a problem" screen: generate a self-serve problem and wait until it is published. */
  async pick({ difficulty = 'Medium', focus = '' } = {}) {
    if (!this.token) await this.signUp();
    const res = await this.call('/api/challenge/problems', { body: { audience: 'self', difficulty, focus } });
    const b = await this.json(res);
    if (res.status !== 202 && res.status !== 200) return { ok: false, ...b };
    this.materialId = b.materialId;
    for (let i = 0; i < POLL_TRIES; i++) {
      const st = await this.json(await this.call(`/api/probe/v2/material/${encodeURIComponent(this.materialId)}/status`, { method: 'GET' }));
      if (st.status === 'published') return { ok: true, materialId: this.materialId };
      if (st.status === 'failed') return { ok: false, shown: "Summit couldn't write a problem whose solution checked out. Go back and try again." };
      await wait(POLL_MS);
    }
    return { ok: false, shown: 'This is taking longer than usual. Reload the page to check again.' };
  }

  async loadProblem() {
    const pr = await this.call(`/api/challenge/sessions/${encodeURIComponent(this.sessionId)}/problem`, { method: 'GET' });
    return pr.ok ? pr.json() : { error: `problem_read_${pr.status}` };
  }

  /** Start button. Picks a problem first if none was given. */
  async start(name, pickOpts) {
    if (!this.token) await this.signUp();
    this.name = name;
    if (!this.materialId) {
      const p = await this.pick(pickOpts);
      if (!p.ok) return p;
    }
    const res = await this.call('/api/probe/v2/start', { body: { materialId: this.materialId } });
    const j = await this.json(res);
    if (res.status === 403 && j.error === 'agreements_required') return { ok: false, shown: 'Accept the terms and research choices first, then come back.' };
    if (!res.ok || !j.sessionId) return { ok: false, shown: res.status === 404 ? 'This interview is not available.' : 'Could not start. Try again.', ...j };
    this.sessionId = j.sessionId;
    this.messages = [];
    if (j.resumed) return { sessionId: this.sessionId, ...(await this.refresh()) };
    const problem = await this.loadProblem();
    if (j.opening) this.messages.push({ role: 'assistant', content: j.opening });
    return { ok: true, sessionId: this.sessionId, disclosure: j.disclosure || null, problem, shown: j.opening || '' };
  }

  /** Send. `code`, when given, replaces what is in the code box first. */
  async answer(text, code) {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    if (typeof code === 'string') this.editor = code;
    const turnId = this.pendingTurn && this.pendingTurn.text === text ? this.pendingTurn.id : crypto.randomUUID();
    this.messages.push({ role: 'user', content: text });
    let reply = ''; let failed = null; let toScoring = false;
    try {
      const res = await this.call('/api/chat', { body: { sessionId: this.sessionId, messages: this.messages, editor: this.editor, turnId } });
      if (res.status === 409) {
        const eb = await this.json(res);
        if (eb.error === 'duplicate_turn') { this.messages.pop(); return { ok: false, shown: '(page reloads)', ...(await this.refresh()) }; }
        failed = 'This interview has ended.';
      } else if (!res.ok) {
        failed = 'That message did not go through.';
      } else {
        const { readStream } = require('./probe-client');
        const { text: t, events } = await readStream(res);
        reply = t;
        const err = events.find((e) => e.type === 'error');
        if (err) failed = err.error === 'jev_unavailable' ? 'The interviewer is unavailable right now. Send your message again in a moment.' : 'That message did not go through. Send it again.';
        toScoring = events.some((e) => e.type === 'phase_transition' && e.to === 'scoring');
      }
    } catch (e) { failed = 'Connection lost. Send your message again.'; }
    if (failed || !reply) {
      this.messages.pop();
      this.pendingTurn = { text, id: turnId };
      return { ok: false, shown: failed || 'No reply. Send it again.' };
    }
    this.messages.push({ role: 'assistant', content: reply });
    this.pendingTurn = null;
    return { ok: true, shown: reply, ...(toScoring ? { probeEnded: true } : {}) };
  }

  /** End interview button (after the confirm). */
  async finish(code) {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    if (typeof code === 'string') this.editor = code;
    const b = await this.json(await this.call('/api/probe/v2/finish', { body: { sessionId: this.sessionId, editor: this.editor } }));
    if (b.reason === 'incomplete') return { ...b, shown: 'Too short to review. Send at least three messages before ending, so there is something to review.' };
    return b;
  }

  /** Reload with ?sessionId — challenge.html's boot. */
  async refresh() {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    const problem = await this.loadProblem();
    const rb = await this.json(await this.call(`/api/probe/v2/${encodeURIComponent(this.sessionId)}/result`, { method: 'GET' }));
    if (rb.status === 'ready' || (rb.status === 'in_progress' && rb.phase === 'probe_v2_scoring')) {
      return { resultStatus: rb.status, screen: 'review', problem };
    }
    const tb = await this.json(await this.call(`/api/probe/v2/${encodeURIComponent(this.sessionId)}/transcript`, { method: 'GET' }));
    this.messages = (tb.turns || []).map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.content != null ? t.content : t.text }));
    const last = [...this.messages].reverse().find((m) => m.role === 'assistant');
    // AUDIT: nothing in challenge.html saves the code box, so a reload loses it unless the
    // browser's own form restore brings it back (not guaranteed). Model the worst case.
    this.editor = '';
    return { resultStatus: rb.status, screen: 'interview', replayedTurns: this.messages.length, lastShownOnScreen: last ? last.content : null, codeBox: '(empty: nothing saves it across a reload)', problem };
  }

  /** The review screen's poll. */
  async result() {
    if (!this.sessionId) return { ok: false, error: 'no_probe_started' };
    return this.json(await this.call(`/api/probe/v2/${encodeURIComponent(this.sessionId)}/result`, { method: 'GET' }));
  }
}

module.exports = { ChallengeClient };
