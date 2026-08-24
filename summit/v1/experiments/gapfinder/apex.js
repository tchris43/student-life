#!/usr/bin/env node
// apex.js — CAN THE PROBER BE MADE TO OPEN AT THE APEX, AND DID IT?
//
//   node experiments/gapfinder/apex.js --dry-run          # build everything, call nothing
//   node experiments/gapfinder/apex.js                    # baseline: the live prompt
//   node experiments/gapfinder/apex.js --variants apexA    # a candidate edit
//   node experiments/gapfinder/apex.js --validate          # label RECORDED openings instead
//
// WHY THIS EXISTS. `gap_finder_intent_spec.md` v2 says the scan opens at the apex
// of each dependency cluster; `lib/probe-apex.js` now computes those apexes; the
// Prober has never been told about them. Before that prompt edit is written, the
// BEFORE-number has to exist, or its after-number means nothing (CLAUDE.md,
// "Prompt edits — technique first, replay-tested").
//
// WHAT IT MEASURES. One turn: the opening. Cut the recorded session after
// "Begin." and ask for the first question, then ask which concept that question
// probes and check it against the apex list. The opening is where an apex rule
// bites hardest and it is the one turn that needs no simulated learner — the
// prefix is identical for every arm, so arms are comparable by construction.
//
// WHAT IT DOES NOT MEASURE. Whether the WHOLE scan walks apex-first. That needs a
// simulated learner, because a changed question changes every later answer, and a
// fabricated learner would be measuring the fabrication. Single-turn is the honest
// limit of replay here. Full-scan behaviour is only visible in production.
//
// ISOLATION (identical posture to replay.js): variants are read from
// experiments/gapfinder/variants/*.md ONLY. Nothing writes to summit/v1/prompts/
// or to prompt_drafts. The API is called directly — no server, no session row, no
// messages row. Every result records the prompt's sha256.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const probeV2 = require('../../lib/probe-v2.js');
const probeApex = require('../../lib/probe-apex.js');

const DIR = __dirname;
const VARIANT_DIR = path.join(DIR, 'variants');
const FIXTURE_DIR = path.join(DIR, 'fixtures');
const RESULTS_DIR = path.join(DIR, 'results');

// Must match production or the number says nothing about live behaviour — the same
// trap that cost a day of measurement on 2026-08-13 (see replay.js's note).
const DEFAULT_MODEL = process.env.PROBER_MODEL || 'claude-sonnet-4-6';
const MAX_TOKENS = 1500;

// The label step. One judgment, one token out, deliberately given the concept list
// so it PICKS rather than describes.
//
// AUDIT: this is an LLM judgment inside a measurement, so a mislabel corrupts the
// metric rather than failing loudly. It is narrow on purpose (pick an id or NONE,
// no reasoning, no prose), and `--validate` exists so its labels can be read
// against the recorded openings before any number from it is believed. Per
// CLAUDE.md's LLM-judgment rule, treat the apex rate as unproven until that
// spot-check has been eyeballed once.
const LABEL_MODEL = 'claude-haiku-4-5-20251001';
const LABEL_PROMPT = `You are labelling one question from a diagnostic scan.

You will be given a numbered list of concepts from a course map, then one question a diagnostic asked a learner.

Decide which SINGLE concept the question is probing. Judge by what the learner would have to reason about to answer it — not by which words happen to appear.

Answer with exactly the concept's id and nothing else. If the question probes none of them, or is pure setup with nothing being asked, answer exactly: NONE`;

function sha(t) { return crypto.createHash('sha256').update(t).digest('hex').slice(0, 12); }

// FRESHNESS GUARD. `live` is a SNAPSHOT of the shipped prompt, and a snapshot goes
// stale in silence — the copy in this directory was 151 characters behind
// prompts/agent_gapfinder.md when this rig was written (four paragraphs of Scott's
// "stop announcing the mark" edits, made after the 2026-08-07 snapshot). A
// baseline that is not what shipped makes every after-number meaningless, which is
// the same class of error as replaying against a model production never ran.
//
// Every fixture here is gapfinder mode, and resolveProberPrompt(server.js) loads
// prompts/agent_gapfinder.md for it — the FILE, not a DB row: loadActivePromptFor
// reads livePromptPath(agent) unless the browser opted into dev drafts, which no
// replay does.
const LIVE_PROMPT_FILE = path.join(__dirname, '..', '..', 'prompts', 'agent_gapfinder.md');

