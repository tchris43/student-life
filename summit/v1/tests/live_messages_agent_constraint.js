'use strict';
// =====================================================================
// Live DB regression — messages.agent CHECK must permit every agent label
// the app's persist paths can write.
// =====================================================================
// Guards against the 2026-06-17 outage: messages_agent_check rejected
// agent='prober', so standalone /start probes persisted ZERO transcript rows
// and every probe scored 'incomplete' (db.countProbeExchanges saw 0). See
// migration 033 + DEBUGGING.md § Probe Mode.
//
// COUNTER-EXAMPLE (what makes this a real test, not theater): if someone
// re-narrows messages_agent_check (e.g. back to agent1/2/3 only), OR a new
// persist path starts writing a label not in AGENT_LABELS, one of the inserts
// below throws and the test FAILS. Pre-migration-033, the 'prober' row fails.
//
// NOT in the deploy gate: the gate (tests/run-gate.js) mocks the DB, so it
// structurally cannot see a code<->schema CHECK mismatch. This hits the REAL
// Supabase and is the tier that would have caught the bug. Run manually after
// any change to the `messages` schema or a new persist call site:
//   ALLOW_LIVE_TESTS=1 node tests/live_messages_agent_constraint.js
// =====================================================================
require('dotenv').config();
const assert = require('assert');
const { createClient } = require('@supabase/supabase-js');

if (process.env.ALLOW_LIVE_TESTS !== '1') {
  console.log('SKIP: set ALLOW_LIVE_TESTS=1 to run (hits the real Supabase DB).');
  process.exit(0);
}
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
if (!url || !key) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_KEY in .env'); process.exit(2); }
const sb = createClient(url, key);

// Every agent label the persist paths (db.recordChatExchange / probe-chat
// persistProbeExchange / curriculum-designer persistDesignExchange /
// fluency-drill persistDrillExchange) can write. Keep in sync with the LATEST
// messages_agent_check migration (033 widened for probe/why-summit; 047 added
// the design-session + fluency labels).
const AGENT_LABELS = [
  'agent1', 'agent2', 'agent3',
  'prober', 'scorer',
  'agent1_why_summit', 'agent2_why_summit', 'agent3_why_summit',
  'master_intake', 'master_architect',
  'fluency_drill',
];

(async () => {
  // FK-safe: attach the throwaway test rows to an EXISTING session
  // (messages.session_id references sessions(session_id)). We never touch the
  // session's own columns — we insert message rows directly and delete them by
  // their captured ids, so message_count is left untouched.
  const pick = await sb.from('sessions').select('session_id').limit(1).maybeSingle();
  if (pick.error || !pick.data) { console.error('No session row to attach test messages to:', pick.error && pick.error.message); process.exit(2); }
  const sessionId = pick.data.session_id;
  const now = new Date().toISOString();
  const insertedIds = [];
  let failed = false;

  try {
    for (const agent of AGENT_LABELS) {
      const r = await sb.from('messages')
        .insert([{ session_id: sessionId, role: 'user', content: '__agent_constraint_test__', system_prompt_chars: 1, timestamp: now, agent }])
        .select('id');
      try {
        assert.ok(!r.error, `agent='${agent}' REJECTED by messages_agent_check: ${r.error && r.error.message}`);
        insertedIds.push(r.data[0].id);
        console.log(`ok   agent=${agent}`);
      } catch (e) {
        failed = true;
        console.error(`FAIL ${e.message}`);
      }
    }
  } finally {
    if (insertedIds.length) await sb.from('messages').delete().in('id', insertedIds);
  }

  console.log(failed
    ? '\nRESULT: FAIL — messages_agent_check is out of sync with the app persist paths (apply migration 033 / re-sync AGENT_LABELS).'
    : '\nRESULT: PASS — all persist agent labels accepted.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERROR:', e.message); process.exit(2); });
