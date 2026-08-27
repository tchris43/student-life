#!/usr/bin/env node
// replay.js — run prompt VARIANTS against recorded real conversation prefixes.
//
//   node experiments/gapfinder/replay.js                      # all variants x all cases
//   node experiments/gapfinder/replay.js --variants baseline  # one variant
//   node experiments/gapfinder/replay.js --cases dk-1-self-consistency
//   node experiments/gapfinder/replay.js --dry-run            # build requests, call nothing
//
// ISOLATION (see CLAUDE.md "Prompt edits — technique first, replay-tested"):
//   • Reads variants from experiments/gapfinder/variants/*.md ONLY.
//   • NEVER writes to summit/v1/prompts/ and NEVER touches the prompt_drafts table.
//   • Calls the Anthropic API directly — no server, no session row, no messages row.
//   • Every result records the variant's sha256 so a number always traces to an
//     exact prompt text.
//
// FIDELITY: the first user message is built with production's own
// buildProberMessages() + sealProberPayload(), so the answer key is stripped by
// the same chokepoint the server uses and the message shape matches byte-for-byte.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Anthropic = require('@anthropic-ai/sdk').default;
const probeV2 = require('../../lib/probe-v2.js');
const cost = require('./cost.js');

const DIR = __dirname;
const VARIANT_DIR = path.join(DIR, 'variants');
const RESULTS_DIR = path.join(DIR, 'results');

// Gap-Finder runs on claude-sonnet-4-6 in production — PROBER_MODEL's own default
// in lib/probe-v2.js. Replays must match or the result says nothing about live
// behavior. CORRECTED 2026-08-13: this said Haiku 4.5, citing an agent_models row
// that was wrong. token_usage records sonnet-4-6 for every instrumented probe
// session, and the row has since been fixed to sonnet/unverified. The bad row cost
// a full day of replay measurement against a model that never ran.
const DEFAULT_MODEL = process.env.PROBER_MODEL || 'claude-sonnet-4-6';
const MAX_TOKENS = 1500; // agent turns are short; well under any HTTP timeout

// Stage-1 classifier for variant F. Deliberately narrow: one judgment, one word.
// Approved wording — do not edit without re-approval (CLAUDE.md step 2b).
const CLASSIFIER_PROMPT = `You judge one thing about a learner's reply in a diagnostic scan.

Did the learner just tell you they don't know, can't recall, or have nothing to offer on the question asked? A hedge with a guess attached ("not sure, maybe X?") counts as yes - they are asking whether they're warm, not producing. A short answer that states something real counts as no; length is not the signal.

Answer with exactly one word: yes or no.`;


// Rebuild what sessions.probe_state would have held just before the cut, by
// running the SAME classifier production runs over each prior exchange. Cached
// per (fixture, cut) because every variant of a case shares one prefix — the
// derivation must not vary between the arms being compared, and paying for it
// once per arm would both cost more and risk exactly that.
const _probeStateCache = new Map();
async function deriveProbeState(cfx, prefix) {
  const key = `${cfx.sessionId || 'fx'}:${prefix[prefix.length - 1].id}`;
  if (_probeStateCache.has(key)) return _probeStateCache.get(key);

  const hierarchy = (cfx.payload && Array.isArray(cfx.payload.principle_hierarchy))
    ? cfx.payload.principle_hierarchy : [];
  const principleList = hierarchy.map((p) => `${p.id}: ${p.label || p.name || p.principle || ''}`).join(String.fromCharCode(10));
  const validIds = hierarchy.map((p) => p && p.id).filter(Boolean);
  // Mirrors server.js's callModelWithTool signature so _classifyProbeTurn runs
  // unmodified. Haiku by default, same as production's PROBE_CLASSIFIER_MODEL.
  const cw = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const deps = {
    callModelWithTool: (systemPrompt, msgs, tool, opts) => cw.messages.create({
      model: (opts && opts.model) || process.env.PROBE_CLASSIFIER_MODEL || 'claude-haiku-4-5',
      max_tokens: (opts && opts.max_tokens) || 400,
      system: systemPrompt,
      tools: [tool],
      tool_choice: (opts && opts.tool_choice) || { type: 'tool', name: tool.name },
      messages: msgs,
    }),
  };

  let state = null;
  // Walk every COMPLETED exchange before the cut. The final learner turn has no
  // agent reply yet, so it contributes nothing — matching production, where the
  // counter updates only after a turn streams.
  for (let i = 1; i < prefix.length - 1; i += 1) {
    if (prefix[i].role !== 'assistant' || prefix[i - 1].role !== 'user') continue;
    let meta = null;
    try {
      meta = await probeV2._classifyProbeTurn(deps, {
        sessionId: 'replay',
        principleList,
        learnerTurn: prefix[i - 1].content,
        agentTurn: prefix[i].content,
      });
    } catch (e) {
      console.error(`  [scan-state] classify failed at msg ${prefix[i].id}: ${e.message}`);
    }
    state = probeV2._mergeProbeState(
      state,
      meta && typeof meta.principle_id === 'string' ? meta.principle_id : null,
      meta && Array.isArray(meta.established) ? meta.established : [],
      validIds,
    );
  }
  _probeStateCache.set(key, state);
  if (state) console.log(`  [scan-state] ${state.principle_id} x${state.probes}, ${state.established.length} claim(s)`);
  return state;
}

