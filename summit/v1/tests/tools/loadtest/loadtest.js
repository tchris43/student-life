#!/usr/bin/env node
// summit/v1/tests/tools/loadtest/loadtest.js
//
// IN ONE LINE: ramp N concurrent synthetic students through a full probe --
// start, turns, finish, poll for the score -- and report where it bends, what
// bends first, and whether anything got CORRUPTED rather than merely slow.
//
// THE QUESTION THIS ANSWERS
// Summit's busiest day in the last 30 was 22 sessions across 3 users. A CS111
// section is 100-200 students arriving in the 48 hours before an exam. That is a
// 20-50x step change, concentrated -- and nothing else tests it.
//
// COSTS NOTHING. The server runs under TEST_MOCK_ANTHROPIC=1, so no Anthropic
// call is made. What is being measured is Summit's own machinery: the scoring
// lease, connection pooling, the event loop, session-state races. None of that
// needs a real model.
//
// WHAT MOCK MODE CANNOT SEE -- state this whenever quoting a result. Mock
// replies return instantly, which hides every timeout, lease-expiry and
// queue-depth bug that only appears when a call actually takes seconds. Those
// need the Ollama tier (LLM_PROVIDER=ollama), which is also free.
//
// USAGE
//   1. node tests/tools/loadtest/seed.js --students=150
//   2. start the server against the LOCAL stack, mock mode, on port 3100
//   3. node tests/tools/loadtest/loadtest.js --ramp=10,25,50,100,150
//   4. node tests/tools/loadtest/cleanup.js

require('dotenv').config({ path: require('path').join(__dirname, '.env.loadtest') });

const {
  assertLocalOnly, MATERIAL_ID, userIdFor, sql, sqlRows, sqlOne, arg, sleep, percentile,
} = require('./lib.js');

const TARGET = process.env.LOADTEST_TARGET || 'http://127.0.0.1:3100';
const RAMP = String(arg('ramp', '10,25,50,100,150')).split(',').map(Number).filter(Boolean);
const TURNS = Number(arg('turns', 8));
const RECOVERY_WAIT_MS = Number(arg('recovery-wait', 30000));
const SETTLE_MS = Number(arg('settle', 3000));

assertLocalOnly({ supabaseUrl: process.env.SUPABASE_URL, targetUrl: TARGET });

// ============================================================
// Instrumentation
// ============================================================

// One row per HTTP request the harness makes.
const samples = [];
function record(step, kind, ms, ok, detail) {
  samples.push({ step, kind, ms, ok, detail });
}

async function timed(step, kind, fn) {
  const t0 = Date.now();
  try {
    const out = await fn();
    record(step, kind, Date.now() - t0, out.ok, out.ok ? null : out.detail);
    return out;
  } catch (err) {
    // AUDIT: a thrown fetch (ECONNRESET, socket hang up) is the signature of the
    // server dropping connections under load, which is a DIFFERENT failure from
    // a 500 -- the server never got to answer at all. Keep them distinguishable
    // in the report; collapsing both into "error" hides which resource broke.
    record(step, kind, Date.now() - t0, false, `throw:${err.code || err.message}`);
    return { ok: false, detail: err.message };
  }
}

// NETWORK SHAPE -- this changes the answer completely, so it is explicit.
//
// server.js:609 rate-limits /api/chat to 30 requests per minute PER IP, and
// server.js:162 sets `trust proxy: 1`, so the limiter keys on X-Forwarded-For.
// That makes the apparent client IP the single most important variable in this
// whole harness:
//
//   --ips=distinct (default)  every student gets their own address, as they
//                             would on home wifi or cellular. Measures Summit's
//                             actual capacity.
//   --ips=shared              every student shares one address, as they would
//                             behind campus NAT or one lecture-hall wifi. The
//                             entire class then shares a 30-requests-per-minute
//                             budget.
//
// Setting X-Forwarded-For here is not a cheat around the limiter -- it is the
// only way to simulate students on different networks without modifying product
// code, which this worktree may not do.
const IP_MODE = String(arg('ips', 'distinct'));

