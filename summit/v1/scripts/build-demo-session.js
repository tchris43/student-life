#!/usr/bin/env node
/*
 * Snapshots ONE finished probe session into public/demo/<slug>.json so the
 * /demo walkthrough can show a real transcript without hitting the database
 * (the deck is meant to be shown to strangers; it must not need auth or a
 * live DB).
 *
 *   node scripts/build-demo-session.js                      # newest complete probe -> session.json
 *   node scripts/build-demo-session.js <session_id>          # that session      -> session.json
 *   node scripts/build-demo-session.js <session_id> <slug>   # that session      -> <slug>.json
 *
 * public/demo/session.html reads whichever slug is named in its ?s= parameter,
 * so adding a second session is a snapshot plus a link — never a second page.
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
  const slug = (process.argv[3] || 'session').replace(/[^a-z0-9_-]/gi, '');
  if (!slug) throw new Error('slug must contain at least one safe character');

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
    .select('session_id, created_at, last_activity, material_id, probe_student_report, probe_transfer, probe_lecture_score, probe_state, probe_cards')
    .eq('session_id', sessionId)
    .single();
  if (se) throw se;

  const { data: msgs, error: me } = await db
    .from('messages')
    .select('role, content, timestamp')
    .eq('session_id', sessionId)
    .order('id', { ascending: true });
  if (me) throw me;

  let material = null;
  if (s.material_id) {
    const { data: m } = await db
      .from('probe_materials')
      .select('title')
      .eq('material_id', s.material_id)
      .single();
    material = (m && m.title) || null;
  }

  const transfer = s.probe_transfer || {};

  // The cards carry the scorer's internal notes and a match_status the learner
  // never sees. Only the learner-facing fields go into a public file.
  const cards = (s.probe_cards || []).map(c => ({
    kind: c.kind || null,
    principle: c.principle || null,
    label: c.label || null,
    score: typeof c.score === 'number' ? c.score : null,
    belief: c.belief || null,
    quote: c.quote || null,
    explanation: c.explanation || null,
    connection: c.connection || null,
    problem: c.problem ? { title: c.problem.title || null, url: c.problem.url || null } : null,
  }));

  const out = {
    // NOTE: the session id is deliberately NOT written out. This file is served
    // publicly and there is no reason to publish an internal identifier.
    material,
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
    cards,
    conceptsSeen: (s.probe_state && s.probe_state.seen) || [],
  };

  const dest = path.join(__dirname, '..', 'public', 'demo', `${slug}.json`);
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log(`wrote ${dest} — ${out.messages.length} messages, ${cards.length} cards, from ${sessionId}`);
})().catch(e => { console.error(e.message || e); process.exit(1); });