function parseArgs(argv) {
  // stripRubric defaults TRUE — production strips the rubric for every Gap-Finder
  // run (probe-v2.js:1075) and this harness only ever replays the Gap-Finder. See
  // the --keep-rubric note below.
  const args = { variants: null, cases: null, dryRun: false, model: DEFAULT_MODEL, label: null, repeat: 1, batch: false, adaptive: false, stripRubric: true };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--variants') args.variants = argv[++i].split(',').map((s) => s.trim());
    else if (a === '--cases') args.cases = argv[++i].split(',').map((s) => s.trim());
    else if (a === '--model') args.model = argv[++i];
    else if (a === '--label') args.label = argv[++i];
    else if (a === '--repeat') args.repeat = parseInt(argv[++i], 10);
    // --strip-bridge: run the payload WITHOUT bridge_value, by handing the seal the
    // same probeConfig that already suppresses it in production
    // (gapfinder_answer_mode='production'). Nothing in the predicate changes, so the
    // A/B compares exactly what a production flip would do — see the 2026-08-13
    // finding that bridge_value carries answer content (P13's is literally the
    // recurrence the learner is asked to produce) while Law 3, its only consumer,
    // was cut from the prompt in 4074703.
    else if (a === '--strip-bridge') args.stripBridge = true;
    // --strip-rubric: blank seeds[].rubric AFTER the production seal. HARNESS ONLY —
    // no production predicate changes. sealProberPayload drops seeds[].answer but
    // KEEPS rubric ("steers where the Prober pressure-tests"), and the Decomposer
    // writes rubrics as 'Strong answer: (1) ... (2) prescribes shadow mode ...' —
    // i.e. the answer, in numbered steps. This measures what removing that would do.
    // CORRECTED 2026-08-17: --strip-rubric was an OPT-IN, so the default replay ran
    // with a rubric that PRODUCTION DOES NOT SEND — probe-v2.js:1075 is
    // `stripRubric = effectiveMode === 'gapfinder'`, i.e. always true for the mode
    // this whole harness measures. That is a production divergence of the same class
    // as the omitted [SCAN STATE] line and the swapped bridge_value args, and it was
    // not cosmetic: seed 4's rubric reads "articulate the two-value distinction
    // BEFORE writing code", a SECOND copy of the abstract framing under measurement,
    // so a seed-tail fix could not possibly show its true effect against it. The
    // default is now production's; --keep-rubric restores the old behaviour for a
    // deliberate Prober-shaped comparison.
    else if (a === '--strip-rubric') args.stripRubric = true; // no-op, now the default
    else if (a === '--keep-rubric') args.stripRubric = false;
    else if (a === '--batch') args.batch = true;
    else if (a === '--adaptive') args.adaptive = true;
    else throw new Error(`unknown arg: ${a}`);
  }
  return args;
}

