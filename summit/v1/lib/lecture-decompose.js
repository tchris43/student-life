// lecture-decompose.js — Lecture Mode's decompose tool (2026-08-17).
//
// WHY THIS FILE EXISTS AT ALL, instead of adding one field to DECOMPOSE_TOOL:
// migration 078 recorded the Scorer emitting `gap_classes` on every scored probe with
// NO prompt instruction — purely off the tool schema's field description. A field added
// to a shared tool schema demonstrably changes behavior in the modes that were supposed
// to ignore it. Taylor ruled 2026-08-17: make a copy, leave the shared one alone.
// Spec: notes/specs/lecture_mode_spec.md § A7.
//
// The copy is a DEEP COPY of the live shared tool, not a hand-retyped literal — same
// pattern as MASTER_GAMEPLAN_SCHEMA_NO_PROSE (server.js) and lib/decompose-tool-schema.js.
// A retyped literal would guarantee isolation and then silently rot the first time the
// shared schema changes; a deep copy stays current and still never mutates the original.
// `assertSharedToolUntouched()` below is the cheap proof of that, for the test tier.

const { DECOMPOSE_TOOL } = require('./probe-v2');

// Snapshot the shared tool BEFORE building the copy, so the invariant check compares
// against what it looked like at require time rather than against itself.
const _SHARED_SNAPSHOT = JSON.stringify(DECOMPOSE_TOOL);

const LECTURE_DECOMPOSE_TOOL = JSON.parse(_SHARED_SNAPSHOT);

LECTURE_DECOMPOSE_TOOL.name = 'decompose_lecture';
LECTURE_DECOMPOSE_TOOL.description =
  "Decompose ONE lecture's source material into the diagnostic ground truth: the " +
  'principle hierarchy this lecture TEACHES, plus — separately — the knowledge this ' +
  'lecture ASSUMES the reader already has. Seed problems, rubric and depth target ' +
  'work exactly as for a standard decompose. The assumed-knowledge list is what the ' +
  'learner is probed on BEFORE the lecture; the hierarchy is what the outline is ' +
  'built from afterwards.';

// The one addition. REQUIRED, but may be empty — that distinction is load-bearing.
// An empty array means "the model considered what this lecture assumes and found
// nothing", which is a real and expected state (spec F1: intro-CS week one is the
// normal case, not an edge case, and it means no probe runs at all). If the field were
// optional we could not tell that apart from the model simply forgetting to emit it,
// and every silent omission would look like a self-contained lecture.
LECTURE_DECOMPOSE_TOOL.input_schema.required = [
  ...LECTURE_DECOMPOSE_TOOL.input_schema.required,
  'assumed_knowledge',
];
LECTURE_DECOMPOSE_TOOL.input_schema.properties.assumed_knowledge = {
  type: 'array',
  description:
    'What this lecture takes for granted — concepts a reader must ALREADY hold for ' +
    'the material to land, which the material itself does not teach. NOT the ' +
    "lecture's own foundational topics: those belong in principle_hierarchy. Emit an " +
    'empty array if the material genuinely assumes nothing.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'label'],
    properties: {
      id: { type: 'string', pattern: '\\S' },
      label: { type: 'string', pattern: '\\S' },
    },
  },
};

// Spec A7's guarantee, as an assertion the test tier can call: building the copy must
// not have touched the shared tool. Returns true or throws.
function assertSharedToolUntouched() {
  if (JSON.stringify(DECOMPOSE_TOOL) !== _SHARED_SNAPSHOT) {
    throw new Error('lecture-decompose mutated the shared DECOMPOSE_TOOL (spec A7 violated)');
  }
  return true;
}

module.exports = { LECTURE_DECOMPOSE_TOOL, assertSharedToolUntouched };
