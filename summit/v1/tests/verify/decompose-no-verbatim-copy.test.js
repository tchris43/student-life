// @covers L15
//
// BUG (Taylor, 2026-09-19): the Decomposer sometimes reproduces exam question text
// out of the uploaded source WORD FOR WORD instead of decomposing it. The learner is
// handed the assessment item itself, and a professor who spots their own exam
// question coming back out of Summit will not use it again.
//
// WHY THE FIX IS CODE, NOT PROSE. The prompt already forbids this, twice:
// prompts/agent_decomposer.md:120 ("never a copy, so it never appears on the real
// exam") and :253 ("no seed copies an assessment item verbatim"). Per CLAUDE.md's
// prompt rule, when a rule is already stated and the model ignored it, rewriting the
// prose is the one technique known NOT to work — and prompt content is a mandatory
// stop besides. So these tests drive a DETERMINISTIC detector (lib/verbatim-guard.js)
// that reads the source and the carve and answers as a fact whether a long span was
// lifted. What the pipeline then does with a positive — retry, or flag the carve —
// is a separate ruling and is deliberately not asserted here.
//
// RED-BEFORE-GREEN: findVerbatimSpans currently ships as a stub that answers "nothing
// was copied", so the positive-detection tests fail on their assertions.
//
// WHAT THIS DOES NOT COVER (honest floor): nothing here runs a real carve. A real run
// costs an API call and is non-deterministic, so it cannot live in the deploy gate.
// These tests prove the DETECTOR is correct. They do NOT prove the pipeline consults
// it — as of 2026-09-19 nothing calls findVerbatimSpans, so a verbatim carve still
// ships; wiring it is an open decision. And they do not prove any particular model run
// is clean, which needs the replay harness.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { findVerbatimSpans, copiesVerbatim } = require('../../lib/verbatim-guard.js');

// A fixture source doc shaped like a professor's upload: some teaching prose, then a
// past-exam section carrying one distinctive, exact question sentence.
const EXAM_QUESTION =
  'A robot begins at the northwest corner of a warehouse grid and may move only '
  + 'south or east, and you must count the distinct routes it can take to the '
  + 'southeast corner when certain bays are blocked.';

const SOURCE = [
  'Unit 7 — Dynamic programming on grids.',
  '',
  'Memoisation is valid when subproblems overlap: the same cell is reachable by many',
  'route prefixes, so the answer for that cell does not depend on how you arrived.',
  '',
  'Past exam, question 4.',
  EXAM_QUESTION,
  'State your base cases and give the time and space complexity.',
].join('\n');

// What a good carve looks like: it talks ABOUT the question without reproducing it.
const CLEAN_OUTPUT = JSON.stringify({
  nodes: [{ id: 'P1', label: 'Overlapping subproblems — why the cache is valid' }],
  seeds: [{
    problem: 'A delivery drone starts at one corner of a 6x6 depot map and can only '
      + 'travel down or right. Some cells hold pallets it cannot pass through. How '
      + 'many distinct delivery routes reach the far corner, and why is caching sound?',
    answer: 'Count paths with a per-cell cache keyed on (row, column).',
    rubric: 'Names the base case, the recurrence, and why overlap licenses the cache.',
  }],
});

// What the bug looks like: the exam sentence, intact, inside the carve.
const COPIED_OUTPUT = JSON.stringify({
  nodes: [{ id: 'P1', label: 'Overlapping subproblems — why the cache is valid' }],
  seeds: [{
    problem: EXAM_QUESTION,
    answer: 'Count paths with a per-cell cache keyed on (row, column).',
    rubric: 'Names the base case, the recurrence, and why overlap licenses the cache.',
  }],
});

// ── The detection that is actually missing ───────────────────────────────────

test('a carve that reproduces the exam question verbatim is caught', () => {
  // THE REPORTED BUG. COUNTER-EXAMPLE: this is the live behaviour — nothing in the
  // decompose pipeline compares the carve against the source at all, so the copy
  // ships and the only thing that notices is the professor.
  const spans = findVerbatimSpans(SOURCE, COPIED_OUTPUT);
  assert.ok(spans.length > 0, 'the copied exam question was not detected');
  assert.ok(
    spans.some((s) => EXAM_QUESTION.includes(s.text.trim())),
    'the detected span should be part of the exam question, not some other text',
  );
});