// AUDIT: the address must be unique per (RAMP STEP, student), not per student.
// The rate-limit window is 60 seconds and the ramp steps run back to back inside
// it, so reusing one address per student index made student 1 accumulate its
// requests across every step -- 11 requests x 5 steps = 55, over the 30/min cap.
// That produced 429s at N=100 and N=150 that looked exactly like a capacity
// ceiling and were entirely self-inflicted. Whenever the harness and the system
// can both explain a number, assume the harness first.
//
// 198.18.0.0/15 is the RFC 2544 benchmarking range -- reserved precisely for
// this, never routable, and 131,072 addresses deep, so steps cannot collide.
let ipCounter = 0;
function ipFor() {
  if (IP_MODE === 'shared') return '203.0.113.1';
  const i = ipCounter++;
  return `198.18.${Math.floor(i / 254) % 512}.${(i % 254) + 1}`;
}

async function call(path, { method = 'GET', body, userId, ip } = {}) {
  const res = await fetch(`${TARGET}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      // The test-auth seam already in server.js:266 (SUMMIT_TEST_AUTH=1). Using
      // it rather than real sign-in keeps GoTrue's rate limiter out of the
      // measurement -- we are testing the probe path, not registration.
      'X-Test-User-Id': userId,
      ...(ip ? { 'X-Forwarded-For': ip } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  // Drain the body even when ignoring it: an undrained SSE response holds the
  // socket open and would show up as false connection-pool pressure.
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

// ============================================================
// One virtual student
// ============================================================

async function runStudent(step, n) {
  const userId = userIdFor(n);
  const ip = ipFor();

  const started = await timed(step, 'start', async () => {
    const r = await call('/api/probe/v2/start', {
      method: 'POST', userId, ip, body: { materialId: MATERIAL_ID },
    });
    return { ok: r.ok, detail: `${r.status}:${r.text.slice(0, 120)}`, text: r.text };
  });
  if (!started.ok) return { userId, sessionId: null, completed: false };

  let sessionId;
  try {
    sessionId = JSON.parse(started.text).sessionId;
  } catch {
    return { userId, sessionId: null, completed: false };
  }

  // Turns. The transcript must alternate user/assistant or /api/chat rejects it
  // with message_sequence_invalid -- so the harness keeps its own history and
  // appends a canned assistant line, exactly as the real client does.
  const messages = [];
  for (let t = 0; t < TURNS; t++) {
    messages.push({ role: 'user', content: `Load rehearsal turn ${t + 1}. Explaining what I think is going on.` });
    const turn = await timed(step, 'turn', async () => {
      const r = await call('/api/chat', { method: 'POST', userId, ip, body: { messages, sessionId } });
      return { ok: r.ok, detail: `${r.status}:${r.text.slice(0, 120)}` };
    });
    if (!turn.ok) return { userId, sessionId, completed: false };
    messages.push({ role: 'assistant', content: 'Mock reply.' });
  }

  await timed(step, 'finish', async () => {
    const r = await call('/api/probe/v2/finish', { method: 'POST', userId, ip, body: { sessionId } });
    return { ok: r.ok, detail: `${r.status}:${r.text.slice(0, 120)}` };
  });

  // Poll /result. This is ALSO the stranded-session recovery path (server.js:9622
  // retriggers scoring from here), so polling is what a real learner sitting on
  // the report screen does -- and NOT polling is what a closed tab does, which is
  // how a session gets stranded forever.
  //
  // AUDIT: success is NOT "a score exists". A scan closed after a few turns
  // legitimately ends in probe_v2_incomplete -- the Prober never emitted
  // end_probe, so there is nothing to score, and that is correct product
  // behaviour rather than a load failure. Judging on "scored" made a perfectly
  // healthy run report 0/3 completed. What matters here is that the session
  // reached SOME terminal phase instead of erroring or wedging mid-scoring;
  // the scoring lease is exercised either way, because runScoringTrigger claims
  // it before deciding the scan was incomplete. Terminal phase is read from the
  // database after the step, not inferred from the poll body.
  for (let i = 0; i < 10; i++) {
    const r = await timed(step, 'result', async () => {
      const x = await call(`/api/probe/v2/${sessionId}/result`, { userId, ip });
      return { ok: x.ok, detail: `${x.status}`, text: x.text };
    });
    if (r.ok && /probe_v2_report|probe_v2_incomplete|"score"/.test(r.text || '')) break;
    await sleep(500);
  }

  return { userId, sessionId };
}

// AUDIT: each ramp step starts from zero synthetic sessions. Two reasons, both
// load-bearing:
//   1. /api/probe/v2/start RESUMES an unfinished scan for the same (user,
//      material) rather than minting a new one, so without a reset a later step
//      would silently re-enter earlier sessions and measure resume, not start.
//   2. The phase tally would otherwise accumulate across steps, and every
//      per-step count would be wrong in the flattering direction.
// Users, profiles and the material survive -- only sessions and their children
// go, so seeding is not repeated between steps.
function resetSessions() {
  sql(`delete from sessions where user_id::text like '10ad7e57-%';`);
}

// Terminal phases, read from the database. 'probe_v2_active' means the session
// never closed; 'probe_v2_scoring' means it is wedged mid-lease.
function phaseTally() {
  const rows = sqlRows(
    `select phase, count(*) from sessions where user_id::text like '10ad7e57-%' group by phase`
  );
  const out = {};
  for (const [phase, n] of rows) out[phase] = Number(n);
  return out;
}

// ============================================================
// Event-loop heartbeat
// ============================================================

// AUDIT: measured from OUTSIDE the server on purpose. The harness must not
// modify product code (worktree scope), so it cannot install an in-process
// event-loop monitor. A cheap endpoint pinged on a fixed interval gives the
// externally-visible answer instead -- which is also the number a learner
// actually experiences. If this climbs while DB latency stays flat, the
// bottleneck is the event loop, not Postgres.
function startHeartbeat(_step) {
  const lags = [];
  let stop = false;
  (async () => {
    while (!stop) {
      const t0 = Date.now();
      try {
        await fetch(`${TARGET}/api/setup-status`);
        lags.push(Date.now() - t0);
      } catch {
        lags.push(-1); // refused outright -- worse than slow
      }
      await sleep(250);
    }
  })();
  return { lags, stop: () => { stop = true; } };
}

// ============================================================
// Integrity -- the corrupt-vs-slow question
// ============================================================

// Slow is survivable in a pilot. Corrupted session state is not. Every check
// here is a thing that must be true no matter how much load was applied; a
// failure is a CORRUPTION finding, ranked above any latency number.
function integrityChecks() {
  const p = `'10ad7e57-%'`;
  const scoped = `session_id in (select session_id from sessions where user_id::text like ${p})`;

  return {
    // Two claimants scoring the same session. atomic_begin_scoring exists to
    // make this impossible; more than one score row per session means the lease
    // let two winners through.
    duplicateScores: Number(sqlOne(
      `select coalesce(count(*),0) from (select session_id from scores where ${scoped}
        group by session_id having count(*) > 1) x`
    )),
    // A turn that was accepted by the API but never persisted. This is the
    // failure mode that silently lost transcripts three times in production
    // (migrations 033, 047) -- a rejected CHECK constraint on a fire-and-forget
    // write, invisible to the learner.
    sessionsMissingMessages: Number(sqlOne(
      `select coalesce(count(*),0) from sessions s where s.user_id::text like ${p}
         and s.phase <> 'probe_v2_active'
         and not exists (select 1 from messages m where m.session_id = s.session_id)`
    )),
    // message_count is maintained by the app; messages is the truth. Divergence
    // means a write landed in one place and not the other.
    countDrift: Number(sqlOne(
      `select coalesce(count(*),0) from sessions s where s.user_id::text like ${p}
         and s.message_count <> (select count(*) from messages m where m.session_id = s.session_id)`
    )),
    // Stuck mid-scoring. Only a learner polling /result recovers one of these;
    // a closed tab stays unscored forever, which is silent and expensive.
    stuckScoring: Number(sqlOne(
      `select coalesce(count(*),0) from sessions where user_id::text like ${p}
         and phase = 'probe_v2_scoring'`
    )),
    orphanMessages: Number(sqlOne(
      `select coalesce(count(*),0) from messages m where m.session_id like 'probe-v2-%'
         and not exists (select 1 from sessions s where s.session_id = m.session_id)`
    )),
  };
}

// ============================================================
// Reporting
// ============================================================

const ms = (n) => `${Math.round(n)}ms`;

function summarize(step) {
  const rows = samples.filter((s) => s.step === step);
  const byKind = {};
  for (const r of rows) {
    (byKind[r.kind] = byKind[r.kind] || []).push(r);
  }
  const out = {};
  for (const [kind, list] of Object.entries(byKind)) {
    const lat = list.map((l) => l.ms).sort((a, b) => a - b);
    const failures = list.filter((l) => !l.ok);
    const reasons = {};
    for (const f of failures) {
      const key = (f.detail || 'unknown').split(':').slice(0, 2).join(':');
      reasons[key] = (reasons[key] || 0) + 1;
    }
    out[kind] = {
      n: list.length,
      failed: failures.length,
      p50: percentile(lat, 0.5),
      p95: percentile(lat, 0.95),
      max: lat[lat.length - 1] || 0,
      reasons,
    };
  }
  return out;
}

// ============================================================
// Main
// ============================================================

async function main() {
  // Fail fast and clearly rather than reporting a ramp of connection errors as
  // if they were a capacity finding.
  try {
    const probe = await fetch(`${TARGET}/api/setup-status`);
    if (!probe.ok) throw new Error(`status ${probe.status}`);
  } catch (err) {
    console.error(`No server answering at ${TARGET} (${err.message}).`);
    console.error('Start it against the LOCAL stack in mock mode first -- see LOAD_REHEARSAL.md.');
    process.exit(1);
  }

  const seeded = Number(sqlOne(`select count(*) from auth.users where id::text like '10ad7e57-%'`));
  const need = Math.max(...RAMP) + 1;
  if (seeded < need) {
    console.error(`Only ${seeded} synthetic users seeded, ramp needs ${need}.`);
    console.error(`Run: node tests/tools/loadtest/seed.js --students=${Math.max(...RAMP)}`);
    process.exit(1);
  }

  console.log(`Load rehearsal -- target ${TARGET}, ${TURNS} turns/student, ips=${IP_MODE}`);
  console.log(`Ramp: ${RAMP.join(' -> ')}`);
  console.log('');

  const results = [];

  for (const N of RAMP) {
    const step = `N=${N}`;
    resetSessions();
    const hb = startHeartbeat(step);
    const t0 = Date.now();

    // All N students start at once. A staggered ramp would be gentler and less
    // honest -- the real arrival pattern is a lecture ending and everyone
    // opening the link at the same moment.
    await Promise.all(Array.from({ length: N }, (_, i) => runStudent(step, i + 1)));

    const wall = Date.now() - t0;
    hb.stop();

    // AUDIT: integrity is sampled only after a settle window, NOT immediately.
    // Summit persists turns fire-and-forget (db.recordChatExchange), so a check
    // that runs the instant the last HTTP response lands races writes that are
    // still in flight -- and the SAME condition then reports clean at one
    // concurrency and corrupt at the next, purely on timing. That produced a
    // false countDrift finding on the first run of this harness. A corruption
    // claim has to survive the writes finishing, or it is measuring the harness.
    await sleep(SETTLE_MS);

    const lag = hb.lags.filter((l) => l >= 0).sort((a, b) => a - b);
    const refused = hb.lags.filter((l) => l < 0).length;
    const phases = phaseTally();
    const completed = (phases.probe_v2_report || 0) + (phases.probe_v2_incomplete || 0);
    const perKind = summarize(step);
    const integrity = integrityChecks();

    results.push({ N, wall, completed, perKind, integrity, lag, refused, phases });

    console.log(`── ${step} ${'─'.repeat(52)}`);
    console.log(`   wall ${(wall / 1000).toFixed(1)}s   terminal ${completed}/${N}   `
      + `throughput ${(N / (wall / 1000)).toFixed(1)} students/s`);
    console.log(`   phases      ${JSON.stringify(phases)}`);
    for (const [kind, s] of Object.entries(perKind)) {
      const fail = s.failed ? `  FAILED ${s.failed} ${JSON.stringify(s.reasons)}` : '';
      console.log(`   ${kind.padEnd(7)} n=${String(s.n).padEnd(5)} p50 ${ms(s.p50).padEnd(8)} p95 ${ms(s.p95).padEnd(8)} max ${ms(s.max).padEnd(8)}${fail}`);
    }
    console.log(`   event loop  p50 ${ms(percentile(lag, 0.5))}  p95 ${ms(percentile(lag, 0.95))}  max ${ms(lag[lag.length - 1] || 0)}`
      + (refused ? `  REFUSED ${refused}` : ''));
    const bad = Object.entries(integrity).filter(([, v]) => v > 0);
    console.log(`   integrity   ${bad.length ? `CORRUPTION: ${JSON.stringify(Object.fromEntries(bad))}` : 'clean'}`);
    console.log('');
  }

  // ---- Recovery -------------------------------------------------------
  // After the surge, does the system settle on its own, or stay wedged? A pile
  // of permanently stranded sessions is the silent, expensive failure.
  console.log(`Idling ${RECOVERY_WAIT_MS / 1000}s to watch recovery...`);
  const stuckBefore = integrityChecks().stuckScoring;
  await sleep(RECOVERY_WAIT_MS);
  const stuckAfter = integrityChecks().stuckScoring;
  console.log(`   sessions stuck in probe_v2_scoring: ${stuckBefore} -> ${stuckAfter} after idle`);
  console.log(stuckAfter > 0
    ? '   THESE DO NOT SELF-HEAL. Only a learner polling /result recovers one;\n'
      + '   a closed tab stays unscored forever.'
    : '   Recovered without intervention.');

  // ---- The knee -------------------------------------------------------
  console.log('');
  console.log('KNEE');
  const clean = results.filter((r) => r.completed === r.N
    && Object.values(r.integrity).every((v) => v === 0));
  const best = clean.length ? clean[clean.length - 1].N : null;
  const firstBad = results.find((r) => r.completed < r.N
    || Object.values(r.integrity).some((v) => v > 0));
  console.log(`   highest fully-clean concurrency: ${best === null ? 'none' : best}`);
  if (firstBad) {
    const corrupted = Object.entries(firstBad.integrity).filter(([, v]) => v > 0);
    console.log(`   first degradation at N=${firstBad.N}: `
      + `${firstBad.N - firstBad.completed} incomplete`
      + (corrupted.length ? `, CORRUPTION ${JSON.stringify(Object.fromEntries(corrupted))}` : ', no corruption (slow only)'));
  } else {
    console.log('   no degradation observed across the ramp');
  }
  console.log('');
  console.log('Remember: mock mode returns instantly. Timeout, lease-expiry and');
  console.log('queue-depth bugs need the Ollama tier before any of this is complete.');
}

main().catch((err) => {
  console.error('loadtest failed:', err.message);
  process.exit(1);
});
