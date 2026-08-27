#!/usr/bin/env node
/*
 * Snapshots ONE finished probe session into public/demo/session.json so the
 * /demo walkthrough can show a real transcript without hitting the database
 * (the deck is meant to be shown to strangers; it must not need auth or a
 * live DB). Re-run with a session id to refresh:
 *   node scripts/build-demo-session.js <session_id>
 * With no argument it snapshots the most recently active COMPLETE probe.
 *
 * AUDIT: the output is a static file served publicly. It carries the learner's
 * answers verbatim, so only ever point this at a walkthrough/demo account —
 * never at a real student's session.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

(async () => {
  let sessionId = process.argv[2];
  if (!sessionId) {
    const { data, error } = await db
      .from('sessions')
      .select('session_id')
      .eq('probe_completion', 'complete')
      .order('last_activity', { ascending: false })
      .limit(1);
    if (error) throw error;
    if (!data.length) throw new Error('no complete probe sessions found');
    sessionId = data[0].session_id;
  }

  const { data: s, error: se } = await db
    .from('sessions')
    .select('session_id, created_at, last_activity, probe_student_report, probe_transfer, probe_lecture_score, probe_state')
    .eq('session_id', sessionId)
    .single();
  if (se) throw se;

  const { data: msgs, error: me } = await db
    .from('messages')
    .select('role, content, timestamp')
    .eq('session_id', sessionId)
    .order('id', { ascending: true });
  if (me) throw me;

  const transfer = s.probe_transfer || {};
  const out = {
    // NOTE: the session id is deliberately NOT written out. This file is served
    // publicly and there is no reason to publish an internal identifier.
    startedAt: s.created_at,
    endedAt: s.last_activity,
    lectureScore: s.probe_lecture_score,
    // "Begin." is the frontend's kickoff token, not something the learner typed.
    messages: msgs.filter(m => !(m.role === 'user' && m.content.trim() === 'Begin.')),
    closing: transfer.problem ? {
      problem: transfer.problem,
      answer: transfer.learner_answer || null,
    } : null,
    report: typeof s.probe_student_report === 'string' ? s.probe_student_report : null,
    conceptsSeen: (s.probe_state && s.probe_state.seen) || [],
  };

  const dest = path.join(__dirname, '..', 'public', 'demo', 'session.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log(`wrote ${dest} — ${out.messages.length} messages from ${sessionId}`);
})().catch(e => { console.error(e.message || e); process.exit(1); });