test('copiesVerbatim is the same answer as a yes/no, for a caller that only needs the flag', () => {
  assert.equal(copiesVerbatim(SOURCE, COPIED_OUTPUT), true);
});

test('a substring check on a long distinctive phrase is what fails today', () => {
  // Stated as the raw symptom, independent of the detector's shape — if the carve
  // literally contains the sentence, something is wrong regardless of how we detect
  // it. COUNTER-EXAMPLE: a "fix" that merely reorders whitespace would still leave
  // the sentence findable and this red.
  assert.equal(CLEAN_OUTPUT.includes(EXAM_QUESTION), false);
  assert.equal(copiesVerbatim(SOURCE, CLEAN_OUTPUT), false,
    'a clean carve must not be flagged — otherwise the guard blocks every carve');
});

// ── The negative half, so the guard cannot pass by flagging everything ───────

test('a carve that discusses the material in its own words is NOT flagged', () => {
  // COUNTER-EXAMPLE: a detector with too low a threshold flags every carve, the
  // retry loop never terminates, and uploads stop working entirely. This is the
  // expensive direction of a wrong fix, so it is pinned before the fix exists.
  assert.deepEqual(findVerbatimSpans(SOURCE, CLEAN_OUTPUT), []);
});

test('ordinary short overlap — shared technical vocabulary — is not copying', () => {
  // Any carve of this source WILL say "overlapping subproblems" and "base case".
  // COUNTER-EXAMPLE: matching on short runs makes the guard fire on the domain
  // vocabulary the carve is required to use.
  const vocabOnly = 'The learner must recognise overlapping subproblems and state the base cases.';
  assert.deepEqual(findVerbatimSpans(SOURCE, vocabOnly), []);
});

test('the copying threshold is a long run of words, and both sides of it are pinned', () => {
  // The boundary, explicitly, so a later tweak to minWords is a visible decision
  // rather than a silent one. Eight words is the default.
  const eight = 'the same cell is reachable by many route';           // 8 words, from SOURCE
  const three = 'the same cell';                                       // 3 words, from SOURCE
  assert.ok(findVerbatimSpans(SOURCE, eight, { minWords: 8 }).length > 0, 'at the threshold');
  assert.deepEqual(findVerbatimSpans(SOURCE, three, { minWords: 8 }), [], 'below the threshold');
});

test('an empty or missing source is not an excuse to crash the carve', () => {
  // Fail-soft: a source that could not be re-read must degrade to "cannot tell",
  // never throw. A guard that can break an upload is worse than the bug it guards.
  assert.deepEqual(findVerbatimSpans('', COPIED_OUTPUT), []);
  assert.deepEqual(findVerbatimSpans(null, COPIED_OUTPUT), []);
  assert.deepEqual(findVerbatimSpans(SOURCE, null), []);
});

test('the longest copied span is reported first, so a log line names the worst of it', () => {
  const twoCopies = `${EXAM_QUESTION}\n\nAlso: the same cell is reachable by many route prefixes`;
  const spans = findVerbatimSpans(SOURCE, twoCopies);
  assert.ok(spans.length >= 1);
  for (let i = 1; i < spans.length; i += 1) {
    assert.ok(spans[i - 1].words >= spans[i].words, 'spans should be ordered longest first');
  }
});

// ── The wiring — the half a correct detector does not fix ────────────────────
//
// Added 2026-09-19 after the first version of this file shipped the detector with
// nothing calling it. A guard that is correct and unreachable stops exactly zero
// verbatim carves, and from the outside it looks identical to one that works.

const runner = require('../../lib/decompose-runner.js');