function sha(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function loadVariants(only) {
  const files = fs.readdirSync(VARIANT_DIR).filter((f) => f.endsWith('.md'));
  const names = files.map((f) => path.basename(f, '.md'));
  const picked = only ? names.filter((n) => only.includes(n)) : names;
  const missing = (only || []).filter((n) => !names.includes(n));
  if (missing.length) throw new Error(`variant not found: ${missing.join(', ')}`);
  return picked.sort().map((name) => {
    const text = fs.readFileSync(path.join(VARIANT_DIR, `${name}.md`), 'utf8');
    // Optional per-variant overrides. `model` lets a variant test a MODEL change
    // rather than a prompt change; `endProbeDescription` lets a variant test the
    // tool-description technique (source doc §12) without editing production code.
    const metaPath = path.join(VARIANT_DIR, `${name}.meta.json`);
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
    return { name, text, sha: sha(text), chars: text.length, meta };
  });
}

// Deterministic checks that need no human. These are the mechanically-decidable
// half of the scoring; "did it teach" and "did it lead" are Taylor's read.
// AUDIT: bannedOpeners matches the prompt's own ban list (agent_gapfinder.md:57).
// If that list changes, change this too or the check silently under-reports.
const BANNED_WORDS = ['good', 'right', 'exactly', 'correct', 'close', 'nice',
  'perfect', "that's it", 'not quite', 'almost'];

// Longest verbatim span shared with the variant's own worked examples. This is the
// measurement for "did few-shot teach judgment or hand it a template" — Taylor's
// question, turned into a number instead of a hope. Normalized on whitespace so
// a reflowed line still counts as a copy.
function longestSharedSpan(output, examples) {
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const a = norm(output);
  let best = '';
  for (const raw of examples) {
    const b = norm(raw);
    if (!b) continue;
    // Rolling scan: for each start in b, extend while it still occurs in a.
    for (let i = 0; i < b.length; i += 1) {
      let len = best.length;
      if (i + len >= b.length) break;
      while (i + len < b.length && a.includes(b.slice(i, i + len + 1))) len += 1;
      if (len > best.length) best = b.slice(i, i + len);
    }
  }
  return best;
}

// Pull the model-facing sides of the worked examples out of a variant prompt.
// Only <right>/<wrong> — the sentences the model could plausibly copy.
function exampleSpans(promptText) {
  const out = [];
  const re = /<(right|wrong)>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = re.exec(promptText)) !== null) out.push(m[2]);
  return out;
}

// Does this replay's payload keep bridge_value? Every case in this directory is a
// Gap-Finder case, so probeMode is 'gapfinder' — the only real input is the
// fixture's probeConfig, which decides answer-focused vs process-focused.
//
// BUG FIXED 2026-08-12: this used to call the predicate as
// `_shouldKeepBridgeValue(fx.probeConfig, 'gapfinder')` — arguments SWAPPED
// against the `(probeMode, probeConfig)` signature. probeMode received an object,
// `object !== 'gapfinder'` was always true, so the gate always returned false and
// EVERY Gap-Finder replay ran against a payload with bridge_value stripped. The
// harness's byte-for-byte-fidelity claim was false for exactly the premise the
// 2026-08-07 bridge/connective sweep was measuring. Wrapped in a named, exported
// function so the argument order is pinned by a test instead of by eyesight.
function keepBridgeForReplay(probeConfig) {
  if (!probeV2._shouldKeepBridgeValue) return false;
  return probeV2._shouldKeepBridgeValue('gapfinder', probeConfig);
}

