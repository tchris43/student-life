#!/usr/bin/env node
// =====================================================================
// jev-scorer-replay.js — run stored probe sessions through the Jev scorer (#378, #392)
// =====================================================================
// IN ONE LINE: read sessions (or planted cases), score them the Jev way, print the Jev
// numbers beside the numbers the live (Aug 3) scorer stored. WRITES NOTHING to Summit.
//
// USAGE
//   node scripts/jev-scorer-replay.js --session probe-v2-7a609910 [--session ...]
//   node scripts/jev-scorer-replay.js --recent 20
//   node scripts/jev-scorer-replay.js --planted            # replay_cases agent='jev_scorer'
//   flags: --db prod|staging (default prod)   --live (real Jev)   --repeat N   --out <file>
//   An id may be a prefix (Scott quotes them as "probe-v2-7a609910…").
//
// FAKE BY DEFAULT. Without --live, Jev is lib/jev.js's mock: every answer is 0.5, so
// every link lands "uncertain" and every score is 0. That run proves the PLUMBING and
// nothing about scoring. Never read a fake run's numbers as a result.
//
// PRIVACY LOCK (#392 item 4: real Jev on NON-STUDENT sessions only). --live refuses any
// session whose owner is not on JEV_REPLAY_ALLOW_EMAILS (comma-separated regexes, kept
// in the gitignored .env so no address lands in the repo). Planted cases are made-up
// text and always allowed. JEV_REPLAY_REAL_STUDENTS_OK=1 lifts the lock; set it only
// after Taylor rules on TypeSafe's retention terms (ruling #153, ticket A3).
// Everything sent is de-identified at the door (lib/jev-deidentify.js).
//
// COST. Jev bills per input token and TypeSafe has not given us a price, so this prints
// what it SENT (calls, characters) for a cost estimate once one exists.
//
// READS: --db prod → SUPABASE_URL/SUPABASE_SERVICE_KEY (.env);
//        --db staging → PILOT_DB_URL/PILOT_DB_SERVICE_KEY (.env.pilot);
//        planted cases → SUPABASE_TODOS_URL/SUPABASE_TODOS_SERVICE_KEY. Read-only.
// =====================================================================
'use strict';

const fs = require('node:fs');
const { withFullSeeds } = require('../lib/probe/jev-replay-seeds.js');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

function parseArgs(argv) {
  const out = { sessions: [], recent: null, planted: false, live: false, out: null, db: 'prod', repeat: 1 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--session') out.sessions.push(argv[++i]);
    else if (a === '--recent') out.recent = Number(argv[++i]);
    else if (a === '--planted') out.planted = true;
    else if (a === '--live') out.live = true;
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--db') out.db = argv[++i];
    else if (a === '--repeat') out.repeat = Math.max(1, Number(argv[++i]) || 1);
    else throw new Error(`unknown flag ${a}`);
  }
  if (!out.sessions.length && !out.recent && !out.planted) throw new Error('give --session <id>, --recent <n> or --planted');
  if (!['prod', 'staging'].includes(out.db)) throw new Error('--db is prod or staging');
  return out;
}

function readPilotEnv() {
  const file = path.join(__dirname, '..', '.env.pilot');
  if (!fs.existsSync(file)) throw new Error('--db staging needs .env.pilot');
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
}

function summitClient(db) {
  const { createClient } = require('@supabase/supabase-js');
  const [url, key] = db === 'staging'
    ? (() => { const p = readPilotEnv(); return [p.PILOT_DB_URL, p.PILOT_DB_SERVICE_KEY]; })()
    : [process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY];
  return createClient(url, key, { auth: { persistSession: false } });
}

