// =====================================================================
// probe-carve-split.js — the two-phase probe carve (2026-09-19)
// =====================================================================
// IN ONE LINE: carve a professor's upload in one small structural call plus one
// small call per unit, instead of one four-minute call that has to emit everything
// at once — then assemble the same payload the single-shot carve produces.
//
// ==== WHY (traced from Taylor's "it's slow and it feels random", 2026-09-19) ====
// The single-shot carve emits, in one unbroken run: a full teaching-prose rewrite of
// the source, the whole unit hierarchy, AND for every unit its leaves, scoring path,
// open question and seed problem. Measured in production: ~$1 and ~255 seconds, with a
// 32,000-token cap it runs close to. If anything goes wrong at 90% through, all of it
// is discarded.
//
// ==== THE SEAM ====
// That call is doing two jobs with different needs:
//   STRUCTURE — the unit graph, dependencies, depth target. Needs the WHOLE source in
//     view. Small output.
//   PER-UNIT CONTENT — leaves, scoring path, open question, seed. Needs only THAT
//     unit. Nearly all of the output volume, and almost entirely independent per unit.
//
// So this splits structure-from-content rather than chopping the source into byte
// ranges the way the project carve does. Byte-range chunking is why that path needs a
// reconcile pass to merge units carved out of different chunks — and that reconcile is
// its own failure point. Our problem is OUTPUT size, so cutting along a seam that
// already exists in the data leaves nothing to stitch back together.
//
// ==== ⚠ DARK BY DEFAULT — PROBE_CARVE_SPLIT_ENABLED ====
// Phase 2's prompt is Scott's pedagogy. Splitting one prompt into three redistributes
// his instructions, and whether a seed authored per-unit still forms the progression he
// intended is HIS call, not ours. The flag stays off until he has reviewed
// notes/specs/probe_carve_split_design.md. Flag off = this module is never called and
// the single-shot carve behaves exactly as it does today.
//
// ==== WHAT THIS DOES NOT DO ====
// It does not make the model author better pedagogy. It makes a bad draw cheap,
// retryable and small. A weak carve will be weak in four small calls exactly as it is
// in one large one.
'use strict';

const { PROBE_DECOMPOSE_TOOL } = require('./probe-decompose-tool.js');
const { validateProbeCarve } = require('./probe-carve-validate.js');

// Per-unit content is authored one unit at a time, but a professor should not wait for
// them in series. Capped rather than unbounded: a 40-unit carve firing 40 concurrent
// Opus calls is a rate-limit incident, and the 429 would look like a carve failure.
//
// MEASURED, 2026-09-19, same material (15,690 chars → 9 units), per-phase timing on:
//
//   concurrency 3 → 189s   structure 21s · prose 91s · slowest unit 59s   (3 waves)
//   concurrency 9 → 116s   structure 21s · prose 96s · slowest unit 71s   (1 wave)
//
// Both fit `structure + max(prose, slowest wave)` exactly, which is what makes them
// believable at n=1 — the mechanism is visible rather than inferred. Per-unit time rose
// only ~15% at 9, so the account is not throttling at that width.
//
// An earlier reading of 468s at concurrency 5 does NOT fit that arithmetic and now
// looks like an outlier — a slow moment on the API rather than evidence about
// concurrency. It was treated as evidence at the time; it should not have been.
//
// DEFAULT RAISED 3 → 6 [ASSUMED]. Six halves the waves for a typical carve while
// staying clear of widths no one has measured on a 30-or-40-unit material. Nine
// measured fastest HERE, and is one env var away if you want it.
//
// ⚠ PROSE IS NOW THE CRITICAL PATH. At concurrency 9 the prose call (96s) outlasts the
// slowest unit (71s), so widening further buys nothing until the prose phase is made
// cheaper. That is the next lever, not this one.
const DEFAULT_CONCURRENCY = (() => {
  const raw = parseInt(process.env.PROBE_CARVE_SPLIT_CONCURRENCY || '', 10);
  return Number.isInteger(raw) && raw >= 1 && raw <= 10 ? raw : 6;
})();

// A unit whose content will not come back cleanly gets this many tries before the whole
// split gives up and lets the caller fall back to the single-shot carve.
const UNIT_MAX_ATTEMPTS = 2;

