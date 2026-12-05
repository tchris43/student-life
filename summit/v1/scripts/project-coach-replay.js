#!/usr/bin/env node
// Project coach REPLAY (#397): run the watch coach over a stored project session, turn by
// turn, with real Jev. READ-ONLY against the database: nothing is written anywhere except a
// local results file. For TEAM sessions only (Scott's and Taylor's own) until Taylor says
// otherwise — real students' words must not go to Jev without his go.
//
//   node scripts/project-coach-replay.js <session_id> [<session_id> ...]            dry: counts turns
//   node scripts/project-coach-replay.js <session_id> ... --yes-paid                real Jev
//
// Output: experiments/project-coach/results/<session>.json — per learner turn: the learner
// and tutor message ids (no text), Jev's reads, the move, and the check on the tutor's reply.
// Scott reads the turns by message id and marks his own call beside Jev's.
'use strict';

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { createClient } = require('@supabase/supabase-js');
const db = require('../db.js');
const { jevAsk } = require('../lib/jev.js');
const { observeTurn } = require('../lib/coach/project-coach-watch.js');

async function loadSession(client, sessionId) {
  const { data: s, error } = await client.from('sessions')
    .select('session_id, project_id, created_at').eq('session_id', sessionId).maybeSingle();
  if (error || !s) throw new Error(`session ${sessionId} not found`);
  const { data: msgs, error: e2 } = await client.from('messages')
    .select('id, role, content, agent').eq('session_id', sessionId).order('id', { ascending: true });
  if (e2) throw new Error(e2.message);
  return { s, msgs: msgs || [] };
}

async function replay(client, sessionId, paid) {
  const { s, msgs } = await loadSession(client, sessionId);
  const master = await db.getProjectMasterGameplan(s.project_id);
  const sessionIndex = (await db.countClosedSessions({ projectId: s.project_id, before: s.created_at })) + 1;
  const turns = [];
  for (let i = 0; i < msgs.length; i++) {
    if (msgs[i].role !== 'user') continue;
    const reply = msgs.slice(i + 1).find((m) => m.role === 'assistant');
    if (reply) turns.push({ i, learnerId: msgs[i].id, replyId: reply.id, reply: reply.content });
  }
  console.log(`\n${sessionId}: ${turns.length} learner turns, session ${sessionIndex} of its project`);
  if (!paid) return;

  const rows = [];
  const fakeDb = {
    getLatestProjectCoachTurn: async () => [...rows].reverse().find((r) => r.state) || null,
    insertProjectCoachTurn: async (r) => { rows.push(r); return true; },
  };
  const out = [];
  for (const t of turns) {
    const history = msgs.slice(0, t.i + 1).map((m) => ({ role: m.role, content: m.content }));
    const r = await observeTurn({ sessionId, messages: history, reply: t.reply, master, sessionIndex }, { jevAsk, db: fakeDb });
    out.push({
      learner_message_id: t.learnerId, tutor_reply_id: t.replyId, unit_id: r.unit_id,
      skipped: r.skipped || null, error: r.error || null, latency_ms: r.latency_ms,
      reads: r.reads ? r.reads.reader : null, newly_linked: r.reads ? r.reads.newly_linked : null,
      move: r.move ? { kind: r.move.kind, step_key: r.move.step_key, counts: r.move.counts } : null,
      gate: r.gate ? { answers: r.gate.answers, failures: r.gate.failures, read_back_unmatched: r.gate.read_back.unmatched.length } : null,
      jev_calls: (r.jev_calls || []).map((c) => ({ request: c.request, questions: c.questions, latency_ms: c.latency_ms })),
    });
    const m = r.move ? `${r.move.kind} ${r.move.step_key || ''} linked ${r.move.counts.linked}/${r.move.counts.n}` : (r.skipped || r.error);
    console.log(`  turn msg ${t.learnerId}  ${r.latency_ms} ms  ${m}  gate ${r.gate ? JSON.stringify(r.gate.failures) : '-'}`);
  }
  const dir = path.join(__dirname, '..', 'experiments', 'project-coach', 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}.json`);
  fs.writeFileSync(file, JSON.stringify({ session_id: sessionId, session_index: sessionIndex, turns: out }, null, 2));
  const calls = out.flatMap((x) => x.jev_calls);
  const gated = out.filter((x) => x.gate && x.gate.answers);
  console.log(`  -> ${file}`);
  console.log(`  summary: ${calls.length} Jev calls; turns skipped ${out.filter((x) => x.skipped).length}, errors ${out.filter((x) => x.error).length}; tutor replies checked ${gated.length}, failed ${gated.filter((x) => x.gate.failures.length).length}`);
}

async function main() {
  const args = process.argv.slice(2);
  const paid = args.includes('--yes-paid');
  const ids = args.filter((a) => !a.startsWith('--'));
  if (!ids.length) { console.error('usage: project-coach-replay.js <session_id> ... [--yes-paid]'); process.exit(2); }
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
  for (const id of ids) await replay(client, id, paid);
  if (!paid) console.log('\nDRY RUN. Add --yes-paid to call Jev.');
}

main().catch((e) => { console.error(e && (e.reason || e.message)); process.exit(1); });