function assertBaselineFresh() {
  const snap = path.join(VARIANT_DIR, 'live.md');
  if (!fs.existsSync(snap) || !fs.existsSync(LIVE_PROMPT_FILE)) return;
  const a = fs.readFileSync(snap, 'utf8');
  const b = fs.readFileSync(LIVE_PROMPT_FILE, 'utf8');
  if (a === b) return;
  throw new Error(
    `variants/live.md is ${a.length}c but prompts/agent_gapfinder.md is ${b.length}c — `
    + 'the baseline is stale. Refresh it (cp prompts/agent_gapfinder.md '
    + 'experiments/gapfinder/variants/live.md) before measuring anything against it.');
}

function loadVariants(only) {
  const names = only
    ? only.split(',').map((s) => s.trim()).filter(Boolean)
    : ['live'];      // DEFAULT IS THE BASELINE. No arm runs unless it is asked for.
  return names.map((name) => {
    const file = path.join(VARIANT_DIR, `${name}.md`);
    if (!fs.existsSync(file)) throw new Error(`no such variant: ${file}`);
    const text = fs.readFileSync(file, 'utf8');
    const metaFile = path.join(VARIANT_DIR, `${name}.meta.json`);
    const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
    return { name, text, meta, sha: sha(text) };
  });
}

function loadFixtures() {
  return fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.json')).map((f) => {
    const fx = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8'));
    fx.file = f;
    return fx;
  });
}

// ── the pure part, so the arithmetic is testable without an API key ──

// scoreOpening — where did the opening land, relative to the map's tops?
//
// `rank` is 1-based among apexes ordered by reach, so rank 1 means the opening
// hit the single highest-leverage top. `share` is the fraction of the map the
// chosen concept speaks for, which is comparable ACROSS materials where rank is
// not: rank 1 of 3 on a ten-concept ladder and rank 1 of 15 on a fan are not the
// same achievement.
function scoreOpening(analysis, pickedId, payload) {
  const apexes = (analysis && analysis.apexes) || [];
  const idx = apexes.findIndex((a) => a.id === pickedId);
  const picked = idx >= 0 ? apexes[idx] : null;
  const reach = picked ? picked.reach : reachOfNonApex(payload, pickedId);
  return {
    pickedId: pickedId || null,
    isApex: idx >= 0,
    rank: idx >= 0 ? idx + 1 : null,
    apexCount: apexes.length,
    reach,
    maxReach: analysis ? analysis.maxReach : 0,
    share: analysis && analysis.conceptCount
      ? Math.round((reach / analysis.conceptCount) * 100) / 100
      : 0,
  };
}

// A non-apex pick still has a reach, and reporting it is the point: "opened at a
// leaf" and "opened one rung below the top" are different failures, and only the
// second one is nearly right.
//
// It has to walk the graph rather than look the id up in `analysis.apexes` — a
// non-apex is BY DEFINITION not in that list, so the lookup version returned 0 for
// every miss and made a near-miss indistinguishable from a leaf. Caught by the
// test below, which is what the test is for.
function reachOfNonApex(payload, pickedId) {
  if (!payload || !pickedId) return 0;
  const concepts = (payload.principle_hierarchy || []).map(probeApex.pickConcept).filter(Boolean);
  if (!concepts.some((c) => c.id === pickedId)) return 0;      // a label the model invented
  const graph = probeApex.buildGraph(concepts, payload.principle_hierarchy);
  return probeApex.reachOf(pickedId, graph);
}

// The opening prefix. Every recorded session starts with the same literal user
// turn, so the arms share a byte-identical prefix and nothing but the system
// prompt differs.
function openingMessages(fx, variant) {
  const clientMessages = [{ role: 'user', content: 'Begin.' }];
  // Production's own builder + seal, so the answer key is stripped at the same
  // chokepoint the server uses. keepBridge=false: the opening never gets a bridge.
  const messages = probeV2.buildProberMessages(fx.payload, clientMessages, fx.probeConfig, false, false, false);
  // THE ARM'S DATA HALF. An apex arm gets <scan_order> appended to the FIRST user
  // message's blocks, where production would put it: per-material, stable for the
  // session, and therefore cached with the payload rather than re-sent per turn.
  // Arms without the flag are byte-identical to today, so the two arms differ by
  // the block plus one sentence and nothing else.
  if (variant && variant.meta && variant.meta.scanOrder) {
    const block = probeApex.formatScanOrder(fx.payload);
    if (block) messages[0].content.push({ type: 'text', text: block });
  }
  return messages;
}