// Owner check for --live. Returns { allowed, names } — names feed the de-identifier.
async function ownerOf(supa, s) {
  const names = [s.tester_name].filter(Boolean);
  if (!s.user_id) return { allowed: false, names, why: 'no owner' };
  const { data } = await supa.auth.admin.getUserById(s.user_id);
  const user = data && data.user;
  const email = (user && user.email) || '';
  const meta = (user && user.user_metadata) || {};
  for (const k of ['full_name', 'name', 'display_name']) if (typeof meta[k] === 'string') names.push(meta[k]);
  if (email) names.push(email.split('@')[0].replace(/\+.*$/, ''));
  const allow = String(process.env.JEV_REPLAY_ALLOW_EMAILS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const allowed = allow.some((re) => new RegExp(re, 'i').test(email));
  return { allowed, names, why: allowed ? null : 'owner not on JEV_REPLAY_ALLOW_EMAILS' };
}

async function loadPlanted() {
  const { createClient } = require('@supabase/supabase-js');
  const todos = createClient(process.env.SUPABASE_TODOS_URL, process.env.SUPABASE_TODOS_SERVICE_KEY, { auth: { persistSession: false } });
  const { data, error } = await todos.from('replay_cases').select('*').eq('agent', 'jev_scorer').eq('active', true).order('case_key');
  if (error) throw new Error(`planted cases: ${error.message}`);
  return data.map((c) => ({ ...c, fixture: JSON.parse(c.fixture) }));
}

// Compare a planted case's expectations with the scorer's verdicts.
// expect_json: { links: { unit: { step_key: 'produced' | 'not_produced' } }, not_asked?: [unit] }
function checkPlanted(expect, r) {
  const misses = [];
  for (const [unit, steps] of Object.entries((expect && expect.links) || {})) {
    const pr = r.principleResults.find((p) => p.unit_id === unit);
    for (const [step, want] of Object.entries(steps)) {
      const v = pr && pr.stepVerdicts.find((x) => x.step_key === step);
      const got = v ? v.verdict : 'missing';
      const ok = want === 'produced' ? got === 'produced' : got !== 'produced';
      if (!ok) misses.push({ unit, step, want, got, p: v ? v.p : null });
    }
  }
  for (const unit of (expect && expect.not_asked) || []) {
    if (!r.lecture.partial_evidence.some((x) => x.principle_id === unit)) misses.push({ unit, want: 'not_asked', got: 'asked' });  // expect_json key stays not_asked: it names the planted case's seed, not a row state
  }
  return misses;
}

const sentChars = (calls) => calls.reduce((s, c) => s + (c.chars_sent || 0), 0);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.live) process.env.TEST_MOCK_ANTHROPIC = '1';   // lib/jev.js mock: no network, no key

  const { jevAsk } = require('../lib/jev.js');
  const { scoreSessionWithJev } = require('../lib/probe/jev-score-session.js');
  const { loadScorerBank, readJevScorerConfig } = require('../lib/probe/jev-scorer.js');
  const bank = loadScorerBank();
  const cfg = readJevScorerConfig(process.env);
  // Wrap the door to count what was sent (characters of history + problem + questions).
  const countingAsk = (calls) => async (questions, input, opts) => {
    const chars = JSON.stringify({ questions, history: input.history, problem: input.problem }).length;
    calls.push({ chars_sent: chars });   // one entry per call, in call order (matches r.jevCalls)
    return jevAsk(questions, input, opts);
  };

  const supa = (args.sessions.length || args.recent) ? summitClient(args.db) : null;
  const jobs = [];   // { label, sessionId, transcript, payload, knownNames, stored, expect }

  // ── stored sessions ──
  const cols = 'session_id, user_id, tester_name, material_id, probe_lecture_score, probe_principle_gaps, probe_gap_classes, created_at';
  let rows = [];
  for (const id of args.sessions) {
    const { data, error } = await supa.from('sessions').select(cols).like('session_id', `${id}%`).limit(5);
    if (error) throw new Error(`session lookup ${id}: ${error.message}`);
    if (!data.length) console.error(`no session matches ${id}`);
    if (data.length > 1) console.error(`${id} matches ${data.length} sessions — using all of them`);
    rows.push(...data);
  }
  if (args.recent) {
    const { data, error } = await supa.from('sessions').select(cols)
      .not('probe_lecture_score', 'is', null).order('created_at', { ascending: false }).limit(args.recent);
    if (error) throw new Error(`recent lookup: ${error.message}`);
    rows.push(...data);
  }
  for (const s of rows) {
    const owner = await ownerOf(supa, s);
    if (args.live && !owner.allowed && process.env.JEV_REPLAY_REAL_STUDENTS_OK !== '1') {
      console.error(`REFUSED ${s.session_id}: ${owner.why}. --live runs on non-student sessions only (#392).`);
      continue;
    }
    const { data: mat } = await supa.from('probe_materials').select('probe_payload').eq('material_id', s.material_id).maybeSingle();
    const { data: msgs } = await supa.from('messages').select('id, role, content, principle_id').eq('session_id', s.session_id)
      .order('timestamp', { ascending: true }).order('id', { ascending: true });
    jobs.push({
      label: s.session_id, sessionId: s.session_id, payload: mat && mat.probe_payload, knownNames: owner.names,
      transcript: (msgs || []).map((m) => ({ id: m.id, role: m.role, content: m.content, principleId: m.principle_id ?? null })),
      stored: { lecture_score: s.probe_lecture_score, principle_gaps: s.probe_principle_gaps, gap_classes: s.probe_gap_classes },
    });
  }

  // ── planted cases (made-up text on a real material) ──
  if (args.planted) {
    const cases = await loadPlanted();
    const byDb = {};
    for (const c of cases) {
      const db = c.fixture.db || 'prod';
      byDb[db] = byDb[db] || summitClient(db);
      const { data: mat } = await byDb[db].from('probe_materials').select('probe_payload').eq('material_id', c.fixture.material_id).maybeSingle();
      if (!mat) { console.error(`planted ${c.case_key}: material ${c.fixture.material_id} not found on ${db}`); continue; }
      // Score only the units the case is about, so a planted case costs a few calls.
      const units = new Set(c.fixture.units || []);
      const payload = units.size
        ? { ...mat.probe_payload, decomposition: mat.probe_payload.decomposition.filter((n) => units.has(n.unit_id)) }
        : mat.probe_payload;
      jobs.push({
        label: `planted:${c.case_key}`, sessionId: `planted-${c.case_key}`, payload, knownNames: [],
        transcript: withFullSeeds(c.fixture.transcript.map((m, i) => ({ id: i + 1, principleId: null, ...m })), payload),
        stored: null, expect: c.expect_json,
      });
    }
  }

  // ── score each (×repeat, for the same-result-twice check) ──
  const results = [];
  for (const job of jobs) {
    const out = { label: job.label, stored: job.stored, runs: [] };
    for (let rep = 0; rep < args.repeat; rep += 1) {
      const calls = [];
      const run = {};
      try {
        const started = Date.now();
        const r = await scoreSessionWithJev(
          { sessionId: job.sessionId, transcript: job.transcript, payload: job.payload, knownNames: job.knownNames },
          { jevAsk: countingAsk(calls), bank, cfg },
        );
        run.wall_ms = Date.now() - started;
        if (r.fallback) run.fallback = r.fallback;
        else {
          for (let i = 0; i < r.jevCalls.length; i += 1) r.jevCalls[i].chars_sent = (calls[i] || {}).chars_sent;
          Object.assign(run, {
            lecture: r.lecture,
            principles: r.principleResults.map((p) => ({
              unit_id: p.unit_id, k: p.k, n: p.n, score: p.score, gapClass: p.gapClass, partial: p.partial,
              nMismatch: p.nMismatch, steps: p.stepVerdicts,
            })),
            jev_ms: r.jevMs, jev_calls: r.jevCalls.length, chars_sent: sentChars(r.jevCalls), slice: r.slice,
            calls: r.jevCalls.map((c) => ({ unit_id: c.unit_id, latency_ms: c.latency_ms, request_id: c.request_id, model_reported: c.model_reported, turns_sent: c.turns_sent, chars_sent: c.chars_sent, answers: c.answers })),
          });
          if (job.expect) run.misses = checkPlanted(job.expect, r);
        }
      } catch (e) {
        run.error = e && e.message;
      }
      out.runs.push(run);
    }
    if (out.runs.length > 1) {
      const sig = (r) => JSON.stringify(r.principles ? r.principles.map((p) => [p.unit_id, p.steps.map((s) => s.verdict), p.gapClass]) : r);
      out.same_every_run = out.runs.every((r) => sig(r) === sig(out.runs[0]));
    }
    results.push(out);
  }

  // ── report ──
  const mode = args.live ? `LIVE Jev (${cfg.model})` : 'FAKE Jev — plumbing only, numbers mean nothing';
  console.log(`\nJev scorer replay — ${mode} — θ ${cfg.theta} — links: ${cfg.linkScope}\n`);
  console.log('session / case                             aug3  jev   calls  jev_ms  chars   note');
  for (const r of results) {
    const run = r.runs[0];
    const note = run.error ? `ERROR ${run.error}` : run.fallback ? `fallback: ${run.fallback}`
      : [run.misses ? (run.misses.length ? `MISSES ${run.misses.length}` : 'planted ok') : '',
        run.lecture && run.lecture.partial_evidence.length ? `partial evidence: ${run.lecture.partial_evidence.map((x) => x.principle_id).join(' ')}` : '',
        r.same_every_run === false ? 'DIFFERS ON REPEAT' : ''].filter(Boolean).join('; ');
    console.log(`${r.label.slice(0, 42).padEnd(43)}${String(r.stored ? r.stored.lecture_score ?? '—' : '—').padEnd(6)}${String(run.lecture ? run.lecture.lecture_score ?? '—' : '—').padEnd(6)}${String(run.jev_calls ?? '—').padEnd(7)}${String(run.jev_ms ?? '—').padEnd(8)}${String(run.chars_sent ?? '—').padEnd(8)}${note}`);
  }
  const totals = results.flatMap((r) => r.runs).reduce((t, x) => ({ calls: t.calls + (x.jev_calls || 0), chars: t.chars + (x.chars_sent || 0), ms: t.ms + (x.jev_ms || 0) }), { calls: 0, chars: 0, ms: 0 });
  console.log(`\nTOTAL: ${totals.calls} Jev calls, ${totals.chars} characters sent (~${Math.round(totals.chars / 4)} tokens), ${totals.ms} ms in Jev`);
  const outFile = args.out || path.join(__dirname, '..', 'experiments', 'jev-scorer', 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}${args.live ? '' : '-FAKE'}.json`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  // No transcript text is written: links, probabilities, timings and turn counts only.
  fs.writeFileSync(outFile, JSON.stringify({ mode, cfg, results }, null, 2));
  console.log(`wrote ${outFile}`);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { checkPlanted };
