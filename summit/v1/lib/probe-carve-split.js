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
// ⚠ RAISED TO 5, THEN REVERTED (2026-09-19). The reasoning was sound — a 9-unit carve
// at 3 is three waves, at 5 it is two — and the measurement disagreed: the same
// material took 309s at concurrency 3 and 468s at 5. One sample each, so that is not
// proof it was HARMED, but it is certainly no evidence it was helped, and the likely
// mechanism (5 concurrent Opus calls with thinking queueing against the account's own
// limit) would make it worse rather than better.
//
// So the default stays where it was measured, and the knob moves to an env var instead
// of a deploy. If you tune it, tune it against scripts/verify-carve-split.js with
// several samples — wall time on this path varies enough that n=1 says nothing.
const DEFAULT_CONCURRENCY = (() => {
  const raw = parseInt(process.env.PROBE_CARVE_SPLIT_CONCURRENCY || '', 10);
  return Number.isInteger(raw) && raw >= 1 && raw <= 10 ? raw : 3;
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
function callOptions(tool, deps, maxTokens) {
  return {
    model: deps.model || process.env.PROBE_DECOMPOSER_MODEL || 'claude-opus-5',
    output_config: { effort: 'medium' },
    cache: false,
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

function toolInput(resp, toolName) {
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
  let structure = null;
  try {
    const resp = await call(
      deps.structurePrompt,
      [{ role: 'user', content: `Emit the structure of this source material.\n\n${sourceMaterial}` }],
      STRUCTURE_TOOL,
      callOptions(STRUCTURE_TOOL, deps, 8000),
    );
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
  const prosePromise = call(
    deps.prosePrompt,
    [{ role: 'user', content: `Emit the teaching material for this source.\n\n${sourceMaterial}` }],
    PROSE_TOOL,
    callOptions(PROSE_TOOL, deps, 16000),
  ).then(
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
          callOptions(UNIT_TOOL, deps, 12000),
        );
        const input = toolInput(resp, UNIT_TOOL.name);
        if (contentIsUsable(input)) return { ok: true, unitId: unit.unit_id, input };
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

  return {
    ok: true,
    payload,
    warnings,
    phases: { units: units.length, calls: units.length + 2 },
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
