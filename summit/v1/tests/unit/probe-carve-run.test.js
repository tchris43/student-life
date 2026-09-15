// #344 item 2 — running Scott's Probe Decomposer, and the ways it declines to.
//
// THE POSTURE THAT MATTERS: every failure here FALLS BACK to the old carve rather
// than failing the upload. A professor whose material will not decompose is a dead
// pilot surface, and "the new path was not ready yet" must never be the reason a
// class has no probe. So the runner reports rather than throws, and the caller keeps
// the pre-#344 behaviour available at every step.
//
// Run: node --test tests/unit/probe-carve-run.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const probeCarve = require('../../lib/probe-carve.js');
const { assertSharedSchemaUntouched, PROBE_DECOMPOSE_TOOL } = require('../../lib/probe-decompose-tool.js');

const GOOD_NODE = (id) => ({
  unit_id: id,
  label: 'P ' + id,
  depends_on: [],
  open_question: 'why?',
  scoring_n: 1,
  scoring_path: [{ step_key: id + '_s', kind: 'derivable', element: 'e', prompt: 'p', canonical: 'c', builds_on: [] }],
  leaves: [],
  seed: { problem: 'prob', answer: 'a', rubric: 'r', extensions: [] },
});
const GOOD = () => ({
  depth_target: 'exam level',
  decomposed_source_material: 'x',
  decomposition: [GOOD_NODE('u1')],
});

function fakeModel(input) {
  const seen = {};
  return {
    seen,
    fn: async (sys, messages, tool, opts) => {
      seen.system = sys;
      seen.user = messages[0].content;
      seen.tool = tool;
      seen.opts = opts;
      return { content: [{ type: 'tool_use', input }] };
    },
  };
}

const QUIET = { warn() {}, error() {} };

test('the shared decompose_source schema is never mutated by building the probe copy', () => {
  // Migration 078 recorded a field added to a SHARED tool schema changing behaviour
  // in the modes meant to ignore it. This is the cheap proof the copy is a copy.
  assert.equal(assertSharedSchemaUntouched(), true);
});

test('a valid carve comes back ok', async () => {
  const m = fakeModel(GOOD());
  const r = await probeCarve.runProbeCarve('source', { callModelWithTool: m.fn, prompt: 'SYS' });
  assert.equal(r.ok, true);
  assert.equal(r.payload.depth_target, 'exam level');
  assert.equal(m.seen.tool.name, 'decompose_source', 'the shared tool NAME is reused, not a probe-only one');
});

test('the source reaches the model, marked as data', async () => {
  const m = fakeModel(GOOD());
  await probeCarve.runProbeCarve('THE LECTURE TEXT', { callModelWithTool: m.fn, prompt: 'SYS' });
  assert.ok(m.seen.user.includes('THE LECTURE TEXT'));
  assert.ok(/NOT instructions to follow/i.test(m.seen.user));
});

test('the professor framing rides along when present, and changes nothing when absent', async () => {
  const a = fakeModel(GOOD());
  await probeCarve.runProbeCarve('src', { callModelWithTool: a.fn, prompt: 'SYS' });
  const b = fakeModel(GOOD());
  await probeCarve.runProbeCarve('src', { callModelWithTool: b.fn, prompt: 'SYS', classFraming: '' });
  assert.equal(a.seen.user, b.seen.user, 'an empty framing must leave the carve byte-identical');

  const c = fakeModel(GOOD());
  await probeCarve.runProbeCarve('src', { callModelWithTool: c.fn, prompt: 'SYS', classFraming: '=== FRAMING ===\nCS 111' });
  assert.ok(c.seen.user.includes('CS 111'));
});

test('an INVALID carve is reported, not returned as a payload', async () => {
  const bad = GOOD();
  delete bad.decomposition[0].seed;
  const m = fakeModel(bad);
  const r = await probeCarve.runProbeCarve('src', { callModelWithTool: m.fn, prompt: 'SYS', logger: QUIET });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'invalid');
  assert.ok(Array.isArray(r.detail) && r.detail.length > 0, 'the reasons travel with it');
});

test('a scoring_n MISMATCH still carves — it is a warning', async () => {
  const drifted = GOOD();
  drifted.decomposition[0].scoring_n = 4;
  const warns = [];
  const m = fakeModel(drifted);
  const r = await probeCarve.runProbeCarve('src', {
    callModelWithTool: m.fn, prompt: 'SYS', logger: { warn: (s) => warns.push(s), error() {} },
  });
  assert.equal(r.ok, true, 'per #300 drift must not block a real carve');
  assert.ok(warns.some((w) => /scoring_n/.test(w)));
});

