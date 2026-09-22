#!/usr/bin/env node
// =====================================================================
// verify-carve-split.js — does the two-phase carve actually fix it?
// =====================================================================
// IN ONE LINE: run the SINGLE-SHOT carve and the SPLIT carve against the same real
// material, N times each, and print what actually differs — failure rate, wall time,
// and cost.
//
// ==== WHY THIS EXISTS ====
// Every test in tests/verify/probe-carve-split.test.js injects a fake model. They
// prove the orchestration and the assembly; they prove NOTHING about whether the
// split fails less often than the single call, which is the entire claim. That claim
// is about how a real model behaves on a real upload, and the only way to find out is
// to run it.
//
// ⚠ LIVE API. This spends real money on Opus 5 — roughly $1 per single-shot carve and
// a comparable amount per split (the split makes more calls, each much smaller). A
// default run of 3 samples each is therefore ~$6. It is opt-in, excluded from the
// deploy gate, and never run by CI.
//
// ==== WHAT IT DOES NOT DO ====
// It does not judge carve QUALITY. It measures whether a carve came back, how long it
// took, and what it cost. Whether a seed authored per-unit is pedagogically as good as
// one authored with every other seed in view is Scott's question and needs an eval
// over real learner sessions, not this.
//
// ==== USAGE ====
//   ALLOW_LIVE_TESTS=1 node scripts/verify-carve-split.js --material <id> --owner <user_id>
//   ALLOW_LIVE_TESTS=1 node scripts/verify-carve-split.js --file ./sample.txt -n 5
//   ALLOW_LIVE_TESTS=1 node scripts/verify-carve-split.js --file ./sample.txt --only split
//
// Reads the source from the live DB (--material) or from disk (--file). NEVER writes:
// no payload is stored, no material is touched, no status is changed. Safe to run
// against production data because it only reads.
'use strict';

require('dotenv').config();
const fs = require('fs');

const { runProbeCarve } = require('../lib/probe-carve.js');
const { splitCarveDeps } = require('../lib/probe-carve.js');
const { validateProbeCarve } = require('../lib/probe-carve-validate.js');

// ---------------------------------------------------------------------------
// Guard. Same posture as tests/live_verify.sh: a live-API run must be asked for
// explicitly, or someone runs the test suite and spends $6 by accident.
// ---------------------------------------------------------------------------
if (process.env.ALLOW_LIVE_TESTS !== '1') {
  console.error('SKIP: this spends real API money on Opus 5.');
  console.error('  Run: ALLOW_LIVE_TESTS=1 node scripts/verify-carve-split.js --material <id>');
  process.exit(0);
}

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const MATERIAL = arg('--material');
const FILE = arg('--file');
const SAMPLES = parseInt(arg('-n', '3'), 10);
const ONLY = arg('--only');            // 'split' | 'single' | null (both)
const OWNER = arg('--owner');          // required with --material; the read is owner-scoped

async function loadSource() {
  if (FILE) return fs.readFileSync(FILE, 'utf8');
  if (!MATERIAL) {
    console.error('Need --material <material_id> or --file <path>.');
    process.exit(1);
  }
  const db = require('../db.js');
  if (!db.isEnabled()) {
    console.error('Supabase is not configured — use --file instead.');
    process.exit(1);
  }
  // The real read is OWNER-SCOPED (db.js getProbeMaterialSourceText): a material is
  // only reachable by the professor who uploaded it. That is a security property, not
  // an inconvenience, so this script asks for the owner rather than routing around it.
  if (!OWNER) {
    console.error('--material also needs --owner <owner_user_id> (the read is owner-scoped).');
    process.exit(1);
  }
  const text = await db.getProbeMaterialSourceText(MATERIAL, OWNER).catch((e) => {
    console.error('source read failed:', e.message);
    return null;
  });
  if (typeof text !== 'string' || !text.trim()) {
    console.error(`No source text for material ${MATERIAL}.`);
    process.exit(1);
  }
  return text;
}

// One run of one path. Returns a row rather than throwing, because a thrown carve is
// itself a result worth recording — it is one of the failure modes being measured.
async function once(kind, source, callModelWithTool) {
  const started = Date.now();
  // The split is selected by PRESENCE of splitDeps, not by the env flag, so this
  // script can measure both paths in one process without toggling global state —
  // and so a run here cannot accidentally depend on how Render is configured.
  const splitDeps = kind === 'split'
    ? (splitCarveDeps(console) || forceSplitPrompts())
    : null;
  try {
    const out = await runProbeCarve(source, {
      callModelWithTool,
      splitDeps: kind === 'split' ? splitDeps : null,
      logger: { log() {}, warn() {}, error() {} },
    });
    const ms = Date.now() - started;
    if (!out.ok) return { kind, ok: false, reason: out.reason, ms };
    const { valid, errors } = validateProbeCarve(out.payload);
    return {
      kind,
      ok: true,
      ms,
      via: out.via || 'single',
      units: (out.payload.decomposition || []).length,
      chars: JSON.stringify(out.payload).length,
      valid,
      errors: valid ? null : errors,
      // The per-phase breakdown, when the split produced one. This is what turns
      // "the carve took five minutes" into an attributable number.
      phases: out.phases || null,
    };
  } catch (err) {
    return { kind, ok: false, reason: `threw: ${err && err.message}`, ms: Date.now() - started };
  }
}

