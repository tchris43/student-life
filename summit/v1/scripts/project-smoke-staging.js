#!/usr/bin/env node
// Project chat smoke test against STAGING, with the real tutor and real Jev. Made-up learner answers only.
// Built for cloud sessions (no PC needed). It refuses any host that is not the staging server.
//
//   node scripts/project-smoke-staging.js             dry run: prints the plan, calls nothing
//   node scripts/project-smoke-staging.js --yes-paid  runs it (about 4 turns, real model + Jev calls)
//
// NEEDS (environment variables, never committed):
//   SMOKE_SUPABASE_URL, SMOKE_ANON_KEY   the STAGING Supabase project (refuses the production ref)
//   SMOKE_EMAIL, SMOKE_PASSWORD          a staging test account (made-up data only)
//   SMOKE_PROJECT_ID, SMOKE_SESSION_ID   a staging project that has a master gameplan, and a session of that
//                                        project already in the 'loop' phase (see seedSql() below)
// OPTIONAL: SMOKE_BASE_URL (default the staging URL), SMOKE_EXPECT_GATE=off|on (default off, what prod will run)
//
// WHAT IT CHECKS, per turn (each failure is printed with the turn number and the reason):
//   blank        the reply must not be empty and no error event may arrive ("we hit a snag")
//   retry-line   with the check off, "Wait, let me try that again" must never appear
//   leak         internal words (end_loop, step keys like "s1", "⟦" markers left in the middle) must not show
//   close        the script reports when the awaiting_close_response event arrives (the coach closed the session)
// NOT CHECKED HERE: whether the tutor did what the coach's move asked. The move is in staging's project_coach_turns
// (move, reads, gate), not in the chat stream, so that comparison is read from that table after the run.
// It prints a PASS/FAIL line per check and exits 1 on any FAIL. Cost: roughly cents per run. The standing
// budget is $1/day across all threads, so a run prints its own turn count and stops at --max-turns.
'use strict';

const STAGING_HOST = 'summit-staging-qgb7.onrender.com';
const PRODUCTION_SUPABASE_REF = 'fqrbvnmkwabruuxeeyge';

// Made-up learner (Scott's closing-the-books example). The coach decides the order; these are the answers.
const LEARNER = [
  'I think the profit just goes into retained earnings when they close the books.',
  'um it stays there? not sure what else',
  'Oh, the ending retained earnings becomes the opening retained earnings next year, because the profit was closed into it.',
  'Ending cash goes on the balance sheet too, so the balance sheet carries both the retained earnings and the cash into the new year.',
  'So the year closes income into retained earnings, that carries forward as the opening balance, and cash sits on the balance sheet.',
  'The change in retained earnings is the net income minus the dividends paid out.',
];

function seedSql() {
  return `-- Run on summit-staging ONLY, as made-up data. Replace USER_ID with the staging test account's auth id.
insert into projects (id, user_id, name, stage, master_gameplan)
values ('${'00000000-0000-4000-8000-0000000000a1'}', 'USER_ID', 'Smoke project', 'later',
  '{"curriculum":[{"session_index":1,"units":["u1"]}],"decomposition":[{"unit_id":"u1","scoring_path":[
    {"kind":"derivable","step_key":"s1","element":"net income at year end","canonical":"Net income closes into retained earnings."},
    {"kind":"derivable","step_key":"s2","element":"this year''s ending retained earnings","canonical":"Ending retained earnings is next year''s opening retained earnings."},
    {"kind":"derivable","step_key":"s3","element":"ending cash","canonical":"Ending cash lands on the balance sheet."}]}]}'::jsonb)
on conflict (id) do nothing;
insert into sessions (session_id, user_id, project_id, phase, is_bypass_session, access_mode, consent)
values ('${'f0000000-0000-4000-8000-0000000000b1'}', 'USER_ID', '${'00000000-0000-4000-8000-0000000000a1'}', 'loop', true, 'bypass', false)
on conflict (session_id) do nothing;`;
}

function need(name) {
  const v = process.env[name];
  if (!v) { console.error(`missing ${name}`); process.exit(2); }
  return v;
}

async function signIn(supabaseUrl, anon, email, password) {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`sign-in failed (${res.status})`);
  return body.access_token;
}