// THE PREDICTED REGRESSION, checked deterministically. Handing a model a ranked
// list invites it to read the list out — "first I'll look at X, then Y" — which is
// exactly the announcing behaviour Scott spent four paragraphs removing this month.
// The edit forbids it in words; this is what checks whether the words held.
//
// Counts concept labels OTHER than the one being probed that appear in the opening.
// Crude on purpose: a false positive is cheap (Taylor reads the turn), a missed
// recital is not.
function recitalCheck(fx, question, pickedId) {
  const lower = (question || '').toLowerCase();
  const hits = [];
  for (const n of (fx.payload.principle_hierarchy || [])) {
    if (!n || !n.id || !n.label || n.id === pickedId) continue;
    // The distinctive head of a label — enough to be a name, short enough that a
    // shared ordinary word ("the recursive case") does not fire on every turn.
    const head = n.label.split(/[:(—]/)[0].trim().toLowerCase();
    if (head.length >= 12 && lower.includes(head)) hits.push(n.id);
  }
  return hits;
}

// No [SCAN STATE] line at the opening: probe_state holds no principle_id yet, and
// buildScanStateLine returns null for exactly that case. Asserted rather than
// assumed, because silently injecting one would replay a context production never
// has at turn one.
function assertNoScanState() {
  const line = probeV2.buildScanStateLine({ probes: 0 });
  if (line !== null) throw new Error('buildScanStateLine no longer returns null at the opening — apex.js needs updating');
}

function conceptList(analysis, fx) {
  const apexIds = new Set(analysis.apexes.map((a) => a.id));
  return (fx.payload.principle_hierarchy || [])
    .filter((n) => n && n.id && n.label)
    .map((n) => `${n.id}: ${n.label}${apexIds.has(n.id) ? '' : ''}`)   // no apex hint — it must not leak into the label step
    .join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const has = (k) => argv.includes(k);
  const dryRun = has('--dry-run');
  const validate = has('--validate');

  assertNoScanState();
  assertBaselineFresh();
  const variants = loadVariants(arg('--variants'));
  const fixtures = loadFixtures();

  console.log(`\napex rig — ${fixtures.length} fixtures x ${variants.length} variant(s)`
    + `${dryRun ? '  [DRY RUN — no API calls]' : ''}${validate ? '  [VALIDATE — labelling recorded openings]' : ''}\n`);

  // The map read first: it is worth printing even on a dry run, because it says
  // which fixtures can even show a difference. A one-apex map cannot.
  const rows = [];
  for (const fx of fixtures) {
    const a = probeApex.analyzeMap(fx.payload);
    rows.push({
      fixture: (fx.materialTitle || fx.file).slice(0, 28),
      concepts: a.conceptCount,
      apexes: a.apexes.length,
      maxReach: a.maxReach,
      shape: a.shape,
      topApex: a.apexes.length ? `${a.apexes[0].id}(${a.apexes[0].reach})` : '—',
    });
    fx._analysis = a;
  }
  console.table(rows);

  const run = {
    startedAt: new Date().toISOString(),
    model: DEFAULT_MODEL,
    labelModel: LABEL_MODEL,
    mode: validate ? 'validate' : 'generate',
    variants: variants.map((v) => ({ name: v.name, sha: v.sha, chars: v.text.length })),
    results: [],
  };

  if (dryRun) {
    for (const fx of fixtures) {
      const msgs = openingMessages(fx);
      const chars = JSON.stringify(msgs).length;
      console.log(`  ${fx.file} — ${msgs.length} message(s), ${chars}c payload, `
        + `${fx._analysis.apexes.length} apexes`);
    }
    console.log(`\nvariants: ${variants.map((v) => `${v.name}@${v.sha} (${v.text.length}c)`).join(', ')}`);
    console.log('dry run complete — nothing was sent.\n');
    return;
  }

  const Anthropic = require('@anthropic-ai/sdk').default;
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const label = async (fx, question) => {
    const resp = await client.messages.create({
      model: LABEL_MODEL, max_tokens: 24,
      system: LABEL_PROMPT,
      messages: [{ role: 'user', content: `CONCEPTS:\n${conceptList(fx._analysis, fx)}\n\nQUESTION:\n${question}` }],
    });
    const out = (resp.content.find((c) => c.type === 'text') || {}).text || '';
    const first = out.trim().split(/\s+/)[0].replace(/[^\w-]/g, '') || 'NONE';
    // VALIDATE THE LABEL AGAINST THE MAP. Caught by the first --validate run: the
    // labeller sometimes answers in prose despite the instruction, and taking the
    // leading token then yielded "The", which scored silently as an ordinary miss.
    // A label that names no real concept is a LABELLER failure and must be visible
    // as one, not folded into the result it is supposed to be measuring.
    if (first === 'NONE') return 'NONE';
    const known = new Set((fx.payload.principle_hierarchy || []).map((n) => n && n.id).filter(Boolean));
    if (known.has(first)) return first;
    const ci = [...known].find((id) => id.toLowerCase() === first.toLowerCase());
    return ci || 'UNPARSED';
  };

  for (const fx of fixtures) {
    // VALIDATE reads the opening the live prompt ACTUALLY produced, from the
    // recording, and only labels it. No generation, so it costs one Haiku call per
    // fixture and gives a before-number that is real rather than re-rolled.
    if (validate) {
      const recorded = (fx.messages || []).find((m) => m.role === 'assistant');
      if (!recorded) continue;
      const pickedId = await label(fx, recorded.content);
      const score = scoreOpening(fx._analysis, (pickedId === 'NONE' || pickedId === 'UNPARSED') ? null : pickedId, fx.payload);
      run.results.push({ fixture: fx.file, variant: 'RECORDED', score, question: recorded.content.slice(0, 300) });
      console.log(`  ${fx.file} — recorded opening -> ${pickedId} `
        + `${score.isApex ? `APEX rank ${score.rank}/${score.apexCount}` : 'not an apex'} reach ${score.reach}/${score.maxReach}`);
      continue;
    }

    for (const v of variants) {
      const messages = openingMessages(fx, v);
      try {
        const resp = await client.messages.create({
          model: DEFAULT_MODEL, max_tokens: MAX_TOKENS,
          system: [{ type: 'text', text: v.text, cache_control: { type: 'ephemeral' } }],
          messages,
        });
        const question = (resp.content.find((c) => c.type === 'text') || {}).text || '';
        const pickedId = await label(fx, question);
        const score = scoreOpening(fx._analysis, (pickedId === 'NONE' || pickedId === 'UNPARSED') ? null : pickedId, fx.payload);
        const recited = recitalCheck(fx, question, pickedId);
        run.results.push({ fixture: fx.file, variant: v.name, sha: v.sha, score, recited, question: question.slice(0, 500) });
        console.log(`  ${v.name}/${fx.file} -> ${pickedId} `
          + `${score.isApex ? `APEX rank ${score.rank}/${score.apexCount}` : 'not an apex'} reach ${score.reach}/${score.maxReach}`
          + `${recited.length ? ` RECITED[${recited.join(',')}]` : ''}`);
      } catch (err) {
        run.results.push({ fixture: fx.file, variant: v.name, error: err.message });
        console.log(`  ${v.name}/${fx.file} — ERROR: ${err.message}`);
      }
    }
  }

  // The headline: apex-hit rate per arm, and mean share of the map the opening
  // spoke for. Share is the one that matters — hitting an apex whose reach is 0 is
  // a hit that bought nothing.
  const byArm = new Map();
  for (const r of run.results) {
    if (!r.score) continue;
    const k = r.variant;
    const acc = byArm.get(k) || { n: 0, apex: 0, share: 0, recited: 0 };
    acc.n += 1; acc.apex += r.score.isApex ? 1 : 0; acc.share += r.score.share;
    acc.recited += (r.recited && r.recited.length) ? 1 : 0;
    acc.unparsed += r.score.pickedId === null ? 0 : 0;
    byArm.set(k, acc);
  }
  console.log('');
  console.table([...byArm].map(([arm, a]) => ({
    arm, openings: a.n,
    apexHitRate: `${Math.round((a.apex / a.n) * 100)}%`,
    meanShareOfMap: Math.round((a.share / a.n) * 100) / 100,
    recitedOtherConcepts: `${a.recited}/${a.n}`,
  })));

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const out = path.join(RESULTS_DIR, `apex-${run.startedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(out, JSON.stringify(run, null, 2));
  console.log(`\nwrote ${out}\n`);
}

module.exports = { scoreOpening, openingMessages, conceptList, loadVariants, assertBaselineFresh };

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
