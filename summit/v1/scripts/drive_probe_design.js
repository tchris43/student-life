// =====================================================================
// drive_probe_design.js — run a probe design session against the REAL database
// and the REAL model, with a fake response object standing in for the browser.
// =====================================================================
// Usage:  node scripts/drive_probe_design.js <materialId> <ownerUserId>
//
// WHY THIS EXISTS. Four consecutive "fixed, try again" messages were wrong, and every
// one was the same bug: a db call with a name or an argument list that does not exist.
//
//   recordChatExchange   userMessage/assistantMessage   NULL into a NOT NULL column
//   insertSessionStub    phase/materialId               silently dropped
//   setSessionPhase      no such function               handler_failed mid-chain
//
// All four passed their unit tests. A mock answers to any name you invent; the
// database does not. Each surfaced only when a human clicked the button, which cost a
// round trip every time.
//
// This is the cheap middle: real db, real model, no browser and no auth. It is NOT a
// gate test -- it spends real tokens and writes real rows, so it is run by hand
// against a scratch material, the same tier as the live-API tests in CLAUDE.md.
//
// It does not replace a human looking at the plan. It replaces a human discovering
// that a function name was wrong.
'use strict';
require('dotenv').config();

const chat = require('../lib/probe-design-chat.js');
const db = require('../db.js');
const server = require('../server.js');

const MATERIAL = process.argv[2];
const USER = process.argv[3];
const SESSION = 'probe-design-' + require('crypto').randomUUID();

function fakeRes() {
  const events = [];
  return {
    events,
    writeHead() {},
    write(chunk) {
      const m = /^data: (.*)\n\n$/s.exec(chunk);
      if (m) events.push(JSON.parse(m[1]));
      return true;
    },
    end() { return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

const deps = {
  db,
  isValidSessionId: () => true,
  streamModel: server.streamModel, // probe-design reads model-stream turns since 2026-09-26
  loadPrompt: (agent) => {
    try { return require('fs').readFileSync(require('path').join(__dirname, '..', 'prompts', agent + '.md'), 'utf8'); }
    catch (_) { return null; }
  },
};

function summarise(label, res) {
  const kinds = res.events.map((e) => e.type);
  const prose = res.events.filter((e) => e.type === 'delta').map((e) => e.text).join('');
  console.log(`\n===== ${label} =====`);
  console.log('events:', [...new Set(kinds)].join(', ') || '(none)');
  if (res.statusCode) console.log('http:', res.statusCode, JSON.stringify(res.body));
  if (prose) console.log('\n--- what the professor reads ---\n' + prose.trim().slice(0, 1400));
  const plan = res.events.find((e) => e.type === 'plan');
  if (plan) console.log('\n--- THE PLAN ---\n' + plan.display);
  const err = res.events.find((e) => e.type === 'error');
  if (err) console.log('\n!! ERROR:', JSON.stringify(err));
  const retry = res.events.find((e) => e.type === 'retry');
  if (retry) console.log('\n!! RETRY:', retry.reason, JSON.stringify(retry.errors));
  return { kinds, prose, plan };
}

(async () => {
  // Turn 1: open the session. No messages — the Intake speaks first.
  const r1 = fakeRes();
  await chat.handleProbeDesignChat(
    { user_id: USER, body: { sessionId: SESSION, materialId: MATERIAL } }, r1, deps,
  );
  const t1 = summarise('TURN 1 — the Intake opens', r1);

  // Prove the row landed with the phase the dispatch routes on.
  const meta = await db.getSessionMeta(SESSION);
  console.log('\nsession row →', meta ? `phase=${meta.phase} material=${meta.materialId}` : 'MISSING');

  // Turn 2: pick the door, exactly as the button does.
  const r2 = fakeRes();
  await chat.handleProbeDesignChat({
    user_id: USER,
    body: {
      sessionId: SESSION,
      materialId: MATERIAL,
      messages: [
        { role: 'assistant', content: t1.prose },
        { role: 'user', content: 'A map of the class' },
      ],
    },
  }, r2, deps);
  summarise('TURN 2 — picked "a map of the class"', r2);

  const prose2 = r2.events.filter((e) => e.type === 'delta').map((e) => e.text).join('');

  // Turn 3: answer the budget. This settles the Intake and should chain straight into
  // the Architect without another message from the professor.
  const r3 = fakeRes();
  await chat.handleProbeDesignChat({
    user_id: USER,
    body: {
      sessionId: SESSION,
      materialId: MATERIAL,
      messages: [
        { role: 'assistant', content: t1.prose },
        { role: 'user', content: 'A map of the class' },
        { role: 'assistant', content: prose2 },
        { role: 'user', content: '18 minutes - every principle. We have not covered resize re-hashing yet though.' },
      ],
    },
  }, r3, deps);
  summarise('TURN 3 - budget answered, the Architect should follow', r3);

  const prose3 = r3.events.filter((e) => e.type === 'delta').map((e) => e.text).join('');

  // Turn 4: confirm. This should fire intake_complete and chain straight into the
  // Architect -- the plan must arrive WITHOUT another message.
  const r4 = fakeRes();
  await chat.handleProbeDesignChat({
    user_id: USER,
    body: {
      sessionId: SESSION,
      materialId: MATERIAL,
      messages: [
        { role: 'assistant', content: t1.prose },
        { role: 'user', content: 'A map of the class' },
        { role: 'assistant', content: prose2 },
        { role: 'user', content: '18 minutes - every principle. We have not covered resize re-hashing yet though.' },
        { role: 'assistant', content: prose3 },
        { role: 'user', content: 'Yes, that is right.' },
      ],
    },
  }, r4, deps);
  summarise('TURN 4 - confirmed; the ARCHITECT should run in this same turn', r4);

  const after = await db.getSessionMeta(SESSION);
  console.log('\nsession row after →', after ? `phase=${after.phase}` : 'MISSING');
  process.exit(0);
})().catch((e) => { console.error('THREW:', e.stack); process.exit(2); });