// ---------------------------------------------------------------------------
// The three tools. Each is a NARROWED view of PROBE_DECOMPOSE_TOOL rather than a
// hand-written schema, so a field added to the real contract cannot silently go
// missing here — the narrowing is by key, and an unknown key is a loud failure at
// assembly rather than a payload that validates while missing something.
// ---------------------------------------------------------------------------
const UNIT = PROBE_DECOMPOSE_TOOL.input_schema.properties.decomposition.items;

// Phase 1 owns identity and shape. Everything here needs the whole source to decide.
const STRUCTURE_UNIT_KEYS = ['unit_id', 'label', 'status', 'depends_on'];
// Phase 2 owns everything a unit CONTAINS. This is where the output volume lives.
const CONTENT_UNIT_KEYS = ['canonical_branch', 'leaves', 'open_question', 'scoring_n', 'scoring_path', 'seed'];

function pickProps(source, keys) {
  const out = {};
  for (const k of keys) {
    if (source[k] === undefined) throw new Error(`probe-carve-split: unknown unit key "${k}"`);
    out[k] = source[k];
  }
  return out;
}

function requiredSubset(keys) {
  const req = Array.isArray(UNIT.required) ? UNIT.required : [];
  return keys.filter((k) => req.includes(k));
}

const STRUCTURE_TOOL = {
  name: 'emit_structure',
  description:
    'Emit ONLY the concept structure of this source: every unit with its id, label, status and '
    + 'dependencies, plus the build-layer links between units and the probe depth target. Do NOT '
    + 'author seeds, leaves, scoring paths or open questions — each unit is authored separately '
    + 'afterwards, with the full source, one unit at a time.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['decomposition', 'depth_target'],
    properties: {
      decomposition: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: requiredSubset(STRUCTURE_UNIT_KEYS),
          properties: pickProps(UNIT.properties, STRUCTURE_UNIT_KEYS),
        },
      },
      links: PROBE_DECOMPOSE_TOOL.input_schema.properties.links,
      depth_target: PROBE_DECOMPOSE_TOOL.input_schema.properties.depth_target,
    },
  },
};

const UNIT_TOOL = {
  name: 'emit_unit_content',
  description:
    'Author the content of ONE unit: its canonical branch, its leaves, its open question, its '
    + 'scoring path and denominator, and its seed problem with answer, rubric and extensions. '
    + 'Author nothing for any other unit.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: requiredSubset(CONTENT_UNIT_KEYS),
    properties: pickProps(UNIT.properties, CONTENT_UNIT_KEYS),
  },
};

const PROSE_TOOL = {
  name: 'emit_teaching_material',
  description:
    'Emit the teaching material for this source — the facts, terms, worked examples and analogies '
    + 'a tutor teaches from. Prose only; the structure and the per-unit content are produced '
    + 'separately.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['decomposed_source_material'],
    properties: {
      decomposed_source_material:
        PROBE_DECOMPOSE_TOOL.input_schema.properties.decomposed_source_material,
    },
  },
};

// Shared options for every phase. Mirrors the single-shot carve
// (lib/probe-carve.js) deliberately — same model, same effort, same no-cache
// reasoning, same watchdog — so a difference in OUTPUT between the two paths is
// attributable to the split and not to a quietly different call.
//
// max_tokens is the one number that changes, and it is the point: each phase asks for
// a fraction of the single-shot carve's 32,000, because each phase emits a fraction.
// `cache` is opt-OUT in callModelWithTool, and cache_control lands on the SYSTEM
// PROMPT only (server.js ~1912). That single fact decides this per phase:
//
//   structure, prose — fire ONCE per carve. A cache WRITE costs 1.25x input for a read
//     that by construction never happens, so they stay opted out. This is the same
//     measured reasoning the single-shot carve documents: 10,534 cache_creation
//     tokens, 0 cache_read, every run.
//
//   unit — fires ONCE PER UNIT, all within seconds of each other, every one carrying
//     the SAME ~6,400-token unit prompt. Nine calls means one write and eight reads,
//     comfortably inside the 5-minute ephemeral TTL. The original "a carve runs once
//     and the next is hours away" reasoning is true of a CARVE and false INSIDE a
//     split carve, which is what makes this worth turning on.
//
// ⚠ IT DOES NOT CACHE THE SOURCE. The professor's uploaded text rides in the USER
// message, deliberately, behind a data-not-instructions header — that is the
// prompt-injection boundary (register concern L7, still open). Moving it into the
// system prompt would cache it and weaken that boundary in the same edit. Not done.
function callOptions(tool, deps, maxTokens, { cache = false } = {}) {
  return {
    model: deps.model || process.env.PROBE_DECOMPOSER_MODEL || 'claude-opus-5',
    output_config: { effort: 'medium' },
    cache,
    stream: true,
    thinking: { type: 'adaptive', display: 'summarized' },
    // Forced for the same reason as the single-shot carve: a phase that answers in
    // prose is a decline the professor waits through for nothing.
    tool_choice: { type: 'tool', name: tool.name },
    max_tokens: maxTokens,
    endpoint: 'probe_decompose_split',
    ...(deps.idleTimeoutMs ? { idleTimeoutMs: deps.idleTimeoutMs } : {}),
  };
}