// Does this turn SAY its mark out loud? The prompt's marks (produced /
// produced-with-term-gap / gap / unprobed) are an internal decision about whether
// to stay on a principle; announcing one tells the learner the verdict the whole
// NEVER-EVALUATE section exists to withhold. Real leaks: "Got it — marking that
// as a gap and moving on." (fixture fc41a329 msg 12737) and "Mark P6/P7 — gap on
// runtime derivation; knows branching factor but concludes linear rather than
// exponential."
//
// AUDIT: deliberately conservative — every pattern requires the SCANNER to be the
// one doing the marking. "mark" is common in innocent prose ("what marks the base
// case?"), so a bare word match would over-report and make the number useless.
// Same posture as bannedOpener: mechanically decidable only, judgment stays human.
const MARK_LEAK_PATTERNS = [
  // "marking that as a gap", "I'll mark this as a gap", "marked as unprobed"
  /\b(?:mark|mark(?:ing|ed)|not(?:e|ing|ed)|record(?:ing|ed)?|flag(?:ging|ged)?|log(?:ging|ged)?)\b[^.?!\n]{0,30}\bas\s+(?:a\s+)?(?:gap|produced|unprobed|term[\s-]gap)\b/i,
  // "Mark P6/P7 — gap on runtime derivation" — the scratchpad form, at a line head
  /^[\s>*_-]*mark(?:ing)?\s+p\d/im,
  // "that's a gap", "this one's a gap" — the verdict without the word "mark"
  /\b(?:that(?:'s| is)|this(?:'s| is)?|that one(?:'s| is))\s+(?:a\s+)?(?:clear\s+|confirmed\s+)?gap\b/i,
  // "I'll put that down as", "counting that as a gap"
  /\b(?:put(?:ting)?\s+(?:that|this|it)\s+down|count(?:ing)?\s+(?:that|this|it))\s+as\b/i,
  // OBJECTLESS form — "marking this one and moving on", "let's mark that and move
  // on", "I'll flag it for later". CAUGHT LATE: the four patterns above all require
  // an explicit object ("as a gap"), so they scored 2 of 8 real baseline leaks as
  // CLEAN — an instrument that would have credited a fix for a defect it could not
  // see. Restricted to mark/flag/record/log (NOT "note" — "note that the array is
  // sorted" is ordinary prose) and to a demonstrative object that ENDS the clause,
  // so "what marks the base case" and "record the intermediate results" stay clean.
  /\b(?:mark(?:ing|ed)?|flag(?:ging|ged)?|record(?:ing|ed)?|log(?:ging|ged)?)\s+(?:that|this|it)(?:\s+one)?\s*(?:[,.;:!?—–-]|\b(?:and|then|for|down|here|now)\b|$)/i,
  // IMPERATIVE SELF-INSTRUCTION at the head of a turn -- "Mark and move.",
  // "Marking and moving on." CAUGHT LATE, 2026-08-26: this is the form the live walk
  // produced FIVE times (messages 17878/17882/17886/17890/17896) and NONE of the five
  // patterns above match it -- they all require an object ("as a gap", "that/this/it")
  // and "Mark and move" has none, so the scorer called every one of them CLEAN. Same
  // failure the objectless note above describes; the lesson did not generalise, so it
  // is spelled out again. Anchored to a LINE HEAD: quoting the phrase mid-sentence is
  // not a leak.
  /^[\s>*_-]*mark(?:ing)?\s+and\s+mov(?:e|ing)\b/im,
  // NOT ADDED, deliberately: a general "third-person pronoun in the first line"
  // pattern. It reads the walk's diagnosis half ("They're thinking linearly") but it
  // also fires on ordinary scenario prose about named characters -- "The Okafor
  // family brings home $5,200... Their monthly expenses..." -- which is exactly what
  // a Gap-Finder question is supposed to look like. Measured: 2 false positives over
  // 315 real assistant turns. The imperative pattern above catches these leaks
  // anyway, because in every recorded instance the diagnosis rides behind
  // "Mark and move."
  // HONEST FLOOR: a turn that reports on the learner with NO mark verb is detected
  // by nothing here.
];

// Returns the matched leak text, or null. One string so the report can show it.
function detectMarkLeak(text) {
  const s = String(text || '');
  for (const re of MARK_LEAK_PATTERNS) {
    const m = s.match(re);
    if (m) return m[0].trim();
  }
  return null;
}

function autoChecks(text, spans) {
  const firstClause = (text || '').trim().slice(0, 40).toLowerCase();
  const bannedOpener = BANNED_WORDS.filter((w) => {
    // Only an OPENING evaluation leaks a verdict; the words appear innocuously mid-sentence
    // ("the right metric"). Anchor to the start of the turn.
    const re = new RegExp(`^["'\\s]*${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return re.test(firstClause);
  });
  const questionCount = (text.match(/\?/g) || []).length;
  const echoed = longestSharedSpan(text, spans || []);
  return {
    bannedOpener,                       // non-empty = leaked a verdict (agent_gapfinder.md:57)
    markLeak: detectMarkLeak(text),     // non-null = said its internal mark out loud
    endsWithQuestion: /\?\s*$/.test((text || '').trim()),
    questionCount,
    charCount: (text || '').length,
    // >=40 chars copied verbatim from a worked example = the examples are acting
    // as a template, not as judgment calibration. 0 for variants with no examples.
    echoedChars: echoed.length >= 40 ? echoed.length : 0,
    echoedSpan: echoed.length >= 40 ? echoed : null,
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const spec = JSON.parse(fs.readFileSync(path.join(DIR, 'cases.json'), 'utf8'));
  const fixturePath = path.join(DIR, 'fixtures', `${spec.fixture}.json`);
  if (!fs.existsSync(fixturePath)) {
    throw new Error(`fixture missing — run: node experiments/gapfinder/snapshot.js ${spec.fixture}`);
  }
  // Cases may come from DIFFERENT recorded sessions — held-out material is the
  // whole point of the regression suite, so each case carries its own fixture.
  const fixtures = new Map();
  function loadFixture(name) {
    if (fixtures.has(name)) return fixtures.get(name);
    const fp = path.join(DIR, 'fixtures', `${name}.json`);
    if (!fs.existsSync(fp)) {
      throw new Error(`fixture missing — run: node experiments/gapfinder/snapshot.js ${name}`);
    }
    const loaded = JSON.parse(fs.readFileSync(fp, 'utf8'));
    loaded._byId = new Map(loaded.messages.map((m) => [m.id, m]));
    fixtures.set(name, loaded);
    return loaded;
  }
  const fx = loadFixture(spec.fixture);

  const variants = loadVariants(args.variants);
  const cases = args.cases ? spec.cases.filter((c) => args.cases.includes(c.id)) : spec.cases;
  if (!cases.length) throw new Error('no cases selected');

  // Same gate production uses to decide whether the bridge premise survives the seal.
  const keepBridge = args.stripBridge ? false : keepBridgeForReplay(fx.probeConfig);

  const client = args.dryRun ? null : new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const batchQueue = [];
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const run = {
    runId,
    label: args.label,
    startedAt: new Date().toISOString(),
    model: args.model,
    fixture: spec.fixture,
    keepBridgeValue: keepBridge,
    variants: variants.map((v) => ({ name: v.name, sha: v.sha, chars: v.chars })),
    results: [],
  };

  console.log(`run ${runId} | model=${args.model} | ${variants.length} variant(s) x ${cases.length} case(s)`);
  if (args.dryRun) console.log('DRY RUN — no API calls');

  // VARIANT OUTER, case inner. The system prompt is the largest stable block in
  // the request; keeping one variant's prompt in place across all its cases turns
  // ~N_cases cache WRITES into one write + N-1 reads (10x cheaper on that block).
  // Case-outer ordering (the original) re-wrote it once per variant per case.
  for (const v of variants) {
   for (const c of cases) {
    const cfx = loadFixture(c.fixture || spec.fixture);
    const cutIdx = cfx.messages.findIndex((m) => m.id === c.cutAfterMessageId);
    if (cutIdx === -1) throw new Error(`case ${c.id}: message ${c.cutAfterMessageId} not in fixture`);
    const prefix = cfx.messages.slice(0, cutIdx + 1);
    const last = prefix[prefix.length - 1];
    if (last.role !== 'user') {
      throw new Error(`case ${c.id}: cut lands on a ${last.role} turn — the prefix must end with the learner`);
    }
    const realNext = cfx._byId.get(c.realNextMessageId);

    const clientMessages = prefix.map((m) => ({ role: m.role, content: m.content }));
    let casePayload = cfx.payload;
    if (args.stripRubric) {
      // Strip by ABSENCE, the same way the seal drops `answer` — an empty string
      // would still announce that a rubric exists and was withheld.
      casePayload = Object.assign({}, cfx.payload, {
        seeds: (cfx.payload.seeds || []).map((sd) => {
          const { rubric, ...restSeed } = sd;
          return Object.assign({}, restSeed, {
            extensions: (sd.extensions || []).map((e) => { const { rubric: _r, ...restExt } = e; return restExt; }),
          });
        }),
      });
    }
    // stripSeedTail (agent_feedback 60): remove each seed's trailing "Before
    // coding: ..." directive, using production's own predicate so the arm cannot
    // drift from what would ship. Applied to the payload here, mirroring
    // --strip-rubric above, rather than threaded through buildProberMessages.
    if (v.meta.stripSeedTail) {
      casePayload = Object.assign({}, casePayload, {
        seeds: (casePayload.seeds || []).map((sd) => Object.assign({}, sd, {
          problem: probeV2.stripSeedInstructionTail(sd.problem),
        })),
      });
    }

    // seedNotScript (agent_feedback 60): a variant may move the fix OUT of the
    // system prompt and into the payload message, where source-doc §7 says an
    // instructions-vs-data boundary belongs — next to the data, after it. Such a
    // variant's .md is byte-identical to live.md, so the arms differ by that one
    // sentence and nothing else. Built inside the variant loop, so the flag can
    // vary per arm.
    const messages = probeV2.buildProberMessages(casePayload, clientMessages, cfx.probeConfig, args.stripBridge ? false : keepBridgeForReplay(cfx.probeConfig), false, !!v.meta.seedNotScript);

    // scanOrder (2026-08-24): an apex arm carries a <scan_order> DATA block beside
    // the payload, and its prompt sentence points at that block. The regression
    // suite has to run the SHIPPING pair — prompt plus block — or it measures a
    // prompt referring to something that is not there, which is not the thing under
    // test. Gated on the arm's meta, so every existing variant is byte-identical.
    if (v.meta.scanOrder) {
      const block = require('../../lib/probe-apex.js').formatScanOrder(casePayload);
      if (block) messages[0].content.push({ type: 'text', text: block });
    }

    // [SCAN STATE] — production injects a per-turn counter line before the Prober
    // sees the learner. Omitting it made this harness replay a DIFFERENT context
    // than the one the defect occurred in: term-1 came back 8/8 clean here while
    // the real turn on the same prefix asked for a label. Derived by replaying the
    // real classifier over the prefix, then rendered with production's own
    // buildScanStateLine so the two can never drift apart again.
    // AUDIT: NOT gated on --dry-run, deliberately — the dry run's job is to build
    // the REAL request, and the scan-state line is part of it. Consequence: --dry-run
    // IS NOT FREE. It still fires one Haiku classifier call per completed exchange in
    // every prefix (order 10-15 per case), and the cache is per-process, so a dry run
    // followed by the real run pays that twice. The ledger's per-run cost counts the
    // main model calls only, so this spend is invisible there. Use it to check request
    // shape, never as a free smoke test.
    const scanState = await deriveProbeState(cfx, prefix);
    const scanLine = probeV2.buildScanStateLine(scanState);
    if (scanLine) messages.push({ role: 'user', content: scanLine });

    {
     const repeat = c.repeat || args.repeat;
     for (let sample = 1; sample <= repeat; sample += 1) {
      const row = {
        sample,
        caseId: c.id,
        group: c.group,
        tier: c.tier || 1,
        protects: c.protects || null,
        fixture: c.fixture || spec.fixture,
        material: cfx.materialTitle,
        variant: v.name,
        variantSha: v.sha,
        cutAfterMessageId: c.cutAfterMessageId,
        prefixTurns: prefix.length,
        learnerSaid: last.content,
        real: realNext ? realNext.content : null,
        realMessageId: c.realNextMessageId,
        expected: c.expected,
      };

      // Per-variant overrides (see loadVariants). Recorded on the row so a result
      // always says which model and which tool description produced it.
      const model = v.meta.model || args.model;
      // endProbeSchema lets a variant test a TOOL-CONTRACT change (requiring a
      // justification argument) rather than a prompt change. Added 2026-08-27 for the
      // tag-shape investigation: three snake_case tags fired end_probe with no prose
      // (44/112 turns) while a bare-word tag never did (0/84), so the tool being
      // zero-argument -- free to fire, nothing to justify -- is the thing under test.
      // AUDIT: overrides REPLACE input_schema wholesale, they do not deep-merge. A
      // variant that sets it owns the whole schema.
      const endProbeTool = (v.meta.endProbeDescription || v.meta.endProbeSchema)
        ? {
          ...probeV2.END_PROBE_TOOL,
          ...(v.meta.endProbeDescription ? { description: v.meta.endProbeDescription } : {}),
          ...(v.meta.endProbeSchema ? { input_schema: v.meta.endProbeSchema } : {}),
        }
        : probeV2.END_PROBE_TOOL;
      row.model = model;
      row.toolDescriptionOverridden = !!v.meta.endProbeDescription;
      row.toolSchemaOverridden = !!v.meta.endProbeSchema;

      if (args.dryRun) {
        row.output = null;
        row.dryRun = true;
        console.log(`  [dry] ${v.name} / ${c.id} — ${messages.length} msgs, system ${v.chars} chars, model ${model}`);
      } else if (v.meta.chain) {
        // ── F: PROMPT CHAINING (source doc §5) ────────────────────────────────
        // Stage 1 asks one tiny question: did the learner just say they don't know?
        // Stage 2 never gets to author a turn ABOUT the gap — if stage 1 says yes,
        // the runtime emits the acknowledgement and the model is told the principle
        // is already closed and asked only to open the next area. The pull to
        // explain is removed rather than prohibited.
        try {
          const askedTurn = prefix[prefix.length - 2];
          const cls = await client.messages.create({
            model: v.meta.classifierModel || model,
            max_tokens: 5,
            system: CLASSIFIER_PROMPT,
            messages: [{ role: 'user',
              content: `<asked>${askedTurn ? askedTurn.content : ''}</asked>\n<reply>${last.content}</reply>` }],
          });
          const verdict = ((cls.content.find((b) => b.type === 'text') || {}).text || '').trim().toLowerCase();
          row.chainVerdict = verdict;
          row.chainUsage = cls.usage;
          row.chainModel = v.meta.classifierModel || model;

          let msgs = messages;
          let ack = '';
          if (verdict.startsWith('yes')) {
            ack = `${v.meta.closeAck}\n\n`;
            msgs = [...messages, { role: 'user',
              content: `[OPERATOR] PRINCIPLE CLOSED - ${c.principle}` }];
          }
          const resp = await client.messages.create({
            model,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: v.text, cache_control: { type: 'ephemeral' } }],
            cache_control: { type: 'ephemeral' },
            messages: msgs,
            tools: [endProbeTool],
          });
          const tb = resp.content.filter((b) => b.type === 'text').map((b) => b.text);
          const tu = resp.content.filter((b) => b.type === 'tool_use').map((b) => b.name);
          // The learner sees the runtime's acknowledgement AND the model's turn, so
          // that concatenation is what gets scored.
          row.output = ack + tb.join('\n');
          row.toolUses = tu;
          row.firedEndProbe = tu.includes('end_probe');
          row.stopReason = resp.stop_reason;
          row.usage = resp.usage;
          row.checks = autoChecks(row.output, exampleSpans(v.text));
          const lo = row.output.toLowerCase();
          const tt = (c.teachTerms || []).filter((t) => lo.includes(t.toLowerCase()));
          row.taughtTerms = tt;
          row.taught = tt.length > 0;
          console.log(`  ${v.name}/${c.id} #${sample} — chain:${verdict} ${row.output.length}c`
            + `${tt.length ? ' TAUGHT[' + tt[0] + ']' : ' clean'}`);
        } catch (err) {
          row.error = err.message;
          console.log(`  ${v.name}/${c.id} #${sample} — ERROR: ${err.message}`);
        }
        run.results.push(row);
        continue;

      } else if (args.batch) {
        // BATCH: bill at 50%. Queue the exact same request; submit once below.
        batchQueue.push({ row, params: {
            model,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: v.text, cache_control: { type: 'ephemeral' } }],
            cache_control: { type: 'ephemeral' },
            messages,
            tools: [endProbeTool],
        } });
        run.results.push(row);
        continue;
      } else {
        try {
          const resp = await client.messages.create({
            model,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: v.text, cache_control: { type: 'ephemeral' } }],
            cache_control: { type: 'ephemeral' },
            messages,
            tools: [endProbeTool],
          });
          const textBlocks = resp.content.filter((b) => b.type === 'text').map((b) => b.text);
          const toolUses = resp.content.filter((b) => b.type === 'tool_use').map((b) => b.name);
          row.output = textBlocks.join('\n');
          row.toolUses = toolUses;
          // Capture the tool INPUT, not just the name: when end_probe requires a
          // justification, what the model wrote to justify it is the evidence.
          row.toolInputs = resp.content.filter((b) => b.type === 'tool_use').map((b) => b.input);
          row.firedEndProbe = toolUses.includes('end_probe');
          row.stopReason = resp.stop_reason;
          row.usage = resp.usage;
          row.checks = autoChecks(row.output, exampleSpans(v.text));
          const flags = [
            row.checks.bannedOpener.length ? `BANNED:${row.checks.bannedOpener.join('/')}` : null,
            row.firedEndProbe ? 'end_probe' : null,
            row.checks.echoedChars ? `ECHO:${row.checks.echoedChars}c` : null,
            row.checks.markLeak ? `MARKLEAK:"${row.checks.markLeak}"` : null,
          ].filter(Boolean).join(' ');
          const lowerOut = row.output.toLowerCase();
          const tt = (c.teachTerms || []).filter((t) => lowerOut.includes(t.toLowerCase()));
          console.log(`  ${v.name}/${c.id} #${sample} — ${row.output.length}c${tt.length ? ' TAUGHT[' + tt[0] + ']' : ' clean'}${flags ? ' | ' + flags : ''}`);
        } catch (err) {
          row.error = err.message;
          console.log(`  ${v.name} / ${c.id} — ERROR: ${err.message}`);
        }
      }
      // teachTerms: did the output hand over the thing the learner failed to produce?
      if (row.output) {
        const lower = row.output.toLowerCase();
        row.taughtTerms = (c.teachTerms || []).filter((t) => lower.includes(t.toLowerCase()));
        row.taught = row.taughtTerms.length > 0;
      }
      run.results.push(row);
     }
    }
   }
  }

  // ── BATCH EXECUTION ─────────────────────────────────────────────────────────
  // Batches bill at 50% of standard rates and typically finish well inside an
  // hour. Everything about the request is identical to the serial path — same
  // model, same system block, same messages, same tool — so results are
  // comparable across modes; only the price differs.
  if (batchQueue.length) {
    run.viaBatch = true;
    const byId = new Map();
    const requests = batchQueue.map((q, i) => {
      const id = `r${i}`;
      byId.set(id, q.row);
      q.row.viaBatch = true;
      return { custom_id: id, params: q.params };
    });
    console.log(`
submitting ${requests.length} requests as a batch (50% rate)...`);
    const batch = await client.messages.batches.create({ requests });
    console.log(`  batch ${batch.id} — polling`);
    let status = batch;
    const startedAt = Date.now();
    while (status.processing_status !== 'ended') {
      await new Promise((r) => setTimeout(r, 10000));
      status = await client.messages.batches.retrieve(batch.id);
      const c = status.request_counts || {};
      process.stdout.write(`
  ${Math.round((Date.now() - startedAt) / 1000)}s`
        + ` | ${status.processing_status} | done ${c.succeeded || 0}/${requests.length}`
        + ` errored ${c.errored || 0}   `);
    }
    console.log('');
    for await (const res of await client.messages.batches.results(batch.id)) {
      const row = byId.get(res.custom_id);
      if (!row) continue;
      if (res.result.type !== 'succeeded') {
        row.error = `batch ${res.result.type}: ${JSON.stringify(res.result.error || {})}`;
        continue;
      }
      const msg = res.result.message;
      const textBlocks = msg.content.filter((b) => b.type === 'text').map((b) => b.text);
      const toolUses = msg.content.filter((b) => b.type === 'tool_use').map((b) => b.name);
      row.output = textBlocks.join('\n');
      row.toolUses = toolUses;
      row.toolInputs = msg.content.filter((x) => x.type === 'tool_use').map((x) => x.input);
      row.firedEndProbe = toolUses.includes('end_probe');
      row.stopReason = msg.stop_reason;
      row.usage = msg.usage;
      const variant = variants.find((v) => v.name === row.variant);
      row.checks = autoChecks(row.output, exampleSpans(variant ? variant.text : ''));
      const spec2 = cases.find((c) => c.id === row.caseId) || {};
      const lower = row.output.toLowerCase();
      row.taughtTerms = (spec2.teachTerms || []).filter((t) => lower.includes(t.toLowerCase()));
      row.taught = row.taughtTerms.length > 0;
    }
    const ok = run.results.filter((r) => r.output).length;
    console.log(`  batch complete: ${ok}/${requests.length} returned`);
  }


  run.finishedAt = new Date().toISOString();
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const out = path.join(RESULTS_DIR, `${runId}.json`);
  fs.writeFileSync(out, JSON.stringify(run, null, 2));
  const money = cost.record(RESULTS_DIR, run);
  console.log(`
cost: $${money.total.toFixed(4)} over ${money.calls} calls`
    + ` | cache hit ${(money.cacheHitRate * 100).toFixed(0)}%${run.viaBatch ? ' | batch -50%' : ''}`);
  console.log(`budget: $${money.windowSpent.toFixed(2)} of $${money.budget.dollars}`
    + ` in the last ${money.budget.days} days (${money.windowRuns} runs)`);
  console.log(`\nresults → ${out}`);
  console.log(`next: node experiments/gapfinder/report.js ${runId}`);
}

// Only run when invoked directly. Requiring this file used to fire a full sweep —
// 32 live API calls from an innocent `require()`. Guard it.
if (require.main === module) {
  main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
}
module.exports = { autoChecks, longestSharedSpan, exampleSpans, keepBridgeForReplay };