// The flag may legitimately be off in this environment while we still want to measure
// the split. Load the phase prompts directly rather than making the operator set an
// env var that also changes production behaviour on the next deploy.
function forceSplitPrompts() {
  const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'prompts', f), 'utf8');
  try {
    return {
      structurePrompt: read('agent_probe_structure.md'),
      unitPrompt: read('agent_probe_unit.md'),
      prosePrompt: read('agent_probe_prose.md'),
    };
  } catch (e) {
    console.error('Could not read the split phase prompts:', e.message);
    process.exit(1);
  }
}

function summarise(rows) {
  const ok = rows.filter((r) => r.ok && r.valid);
  const times = ok.map((r) => r.ms).sort((a, b) => a - b);
  const median = times.length ? times[Math.floor(times.length / 2)] : null;
  return {
    runs: rows.length,
    succeeded: ok.length,
    failed: rows.length - ok.length,
    medianMs: median,
    medianSec: median === null ? null : Math.round(median / 1000),
    reasons: rows.filter((r) => !r.ok || !r.valid)
      .map((r) => r.reason || (r.errors && r.errors[0]) || 'invalid'),
    medianUnits: ok.length ? ok.map((r) => r.units).sort((a, b) => a - b)[Math.floor(ok.length / 2)] : null,
  };
}

(async () => {
  const source = await loadSource();
  console.log(`source: ${source.length} chars — ${SAMPLES} sample(s) per path\n`);

  // The real model wrapper, pulled from server.js so this measures the SAME call path
  // production uses (streaming, watchdog, token accounting) rather than a
  // reimplementation that could differ in exactly the way being measured.
  const { callModelWithTool } = require('../server.js');

  const kinds = ONLY ? [ONLY] : ['single', 'split'];
  const results = {};
  for (const kind of kinds) {
    results[kind] = [];
    for (let i = 1; i <= SAMPLES; i += 1) {
      process.stdout.write(`  ${kind} ${i}/${SAMPLES} … `);
      // SEQUENTIAL on purpose: two carves in flight would contend for the same rate
      // limit and the timings would measure the contention, not the carves.
      const row = await once(kind, source, callModelWithTool);
      results[kind].push(row);
      if (row.ok && row.valid) {
        console.log(`ok  ${Math.round(row.ms / 1000)}s  ${row.units} units`);
        const t = row.phases && row.phases.timings;
        if (t) {
          console.log(
            `      structure ${Math.round((t.structure || 0) / 1000)}s`
            + ` · prose ${Math.round((t.prose || 0) / 1000)}s (overlapped)`
            + ` · slowest unit ${Math.round((t.unitsWallMs || 0) / 1000)}s`,
          );
          const slow = (row.phases.unitTimings || []).slice(0, 3)
            .map((u) => `${u.unit} ${Math.round(u.ms / 1000)}s`).join(', ');
          if (slow) console.log(`      slowest units: ${slow}`);
        }
      } else {
        console.log(`FAILED  ${row.reason || (row.errors && row.errors[0])}`);
      }
    }
  }

  console.log('\n================ RESULT ================');
  for (const kind of kinds) {
    const s = summarise(results[kind]);
    console.log(`\n${kind.toUpperCase()}`);
    console.log(`  succeeded     ${s.succeeded}/${s.runs}`);
    console.log(`  median time   ${s.medianSec === null ? 'n/a' : `${s.medianSec}s`}`);
    console.log(`  median units  ${s.medianUnits === null ? 'n/a' : s.medianUnits}`);
    if (s.reasons.length) console.log(`  failures      ${s.reasons.join(', ')}`);
  }

  if (kinds.length === 2) {
    const a = summarise(results.single);
    const b = summarise(results.split);
    console.log('\n---- THE CLAIM ----');
    console.log(`failure rate: single ${a.failed}/${a.runs}  vs  split ${b.failed}/${b.runs}`);
    if (a.medianSec !== null && b.medianSec !== null) {
      console.log(`median time:  single ${a.medianSec}s  vs  split ${b.medianSec}s`);
    }
    console.log(
      '\nHONEST FLOOR: this is a small sample and says nothing about carve QUALITY.\n'
      + 'A difference in failure rate needs more runs than anyone wants to pay for\n'
      + 'before it is real. Treat it as a smoke test that the split works end to end on\n'
      + 'a genuine upload, and read probe_carve_outcomes for the rate that matters.',
    );
  }
  process.exit(0);
})();