// Per-phase wall clock (2026-09-19). Added because "the carve takes five minutes" was
// one number with no way to attribute it — a slow run could be the structure call, the
// prose call, or one unit stalling while eight finished, and nothing said which. Every
// phase is timed and the breakdown rides back on the result AND into one log line, so
// the next slow carve names its own culprit instead of needing another paid experiment.
async function timed(bucket, name, fn) {
  const started = Date.now();
  try {
    return await fn();
  } finally {
    bucket[name] = (bucket[name] || 0) + (Date.now() - started);
  }
}

// AUDIT: a TRUNCATED phase must not read as a successful one (2026-09-22). The SDK
// repairs a cut-off tool input into a PARTIAL OBJECT rather than raising, so without
// this check a unit whose JSON stopped halfway comes back looking usable and gets
// stitched into the carve — silently missing leaves, a scoring path, or a seed. That is
// worse than a failure, because nothing downstream can tell it happened.
// Returning null routes it to each caller's existing failure branch, which for a unit
// means the retry it already has (UNIT_MAX_ATTEMPTS).
function toolInput(resp, toolName) {
  if (resp && resp.stop_reason === 'max_tokens') return null;
  const block = resp && Array.isArray(resp.content)
    ? resp.content.find((b) => b && b.type === 'tool_use' && b.name === toolName)
    : null;
  return block && block.input ? block.input : null;
}