function runnerDeps({ carveProblem, onStatus = () => {}, onStore = () => {} }) {
  return {
    decomposeSplitEnabled: true,
    DECOMPOSE_SOURCE_TOOL_SCHEMA: { type: 'object' },
    validateDecomposePayload: () => ({ valid: true, errors: [] }),
    db: {
      isEnabled: () => false,
      getProject: async () => null,
      listProjectSourceFiles: async () => [],
      listProjectMemories: async () => [],
      getProjectDecomposedSource: async () => null,
      getProjectDecomposition: async () => null,
      getProjectSourceText: async () => SOURCE,
      setProjectDecomposeStatus: async (_id, payload) => { onStatus(payload); },
      setProjectDecomposeOutput: async (_id, out) => { onStore(out); },
    },
    callModelWithTool: async () => ({
      stop_reason: 'tool_use',
      content: [{
        type: 'tool_use',
        name: 'decompose_source',
        input: {
          decomposed_source_material: 'Prose about counting routes on a grid.',
          decomposition: [{
            unit_id: 'U1',
            label: 'Overlapping subproblems',
            depends_on: [],
            seed: { problem: carveProblem, answer: 'a', rubric: 'r', extensions: [] },
          }],
          links: [],
        },
      }],
    }),
  };
}

test('a real carve that copies the exam question is FLAGGED by the pipeline', async () => {
  // COUNTER-EXAMPLE, proven by running it: comment out the findVerbatimSpans call in
  // runDecomposeCore (lib/decompose-runner.js, the "VERBATIM-COPY CHECK" block) and
  // this goes red while every detector test above stays green. That gap — correct
  // detector, nothing calling it — is exactly what this test exists for.
  const warnings = [];
  const statuses = [];
  const deps = runnerDeps({ carveProblem: EXAM_QUESTION, onStatus: (p) => statuses.push(p) });

  const out = await runner.runProjectDecompose({
    projectId: 'p-copy', userId: 'u1', deps,
    logger: { log() {}, error() {}, warn: (m) => warnings.push(String(m)) },
  });

  assert.equal(out.ran, true, 'the carve must still complete — the guard observes, it does not block');
  assert.ok(
    warnings.some((w) => w.includes('[verbatim-guard]')),
    'the pipeline ran a carve that copied the exam question and said nothing',
  );
  // And it must be recorded where a complaint can be checked against it, not only
  // in a log line nobody greps.
  const flagged = statuses.filter((p) => p && p.diag && p.diag.verbatim);
  assert.ok(flagged.length > 0, 'the finding never reached the run diagnostics');
  assert.ok(flagged[flagged.length - 1].diag.verbatim.longest_words >= 8);
});

test('a clean carve is neither flagged nor slowed', async () => {
  // The negative case at the PIPELINE level, not just the detector level. A wiring
  // that flags every carve would be caught here rather than by a professor.
  const warnings = [];
  const statuses = [];
  const deps = runnerDeps({
    carveProblem: 'A drone starts at one corner of a depot map and may travel only down or right. Count its routes.',
    onStatus: (p) => statuses.push(p),
  });

  const out = await runner.runProjectDecompose({
    projectId: 'p-clean', userId: 'u1', deps,
    logger: { log() {}, error() {}, warn: (m) => warnings.push(String(m)) },
  });

  assert.equal(out.ran, true);
  assert.equal(warnings.some((w) => w.includes('[verbatim-guard]')), false);
  assert.equal(statuses.some((p) => p && p.diag && p.diag.verbatim), false);
});

test('a carve is still STORED when the guard fires — observed, never enforced', async () => {
  // Taylor's standing constraint on this guard: blocking or retrying on a positive
  // puts an unbounded model loop behind an upload, which is worse than the bug.
  // COUNTER-EXAMPLE: a future edit that returns early on a positive fails here.
  let stored = null;
  const deps = runnerDeps({ carveProblem: EXAM_QUESTION, onStore: (o) => { stored = o; } });
  await runner.runProjectDecompose({
    projectId: 'p-store', userId: 'u1', deps,
    logger: { log() {}, error() {}, warn() {} },
  });
  assert.ok(stored, 'the carve was blocked by the guard');
  assert.equal(stored.decomposition.length, 1);
});