async function sendTurn(base, token, sessionId, projectId, messages) {
  const started = Date.now();
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ messages, sessionId, projectId, consent: false }),
  });
  const raw = await res.text();
  const events = [];
  for (const line of raw.split('\n')) if (line.startsWith('data: ')) { try { events.push(JSON.parse(line.slice(6))); } catch (_) { /* ping */ } }
  const text = events.filter((e) => e.type === 'token').map((e) => e.content).join('');
  const done = events.find((e) => e.type === 'done') || null;
  return { status: res.status, events, text, done, ms: Date.now() - started, raw };
}

// The checks, as pure functions of one turn, so they can be unit-tested without a network.
function checkTurn(turn, { expectGateOff = true, final = false } = {}) {
  const fails = [];
  const errEvent = turn.events.find((e) => e.type === 'error');
  if (turn.status !== 200) fails.push(`blank: HTTP ${turn.status}`);
  if (errEvent) fails.push(`blank: error event "${errEvent.message || errEvent.error || 'unknown'}"`);
  if (!turn.text.trim() && !errEvent && turn.status === 200) fails.push('blank: empty reply with no error shown');
  if (expectGateOff && /Wait, let me try that again/i.test(turn.text)) fails.push('retry-line: "Wait, let me try that again" was shown');
  if (/end_loop/i.test(turn.text)) fails.push('leak: "end_loop" reached the learner');
  if (/\bThat is s\d+\b|\bstep_key\b|\bunit_id\b/i.test(turn.text)) fails.push('leak: an internal label reached the learner');
  const markers = (turn.text.match(/⟦/g) || []).length;
  if (markers > 1) fails.push(`leak: ${markers} step markers in one reply`);
  const closeArmed = turn.events.some((e) => e.type === 'awaiting_close_response');
  return { fails, closeArmed };
}

async function main() {
  const paid = process.argv.includes('--yes-paid');
  const maxTurns = Number((process.argv.find((a) => a.startsWith('--max-turns=')) || '').split('=')[1]) || 4;
  const base = (process.env.SMOKE_BASE_URL || `https://${STAGING_HOST}`).replace(/\/$/, '');
  if (new URL(base).host !== STAGING_HOST) { console.error(`refusing: ${base} is not the staging server`); process.exit(2); }
  const expectGateOff = (process.env.SMOKE_EXPECT_GATE || 'off') !== 'on';
  if (process.argv.includes('--seed-sql')) { console.log(seedSql()); return; }
  if (!paid) { console.log(`DRY RUN: ${Math.min(maxTurns, LEARNER.length)} learner turns against ${base}, real tutor + Jev. Add --yes-paid to run. --seed-sql prints the staging seed.`); return; }

  const supabaseUrl = need('SMOKE_SUPABASE_URL');
  if (supabaseUrl.includes(PRODUCTION_SUPABASE_REF)) { console.error('refusing: that is the PRODUCTION Supabase project'); process.exit(2); }
  const token = await signIn(supabaseUrl, need('SMOKE_ANON_KEY'), need('SMOKE_EMAIL'), need('SMOKE_PASSWORD'));
  const sessionId = need('SMOKE_SESSION_ID');
  const projectId = need('SMOKE_PROJECT_ID');

  const messages = [{ role: 'user', content: 'Ready to start.' }];
  let failed = 0;
  for (let i = 0; i < Math.min(maxTurns, LEARNER.length); i++) {
    // The first call opens the session (the tutor answers "Ready to start."); later calls carry a learner answer.
    if (i === 0) {
      const opener = await sendTurn(base, token, sessionId, projectId, messages);
      const c = checkTurn(opener, { expectGateOff });
      console.log(`OPEN  ${opener.ms} ms  ${c.fails.length ? 'FAIL' : 'PASS'}  ${JSON.stringify(opener.text.slice(0, 160))}`);
      c.fails.forEach((f) => { console.log(`  FAIL ${f}`); failed++; });
      messages.push({ role: 'assistant', content: opener.text || '(blank)' });
    }
    messages.push({ role: 'user', content: LEARNER[i] });
    const t = await sendTurn(base, token, sessionId, projectId, messages);
    const c = checkTurn(t, { expectGateOff });
    console.log(`TURN ${i + 1}  ${t.ms} ms  ${c.fails.length ? 'FAIL' : 'PASS'}${c.closeArmed ? '  (close armed)' : ''}  ${JSON.stringify(t.text.slice(0, 240))}`);
    c.fails.forEach((f) => { console.log(`  FAIL ${f}`); failed++; });
    messages.push({ role: 'assistant', content: t.text || '(blank)' });
    if (c.closeArmed) break;
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main().catch((e) => { console.error(e && e.message); process.exit(1); });
module.exports = { checkTurn, seedSql };