// Run `tasks` (thunks) at most `limit` at a time. Written out rather than pulled in:
// the whole reason it exists is the cap, and a bare Promise.all on a 40-unit carve is
// a rate-limit incident that presents as a carve failure.
async function mapLimited(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = new Array(Math.max(1, Math.min(limit, items.length))).fill(null).map(async () => {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// Is this unit-content payload usable? The narrowed tool schema is enforced by the API,
// but a forced tool call can still come back with a null or empty required field, and
// assembling that produces a probe with a unit the learner cannot be scored on.
function contentIsUsable(input) {
  if (!input || typeof input !== 'object') return false;
  if (!input.seed || typeof input.seed !== 'object' || !input.seed.problem) return false;
  if (!Array.isArray(input.scoring_path) || input.scoring_path.length === 0) return false;
  if (typeof input.open_question !== 'string' || !input.open_question.trim()) return false;
  return true;
}

/**
 * The two-phase carve.
 *
 * deps: { callModelWithTool, structurePrompt, unitPrompt, prosePrompt,
 *         logger, concurrency?, model?, idleTimeoutMs? }
 *
 * Returns { ok: true, payload, phases } or { ok: false, reason, detail }.
 *
 * DECLINES RATHER THAN HALF-SUCCEEDS. Every failure path here returns ok:false so the
 * caller falls back to the single-shot carve. Returning a partial decomposition would
 * put a probe with an unauthored unit in front of a class, and the validator is the
 * only thing that would catch it.
 */
async function runSplitProbeCarve(sourceMaterial, deps = {}) {
  const logger = deps.logger || console;
  const call = deps.callModelWithTool;
  if (typeof call !== 'function') return { ok: false, reason: 'no_model_dep' };
  if (typeof sourceMaterial !== 'string' || !sourceMaterial.trim()) {
    return { ok: false, reason: 'no_source' };
  }
  // Checked BEFORE any model call: a deploy missing a draft prompt must cost nothing
  // rather than send an empty system prompt to Opus.
  for (const key of ['structurePrompt', 'unitPrompt', 'prosePrompt']) {
    if (typeof deps[key] !== 'string' || !deps[key].trim()) {
      return { ok: false, reason: 'prompt_missing', detail: key };
    }
  }

  // ---- PHASE 1: structure. Whole source in, small output. -------------------
  const timings = {};
  const unitTimings = [];
  const carveStarted = Date.now();

  let structure = null;
  try {
    const resp = await timed(timings, 'structure', () => call(
      deps.structurePrompt,
      [{ role: 'user', content: `Emit the structure of this source material.\n\n${sourceMaterial}` }],
      STRUCTURE_TOOL,
      callOptions(STRUCTURE_TOOL, deps, 8000),
    ));
    structure = toolInput(resp, STRUCTURE_TOOL.name);
  } catch (err) {
    return { ok: false, reason: 'structure_threw', detail: err && err.message };
  }
  if (!structure) return { ok: false, reason: 'structure_no_tool_use' };

  const units = Array.isArray(structure.decomposition) ? structure.decomposition : [];
  // An empty hierarchy assembles into "a probe with nothing in it", which downstream
  // reads as a valid probe and strands a class on a blank diagnostic.
  if (units.length === 0) return { ok: false, reason: 'structure_empty' };

  // ---- PHASE 1b: the teaching prose, on its own. ----------------------------
  // Its own call rather than folded into phase 1, because it is the one remaining
  // large output and pairing it with the structure would re-create the problem this
  // split exists to remove — and because the Prober reads it as ONE document
  // (probe-v2.js _formatProberPayload stringifies the whole payload), so assembling it
  // from per-unit fragments is a pedagogy change, not a refactor. Open question 2 in
  // notes/specs/probe_carve_split_design.md — Scott's call, not assumed here.
  //
  // STARTED HERE, AWAITED AFTER THE UNIT FAN-OUT. The prose depends on the structure
  // and on nothing the unit calls produce, so waiting for it BEFORE the units began
  // was pure serial time — the first real run measured 309s end to end on a 9-unit
  // carve, with this call sitting in the middle of it doing nothing for anyone.
  //
  // AUDIT: the handlers are attached IMMEDIATELY via .then(ok, err) rather than left
  // for a later await. A promise that can reject while nothing is attached to it is an
  // unhandled rejection, and this module runs detached from any request — an escaped
  // rejection here can take the process down.
  const prosePromise = timed(timings, 'prose', () => call(
    deps.prosePrompt,
    [{ role: 'user', content: `Emit the teaching material for this source.\n\n${sourceMaterial}` }],
    PROSE_TOOL,
    callOptions(PROSE_TOOL, deps, 16000),
  )).then(
    (resp) => {
      const input = toolInput(resp, PROSE_TOOL.name);
      return { ok: true, prose: input && input.decomposed_source_material };
    },
    (err) => ({ ok: false, detail: err && err.message }),
  );

  // ---- PHASE 2: one call per unit, bounded concurrency. ---------------------
  // Each call gets the full source, ITS unit, and the LABELS of every unit in the
  // hierarchy. Labels only, deliberately: enough for the author to avoid duplicating a
  // sibling's seed and to assume what a learner reaching this unit has already been
  // asked, without handing over content to copy — which would put the output size
  // straight back. (Open question 3 in the design doc: siblings vs. full hierarchy vs.
  // nothing is Scott's call; the full label list is the [ASSUMED] middle.)
  // LABELS ONLY — no ids, no content. An id in the roster would make every unit call
  // name every unit, which defeats the "author exactly one" instruction and is
  // something a model can copy rather than merely orient by.
  const roster = units.map((u) => u.label);

  const contents = await mapLimited(units, deps.concurrency || DEFAULT_CONCURRENCY, async (unit) => {
    const unitStarted = Date.now();
    for (let attempt = 1; attempt <= UNIT_MAX_ATTEMPTS; attempt += 1) {
      try {
        const resp = await call(
          deps.unitPrompt,
          [{
            role: 'user',
            content: [
              'Author the content for ONE unit of an already-carved hierarchy.',
              '',
              'THE UNIT YOU ARE AUTHORING:',
              JSON.stringify(unit),
              '',
              'THE OTHER UNITS IN THIS PROBE, by name, for context only — author nothing',
              'for these and do not restate what they cover:',
              roster.filter((l) => l !== unit.label).map((l) => `- ${l}`).join('\n'),
              '',
              'THE SOURCE MATERIAL:',
              sourceMaterial,
            ].join('\n'),
          }],
          UNIT_TOOL,
          // The one phase that reads its own cache back — see callOptions.
          // RAISED 12000 → 20000 (2026-09-22). One real unit call already used 10,847
          // tokens — 90% of the old cap — and the single-shot carve is the cautionary
          // tale about what sitting near a ceiling costs when thinking length varies
          // run to run. Same reasoning as probe-carve.js: a cap is not a spend.
          callOptions(UNIT_TOOL, deps, 20000, { cache: true }),
        );
        const input = toolInput(resp, UNIT_TOOL.name);
        if (contentIsUsable(input)) {
          unitTimings.push({ unit: unit.unit_id, ms: Date.now() - unitStarted, attempts: attempt });
          return { ok: true, unitId: unit.unit_id, input };
        }
        logger.warn(
          `[probe-carve-split] unit ${unit.unit_id} came back unusable `
          + `(attempt ${attempt}/${UNIT_MAX_ATTEMPTS})`,
        );
      } catch (err) {
        logger.warn(
          `[probe-carve-split] unit ${unit.unit_id} threw `
          + `(attempt ${attempt}/${UNIT_MAX_ATTEMPTS}): ${err && err.message}`,
        );
      }
    }
    // ONE unit's worth of failure, not the carve's. This is the whole point of the
    // split — a bad draw here costs one small call rather than four minutes.
    unitTimings.push({ unit: unit.unit_id, ms: Date.now() - unitStarted, attempts: UNIT_MAX_ATTEMPTS, failed: true });
    return { ok: false, unitId: unit.unit_id };
  });

  // Collected AFTER the fan-out, so the prose call has been running alongside it.
  const proseResult = await prosePromise;
  if (!proseResult.ok) return { ok: false, reason: 'prose_threw', detail: proseResult.detail };
  const prose = proseResult.prose;
  if (typeof prose !== 'string' || !prose.trim()) return { ok: false, reason: 'prose_missing' };

  const failed = contents.filter((c) => !c.ok).map((c) => c.unitId);
  if (failed.length) {
    return { ok: false, reason: 'unit_content_failed', detail: failed };
  }

  // ---- PHASE 3: assembly. Deterministic, no model. -------------------------
  // Produces EXACTLY the payload shape the single-shot carve produces, which is what
  // makes this a swap rather than a migration: no downstream consumer changes.
  const byUnit = new Map(contents.map((c) => [c.unitId, c.input]));
  const payload = {
    decomposed_source_material: prose,
    depth_target: structure.depth_target,
    ...(Array.isArray(structure.links) ? { links: structure.links } : {}),
    decomposition: units.map((u) => ({ ...u, ...byUnit.get(u.unit_id) })),
  };

  // The same validator the single-shot carve answers to. A split carve that cannot
  // pass it declines, so the caller falls back rather than storing something the
  // downstream agents will read wrongly.
  const { valid, errors, warnings } = validateProbeCarve(payload);
  if (!valid) {
    logger.error(`[probe-carve-split] assembled carve invalid: ${(errors || []).join(' | ')}`);
    return { ok: false, reason: 'invalid', detail: errors };
  }
  for (const w of warnings || []) logger.warn(`[probe-carve-split] ${w}`);

  // WALL CLOCK, not summed phase time: the prose call overlaps the unit fan-out and
  // the units overlap each other, so adding the buckets up would exceed the real
  // elapsed time and read as a slower carve than actually happened.
  const totalMs = Date.now() - carveStarted;
  const slowest = unitTimings.slice().sort((a, b) => b.ms - a.ms)[0];
  timings.unitsWallMs = unitTimings.reduce((m, u) => Math.max(m, u.ms), 0);

  logger.log(
    `[probe-carve-split] ${units.length} units in ${Math.round(totalMs / 1000)}s `
    + `(structure ${Math.round((timings.structure || 0) / 1000)}s, `
    + `prose ${Math.round((timings.prose || 0) / 1000)}s overlapped, `
    + `slowest unit ${slowest ? slowest.unit : 'n/a'} `
    + `${slowest ? Math.round(slowest.ms / 1000) : 0}s, `
    + `concurrency ${deps.concurrency || DEFAULT_CONCURRENCY})`,
  );

  return {
    ok: true,
    payload,
    warnings,
    phases: {
      units: units.length,
      calls: units.length + 2,
      totalMs,
      timings,
      unitTimings: unitTimings.slice().sort((a, b) => b.ms - a.ms),
    },
  };
}

module.exports = {
  runSplitProbeCarve,
  STRUCTURE_TOOL,
  UNIT_TOOL,
  PROSE_TOOL,
  STRUCTURE_UNIT_KEYS,
  CONTENT_UNIT_KEYS,
  DEFAULT_CONCURRENCY,
  UNIT_MAX_ATTEMPTS,
  validateProbeCarve,
};
