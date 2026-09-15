// =====================================================================
// probe-decompose-tool.js — `decompose_source`, shaped for a probe (#344 item 2).
// =====================================================================
// IN ONE LINE: the same tool the project carve uses, with a required per-node
// `seed` and a required top-level `depth_target`, and no `tension`.
//
// ==== WHY A COPY AND NOT A FLAG ON THE SHARED SCHEMA ====
// The precedent is lecture-decompose.js, and the reason it exists is measured, not
// theoretical: migration 078 recorded the Scorer emitting `gap_classes` on every
// scored probe with NO prompt instruction — purely off a field description in a
// shared tool schema. A field added to a shared schema demonstrably changes
// behaviour in the modes that were supposed to ignore it. Taylor ruled 2026-08-17:
// make a copy, leave the shared one alone.
//
// It is a DEEP COPY of the live shared schema, not a hand-retyped literal. A
// retyped literal would guarantee isolation on day one and then silently rot the
// first time the shared schema is tightened — and a drifted schema does not error,
// it produces a carve that differs from production's for reasons that have nothing
// to do with the prompt. `assertSharedSchemaUntouched()` is the cheap proof.
//
// ==== WHAT THE SCHEMA ENFORCES vs WHAT THE VALIDATOR ENFORCES ====
// Only structural presence lives here — the things Anthropic can reject at the tool
// boundary, cheaply, before a single token of the carve is trusted. Everything
// requiring cross-referencing (does this leaf_ref resolve, does scoring_n match the
// derivable count, is this step_key disjoint from every unit_id) lives in
// lib/probe-carve-validate.js, because a JSON Schema cannot express any of it.
// Two layers, different jobs; neither is redundant.
'use strict';

const {
  DECOMPOSE_SOURCE_TOOL_SCHEMA,
  DECOMPOSE_SOURCE_TOOL_NAME,
} = require('./decompose-tool-schema.js');

const _SHARED_SNAPSHOT = JSON.stringify(DECOMPOSE_SOURCE_TOOL_SCHEMA);

const PROBE_DECOMPOSE_SCHEMA = JSON.parse(_SHARED_SNAPSHOT);

// depth_target — the exam-relevant ceiling, stated once, as an applied capability.
// REQUIRED for a probe: every downstream agent sizes its pushing to it, and a carve
// without one leaves the Prober deciding how deep to go on its own priors, which is
// the one judgment the professor's material is supposed to settle.
PROBE_DECOMPOSE_SCHEMA.properties.depth_target = {
  type: 'string',
  description:
    'The exam-relevant ceiling for this material, stated ONCE as an applied '
    + 'capability — what a learner must be able to DO, not a topic list. The probe '
    + 'pushes to this depth and no further.',
};
PROBE_DECOMPOSE_SCHEMA.required = [...PROBE_DECOMPOSE_SCHEMA.required, 'depth_target'];

// seed — one per conceptual node. REQUIRED, because a node without one is a
// principle the Gap-Finder has no way to open (the still-open half of #311), and a
// carve that silently omits seeds looks identical to one that has them until a
// learner is sitting in front of it.
const node = PROBE_DECOMPOSE_SCHEMA.properties.decomposition.items;
node.properties.seed = {
  type: 'object',
  description:
    "The exam-style problem this principle is opened with. A VARIANT of how the "
    + 'source assesses, never a copy of an assessment item, and never carrying a '
    + 'trailing instruction to the test-taker.',
  required: ['problem', 'answer', 'rubric', 'extensions'],
  properties: {
    problem: { type: 'string' },
    // The snippet the problem REFERS to ("for the function below…") rather than
    // restating in prose. It reaches the Prober fenced — see lib/seed-code-format.js
    // for why that is a code path and not a prompt instruction.
    code: { type: 'string', description: 'Verbatim code the problem refers to. Omit when the problem carries none.' },
    answer: { type: 'string' },
    rubric: { type: 'string' },
    extensions: {
      type: 'array',
      description: 'How the problem evolves to probe deeper. May be empty; an entry that exists must be whole.',
      items: {
        type: 'object',
        required: ['condition', 'answer', 'rubric'],
        properties: {
          condition: { type: 'string' },
          answer: { type: 'string' },
          rubric: { type: 'string' },
        },
      },
    },
  },
};
node.required = Array.from(new Set([...(node.required || []), 'seed', 'open_question', 'scoring_path', 'scoring_n']));

// `tension` is a PROJECT concept — the session bet Agent 3 opens on. A probe opens
// on a problem. Removing the property here means the model is never shown the field
// at all, which per the migration-078 finding is the difference that actually stops
// it being emitted; the validator rejects it too, for a carve that arrives with one
// anyway.
delete node.properties.tension;

// AUDIT: eager_input_streaming (2026-09-15) — the same fix made on the project carve,
// for the same measured reason. Without it the API BUFFERS the entire tool input
// server-side and delivers it in one burst at the end, so a carve that puts thousands
// of output tokens inside one tool input is silent for that whole window by
// construction. It is a field on the TOOL, not an option, and it is not a beta.
//
// SAFE HERE WITHOUT A GUARD CHANGE, unlike the project carve. Eager streaming means the
// API stops coercing and validating the input, so a truncated stream can yield an
// incomplete object rather than a missing block — but both probe-carve call sites
// already check `stop_reason === 'max_tokens'` BEFORE they read the tool block, so a
// cut-off carve is refused before anything looks at its contents. Keep that ordering.
//
// assertSharedSchemaUntouched compares DECOMPOSE_SOURCE_TOOL_SCHEMA, not this object,
// so adding a sibling key to input_schema does not trip it.
const PROBE_DECOMPOSE_TOOL = {
  eager_input_streaming: true,
  name: DECOMPOSE_SOURCE_TOOL_NAME,
  description:
    "Decompose the professor's source material into the diagnostic ground truth for "
    + 'a probe: the conceptual nodes with their derivation paths and leaves, one '
    + 'exam-style seed per node, and the exam-relevant depth target. No tension — a '
    + 'probe opens on a problem, not a bet.',
  input_schema: PROBE_DECOMPOSE_SCHEMA,
};

// The guarantee, as an assertion the test tier can call: building the copy must not
// have touched the shared schema. Returns true or throws.
function assertSharedSchemaUntouched() {
  if (JSON.stringify(DECOMPOSE_SOURCE_TOOL_SCHEMA) !== _SHARED_SNAPSHOT) {
    throw new Error('probe-decompose-tool mutated the shared decompose_source schema');
  }
  return true;
}

module.exports = { PROBE_DECOMPOSE_TOOL, PROBE_DECOMPOSE_SCHEMA, assertSharedSchemaUntouched };