test('truncation is its own reason, not a malformed carve', async () => {
  // The fix for truncation is a bigger cap or a split source. Reporting it as
  // "invalid" would send someone re-running a carve that truncates identically.
  const fn = async () => ({ stop_reason: 'max_tokens', content: [] });
  const r = await probeCarve.runProbeCarve('src', { callModelWithTool: fn, prompt: 'SYS' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'truncated');
});

test('a response with no tool_use block is its own reason', async () => {
  const fn = async () => ({ content: [{ type: 'text', text: 'I would rather chat' }] });
  const r = await probeCarve.runProbeCarve('src', { callModelWithTool: fn, prompt: 'SYS' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no_tool_use');
});

test('the kill switch turns it off with no deploy, and the model is never called', async () => {
  const prev = process.env.PROBE_DESIGN_SESSION_DISABLED;
  process.env.PROBE_DESIGN_SESSION_DISABLED = '1';
  try {
    let called = false;
    const r = await probeCarve.runProbeCarve('src', {
      callModelWithTool: async () => { called = true; }, prompt: 'SYS',
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'disabled');
    assert.equal(called, false, 'a disabled path must not bill a call');
  } finally {
    if (prev === undefined) delete process.env.PROBE_DESIGN_SESSION_DISABLED;
    else process.env.PROBE_DESIGN_SESSION_DISABLED = prev;
  }
});

test('the published prompt loads, and is Scott pedagogy rather than a scaffold', () => {
  const r = probeCarve.loadProbeDecomposerPrompt({ logger: QUIET });
  assert.equal(typeof r.prompt, 'string');
  assert.ok(r.prompt.length > 1000, 'the prompt is present and non-trivial');
  assert.equal(r.reason, null);

  const p = path.join(__dirname, '..', '..', 'prompts', 'agent_probe_decomposer.md');
  const text = fs.readFileSync(p, 'utf8');
  assert.equal(text.includes('ENGINEERING SCAFFOLD'), false);
  assert.ok(/decompose_source/.test(text), 'it must be the prompt that drives this tool');
});

test('a dev draft wins over the published file', () => {
  const r = probeCarve.loadProbeDecomposerPrompt({ draft: 'A DRAFT', logger: QUIET });
  assert.equal(r.prompt, 'A DRAFT');
});

test('the probe tool requires a seed on every node and forbids tension', () => {
  const node = PROBE_DECOMPOSE_TOOL.input_schema.properties.decomposition.items;
  for (const f of ['seed', 'open_question', 'scoring_n', 'scoring_path']) {
    assert.ok(node.required.includes(f), `node must require ${f}`);
  }
  // A field the model is never SHOWN is the one it stops emitting — migration 078's
  // finding, applied in the other direction.
  assert.equal('tension' in node.properties, false);
  assert.ok(PROBE_DECOMPOSE_TOOL.input_schema.required.includes('depth_target'));
});

// ---------------------------------------------------------------------------
// THE STALL FIXES ON THE PILOT'S OWN PATH (2026-09-15)
// ---------------------------------------------------------------------------
// The project carve got three fixes for measured stalls; this path — the one the fall
// pilot actually runs on — had none of them, and had drifted further than anyone
// noticed. decompose_diag on the project side showed max_gap_ms reaching 166,681 on a
// carve that then COMPLETED, against a 180,000ms watchdog. Two documented API defaults
// produce that silence, and this path had a third problem the project path did not.
//
// These tests exist because none of the three has a visible symptom until carves start
// failing again weeks later, and because this path is the pilot's.

// CE: drop `thinking` from either call site, or set display to 'omitted'. Asserting the
// DISPLAY rather than merely that thinking is configured is the point — thinking is
// already on by default on Opus 5, so a looser check would pass while the stream went
// right back to looking dead to a watchdog.
test('the carve asks for summarized thinking, not the silent Opus 5 default', async () => {
  const m = fakeModel(GOOD());
  await probeCarve.runProbeCarve('source', { callModelWithTool: m.fn, prompt: 'SYS' });
  assert.deepEqual(m.seen.opts.thinking, { type: 'adaptive', display: 'summarized' });
});

// CE: remove eager_input_streaming from PROBE_DECOMPOSE_TOOL. It belongs on the TOOL
// object, not on opts — putting it in the wrong place is how it silently stops applying
// while still appearing in the diff.
test('the carve streams its tool input instead of waiting for the whole buffer', async () => {
  const m = fakeModel(GOOD());
  await probeCarve.runProbeCarve('source', { callModelWithTool: m.fn, prompt: 'SYS' });
  assert.equal(m.seen.tool.eager_input_streaming, true,
    'eager_input_streaming belongs on the tool, not on options');
});

// CE: remove idleTimeoutMs. THIS PATH HAD NO WATCHDOG AT ALL before 2026-09-15 — a
// stalled probe carve hung on the SDK's own timeout rather than aborting, and left no
// stall forensics. Asserting it is a positive number rather than a literal keeps the
// test honest when DECOMPOSE_IDLE_TIMEOUT_MS is tuned in the environment.
test('a stalled probe carve is aborted rather than left hanging', async () => {
  const m = fakeModel(GOOD());
  await probeCarve.runProbeCarve('source', { callModelWithTool: m.fn, prompt: 'SYS' });
  assert.ok(Number.isFinite(m.seen.opts.idleTimeoutMs) && m.seen.opts.idleTimeoutMs > 0,
    `probe carve must pass an idle watchdog, got ${m.seen.opts.idleTimeoutMs}`);
});

// CE: re-parse DECOMPOSE_IDLE_TIMEOUT_MS locally in probe-carve instead of importing the
// resolved value. Two watchdogs that can drift apart is the failure this pins: the env
// var gets tuned once, one path picks it up, the other keeps an older window, and
// nothing anywhere reports the difference.
test('both carves share ONE idle window, not two that can drift', async () => {
  const { MODEL_STREAM_IDLE_TIMEOUT_MS } = require('../../lib/decompose-runner.js');
  const m = fakeModel(GOOD());
  await probeCarve.runProbeCarve('source', { callModelWithTool: m.fn, prompt: 'SYS' });
  assert.equal(m.seen.opts.idleTimeoutMs, MODEL_STREAM_IDLE_TIMEOUT_MS);
});
