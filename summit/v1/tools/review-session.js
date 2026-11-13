#!/usr/bin/env node
// review-session — run Scott's Session Review on ONE chosen staging session, on demand (item 7).
//
//   node tools/review-session.js <sessionId> --dry          free: mock model + mock Jev, prints the review, stores nothing
//   node tools/review-session.js <sessionId> --yes-paid     PAID (~$0.10-0.20 + one Jev call): reviews and stores it dark
//
// Taylor 2026-11-13 14:07: SESSION_REVIEW stays off (unset); real reviews run only on demand, one chosen session
// at a time, each a paid run Taylor approves first (through the Claude chat). This is that command.
// STAGING ONLY: it points the server's db module at the staging database from .env.pilot and refuses if that
// URL is the production one. The stored review is always dark (never shown to the learner).
// Needs migration 120 (sessions.session_review) on staging to store; without it the review prints and the
// store logs a failure.
'use strict';

const fs = require('fs');
const path = require('path');

const V1 = path.join(__dirname, '..');
const dotenv = require('dotenv');

function usage(msg) { if (msg) console.error(msg); console.error('usage: review-session.js <sessionId> (--dry | --yes-paid)'); process.exit(2); }

(async () => {
  const args = process.argv.slice(2);
  const sessionId = args.find((a) => !a.startsWith('--'));
  const dry = args.includes('--dry');
  const paid = args.includes('--yes-paid');
  if (!sessionId) usage('which session?');
  if (dry === paid) usage('pass exactly one of --dry (free) or --yes-paid (costs money; Taylor approves first)');

  const pilot = dotenv.parse(fs.readFileSync(path.join(V1, '.env.pilot')));
  const prodUrl = dotenv.parse(fs.readFileSync(path.join(V1, '.env'))).SUPABASE_URL || '';
  if (!pilot.PILOT_DB_URL || pilot.PILOT_DB_URL.replace(/\/$/, '') === prodUrl.replace(/\/$/, '')) usage('refusing: .env.pilot is missing or points at production');
  // Set BEFORE requiring db.js: it reads these lazily and dotenv never overrides an existing value.
  process.env.SUPABASE_URL = pilot.PILOT_DB_URL;
  process.env.SUPABASE_SERVICE_KEY = pilot.PILOT_DB_SERVICE_KEY;
  require('dotenv').config({ path: path.join(V1, '.env'), quiet: true });
  if (dry) { process.env.TEST_MOCK_ANTHROPIC = '1'; process.env.ANTHROPIC_API_KEY = ''; process.env.TYPESAFE_API_KEY = ''; }

  const db = require('../db.js');
  const run = require('../lib/probe/session-review-run.js');
  const session = await db.getSession(sessionId);
  if (!session) usage(`no session ${sessionId} on staging`);
  const meta = session.meta || {};
  const save = dry ? async () => true : db.saveSessionReview;
  const deps = { onDemand: true, save };

  let review;
  if (meta.materialId) {
    const r = await db.getProbePayload(meta.materialId);
    const input = require('../lib/probe/session-review-probe.js').probeReviewInput({ sessionId, transcript: session.messages || [], payload: r && r.payload });
    if (!input) usage('this probe has no carve units (a challenge session?) — nothing to review');
    review = await run.reviewAndStore({ input, sessionId }, deps);
  } else if (meta.projectId) {
    review = await run.reviewProjectSession({ sessionId, meta, transcript: session.messages || [] }, deps);
  } else {
    usage('this session is neither a probe nor a project session');
  }
  if (!review) { console.error('no review produced (see the [session-review] log line above)'); process.exit(1); }

  console.log(`${dry ? 'DRY RUN (mock model + mock Jev, nothing stored)' : 'STORED dark on staging'} — ${review.mode} session ${sessionId}`);
  console.log(`moves: ${review.moves.length}, unscored: ${review.unscored.length}, key moments: ${review.keyMoments.join(', ') || 'none'}`);
  console.log(`forecast: ${review.forecast ? `${review.forecast.score}; kept from 90: ${review.forecast.keptFrom90.map((k) => `${k.principleId} (${k.p})`).join(', ') || 'none'}` : 'none'}`);
  for (const m of review.moves) console.log(`  [${m.id}] ${m.principleId} ${m.kind}${m.key ? ' KEY' : ''}: ${m.verdict}`);
  process.exit(0);
})().catch((e) => { console.error(String((e && e.stack) || e)); process.exit(1); });
