// @covers L2
//
// THE TWO-PHASE PROBE CARVE (Taylor, 2026-09-19).
//
// WHY IT EXISTS, in plain words: one upload triggers one model call that has to emit
// the teaching prose, the whole unit hierarchy, AND every unit's leaves, scoring path,
// open question and seed — in a single unbroken run, ~$1 and ~255 seconds, close to a
// 32,000-token cap. A bad draw at 90% through throws all of it away, which is the
// invisible retry a professor experiences as "it's just slow".
//
// THE SEAM: structure needs the whole source and produces little; per-unit content
// needs only its own unit and produces nearly everything. So this splits
// structure-from-content, NOT the source into byte ranges (which is why the project
// carve needs a reconcile pass, and why that pass is its own failure point).
//
// WHAT THESE TESTS PIN, and the order matters:
//   1. the assembled payload is EXACTLY what the single-shot carve produces — the
//      whole design is worthless if a downstream consumer has to change;
//   2. no single call carries the whole output — that is the point;
//   3. a unit failure costs one unit, not the carve;
//   4. and when it genuinely cannot finish, it DECLINES so the caller falls back to
//      the single-shot carve rather than stranding the professor.
//
// ⚠ DARK. Phase 2's prompt is Scott's pedagogy; the flag stays off until he reviews
// notes/specs/probe_carve_split_design.md. These tests exercise the ENGINE, which is
// why they inject prompts and a model rather than reading prompts/ off disk.
//
// HONEST FLOOR: none of this improves the model's draw quality, and no test here runs
// a real model. It proves the orchestration and the assembly. Whether a seed authored
// per-unit is as good as one authored with every other seed in view is a question only
// Scott and a real eval can answer.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const split = require('../../lib/probe-carve-split.js');
const { validateProbeCarve } = require('../../lib/probe-carve-validate.js');

// ---------------------------------------------------------------------------
// Fixtures shaped like the real contract, so a payload that passes here passes the
// real validator too — which is asserted directly below rather than assumed.
// ---------------------------------------------------------------------------
const STRUCTURE = {
  depth_target: 'Write the function and state its complexity.',
  links: [],
  decomposition: [
    { unit_id: 'U1', label: 'Base cases', depends_on: [] },
    { unit_id: 'U2', label: 'Overlapping subproblems', depends_on: ['U1'] },
    { unit_id: 'U3', label: 'Memo key and state', depends_on: ['U2'] },
  ],
};

function contentFor(unitId) {
  return {
    // Shaped to the REAL contract, not a guess: leaves need leaf_key + label, and
    // scoring_path steps need step_key + kind (derivable|input). The first version of
    // this fixture omitted all three and the validator caught it — which is the
    // fixture doing its job, since a payload that passes here must pass in production.
    canonical_branch: { label: `${unitId} branch`, canonical_text: `${unitId} canonical` },
    leaves: [{ leaf_key: `${unitId}_l1`, label: `${unitId} leaf`, canonical_text: `${unitId} leaf meaning`, kind: 'recall' }],
    open_question: `What does ${unitId} actually buy you?`,
    scoring_n: 2,
    // The element substrate's own rules, learned from the validator rather than
    // assumed: an INPUT step points at a leaf and carries no canonical (the leaf holds
    // it); a DERIVABLE step carries the element it produces and what it builds on.
    scoring_path: [
      { step_key: `${unitId}_s1`, kind: 'input', leaf_ref: `${unitId}_l1`, prompt: `${unitId} step one` },
      {
        step_key: `${unitId}_s2`,
        kind: 'derivable',
        element: `${unitId} element`,
        builds_on: [`${unitId}_s1`],
        prompt: `${unitId} step two`,
        canonical: `${unitId} answer two`,
      },
    ],
    seed: {
      problem: `A problem about ${unitId}.`,
      answer: `The answer for ${unitId}.`,
      rubric: `Credit for naming ${unitId}.`,
      extensions: [],
    },
  };
}

const PROSE = 'Teaching material: the facts, terms and worked examples a tutor teaches from.';

// A model double that routes by TOOL NAME, records every call, and can be told to fail
// specific units a given number of times. The call log is the instrument for every
// "who was asked what" assertion below.
function makeModel({ failUnits = {}, structureFails = 0 } = {}) {
  const calls = [];
  let structureAttempts = 0;
  const unitAttempts = {};
  const model = async (systemPrompt, messages, tool, options) => {
    calls.push({ tool: tool.name, systemPrompt, messages, options });
    if (tool.name === split.STRUCTURE_TOOL.name) {
      structureAttempts += 1;
      if (structureAttempts <= structureFails) return { stop_reason: 'end_turn', content: [] };
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: tool.name, input: JSON.parse(JSON.stringify(STRUCTURE)) }] };
    }
    if (tool.name === split.PROSE_TOOL.name) {
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: tool.name, input: { decomposed_source_material: PROSE } }] };
    }
    // Unit content. Which unit is identified from the message the orchestrator sent.
    // MATCH ON THE FIELD, not a bare id: `depends_on: ['U1']` inside U2's own entry
    // means a substring search for 'U1' hits on U2's call and the double hands back
    // the wrong unit's content — which reads as an assembly bug in the module under
    // test rather than a flaw in the double.
    const body = messages.map((m) => m.content).join('\n');
    const unitId = ['U1', 'U2', 'U3'].find((u) => body.includes(`"unit_id":"${u}"`));
    unitAttempts[unitId] = (unitAttempts[unitId] || 0) + 1;
    if (unitAttempts[unitId] <= (failUnits[unitId] || 0)) {
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: tool.name, input: { seed: null } }] };
    }
    return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: tool.name, input: contentFor(unitId) }] };
  };
  return { model, calls, unitAttempts };
}

function deps(overrides = {}) {
  const { model, calls, unitAttempts } = makeModel(overrides.modelOpts || {});
  return {
    calls,
    unitAttempts,
    opts: {
      callModelWithTool: model,
      structurePrompt: 'STRUCTURE PROMPT',
      unitPrompt: 'UNIT PROMPT',
      prosePrompt: 'PROSE PROMPT',
      logger: { log() {}, warn() {}, error() {} },
      ...overrides.opts,
    },
  };
}

const SOURCE = 'A chapter about dynamic programming on grids.';

// ── 1. The output contract is unchanged ─────────────────────────────────────

test('the assembled payload passes the REAL probe validator', async () => {
  // THE LOAD-BEARING TEST. The entire design is worthless if a downstream consumer has
  // to change — the whole point is that assembly is deterministic code producing the
  // same artifact. COUNTER-EXAMPLE: assembling into a different shape (say, content
  // alongside the units instead of merged onto them) fails here and nowhere else.
  const d = deps();
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.ok, true, `split carve declined: ${out.reason}`);
  const { valid, errors } = validateProbeCarve(out.payload);
  assert.equal(valid, true, `assembled payload failed the real validator: ${JSON.stringify(errors)}`);
});

test('every unit from the structure phase survives into the payload, with its content merged on', async () => {
  const d = deps();
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.payload.decomposition.length, 3);
  for (const unit of out.payload.decomposition) {
    // structure fields
    assert.ok(unit.unit_id && unit.label, 'a unit lost its identity in assembly');
    // content fields
    assert.ok(unit.seed && unit.seed.problem.includes(unit.unit_id),
      `unit ${unit.unit_id} got the wrong unit's seed`);
    assert.ok(Array.isArray(unit.scoring_path) && unit.scoring_path.length === 2);
    assert.equal(unit.scoring_n, 2);
  }
});

test('the depth target and the prose come through untouched', async () => {
  // depth_target is echoed, never rewritten (Scott) — and the prose is what the Prober
  // reads as its context on the material (probe-v2.js _formatProberPayload stringifies
  // the whole payload). Losing either is silent.
  const d = deps();
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.payload.depth_target, STRUCTURE.depth_target);
  assert.equal(out.payload.decomposed_source_material, PROSE);
});

// ── 2. No single call carries everything ────────────────────────────────────

test('structure is asked for ONCE, and content once per unit', async () => {
  // The shape of the win. COUNTER-EXAMPLE: an implementation that re-sends the whole
  // hierarchy per unit, or re-runs structure per unit, costs more than the single-shot
  // carve it replaces.
  const d = deps();
  await split.runSplitProbeCarve(SOURCE, d.opts);
  const byTool = d.calls.reduce((acc, c) => { acc[c.tool] = (acc[c.tool] || 0) + 1; return acc; }, {});
  assert.equal(byTool[split.STRUCTURE_TOOL.name], 1);
  assert.equal(byTool[split.PROSE_TOOL.name], 1);
  assert.equal(byTool[split.UNIT_TOOL.name], 3, 'one content call per unit');
});

test('a unit call is never asked to author another unit', async () => {
  // The seam, asserted. Each content call must name its own unit and must not be handed
  // the other units' content to copy. COUNTER-EXAMPLE: passing the whole structure
  // blob as the unit payload — the model then re-emits everything and the output size
  // problem comes straight back.
  const d = deps();
  await split.runSplitProbeCarve(SOURCE, d.opts);
  const unitCalls = d.calls.filter((c) => c.tool === split.UNIT_TOOL.name);
  assert.equal(unitCalls.length, 3);
  for (const call of unitCalls) {
    // Read the message CONTENT, not a re-stringified copy of the array — the latter
    // escapes the quotes and matches nothing, which is a property of the assertion
    // rather than of the code under test.
    const body = call.messages.map((m) => m.content).join('\n');
    const named = ['U1', 'U2', 'U3'].filter((u) => body.includes(`"unit_id":"${u}"`));
    assert.equal(named.length, 1, `a unit call named ${named.length} units as its target, should be exactly 1`);
    // And the roster must be LABELS only — an id in there would let the model treat a
    // sibling as a second target, and gives it content to copy.
    assert.ok(!body.includes('"unit_id":"U1","label"') || named[0] === 'U1');
  }
});

test('every model call forces its tool', async () => {
  // Same reasoning as the single-shot carve: a phase that answers in prose is a decline
  // the professor waits through for nothing.
  const d = deps();
  await split.runSplitProbeCarve(SOURCE, d.opts);
  for (const call of d.calls) {
    assert.deepEqual(call.options.tool_choice, { type: 'tool', name: call.tool },
      `${call.tool} did not force its tool`);
  }
});

test('the per-unit calls run with bounded concurrency, never all at once', async () => {
  // A 40-unit carve firing 40 concurrent Opus calls is a rate-limit incident, and the
  // 429 would present as a carve failure. COUNTER-EXAMPLE: a bare Promise.all.
  //
  // THE CAP GOVERNS UNIT CALLS. Total in-flight can be cap+1, because the prose call
  // deliberately runs alongside the fan-out (see the overlap test below). Asserting on
  // the total rather than on unit calls is how the first version of this test read a
  // peak of 3 against a cap of 2 and looked like a concurrency bug.
  let unitsInFlight = 0;
  let unitPeak = 0;
  let totalInFlight = 0;
  let totalPeak = 0;
  const d = deps();
  const inner = d.opts.callModelWithTool;
  d.opts.callModelWithTool = async (sys, msgs, tool, options) => {
    const isUnit = tool.name === split.UNIT_TOOL.name;
    totalInFlight += 1; totalPeak = Math.max(totalPeak, totalInFlight);
    if (isUnit) { unitsInFlight += 1; unitPeak = Math.max(unitPeak, unitsInFlight); }
    await new Promise((r) => setTimeout(r, 5));
    try { return await inner(sys, msgs, tool, options); } finally {
      totalInFlight -= 1;
      if (isUnit) unitsInFlight -= 1;
    }
  };
  d.opts.concurrency = 2;
  await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.ok(unitPeak <= 2, `peak unit concurrency was ${unitPeak}, cap was 2`);
  assert.ok(totalPeak <= 3, `total in-flight peaked at ${totalPeak}; expected at most cap+1 (prose)`);
});

test('the prose call OVERLAPS the unit fan-out rather than blocking it', async () => {
  // THE SPEED FIX, measured before it was written: the first real run took 309s on a
  // 9-unit carve with the prose call sitting between the structure and the units,
  // depending on neither. It now starts before the fan-out and is collected after.
  //
  // COUNTER-EXAMPLE, proven by running it: awaiting the prose call where it used to
  // sit — before the unit loop — turns this red, because no unit call would still be
  // open when the prose call finishes.
  let proseEnded = null;
  const unitStarts = [];
  let clock = 0;
  const d = deps();
  const inner = d.opts.callModelWithTool;
  d.opts.callModelWithTool = async (sys, msgs, tool, options) => {
    if (tool.name === split.UNIT_TOOL.name) unitStarts.push(clock += 1);
    await new Promise((r) => setTimeout(r, 5));
    const out = await inner(sys, msgs, tool, options);
    if (tool.name === split.PROSE_TOOL.name) proseEnded = clock += 1;
    return out;
  };
  await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.ok(proseEnded !== null, 'the prose call never ran');
  assert.ok(unitStarts.length > 0, 'no unit calls ran');
  assert.ok(unitStarts[0] < proseEnded,
    `a unit call must start before the prose call finishes — prose finished at ${proseEnded}, `
    + `first unit started at ${unitStarts[0]}`);
});

// ── 3. A unit failure costs one unit ────────────────────────────────────────

test('a unit whose content comes back unusable is retried on its own', async () => {
  // THE WHOLE POINT. Today a bad draw discards the entire carve. Here it should cost
  // one small call. COUNTER-EXAMPLE: restarting the carve on any unit failure — which
  // is the single-shot behaviour this design exists to replace.
  const d = deps({ modelOpts: { failUnits: { U2: 1 } } });
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.ok, true, `declined instead of retrying one unit: ${out.reason}`);
  assert.equal(d.unitAttempts.U2, 2, 'U2 should have been retried exactly once');
  assert.equal(d.unitAttempts.U1, 1, 'a healthy unit must not be re-run because another failed');
  assert.equal(d.unitAttempts.U3, 1);
});

// ── 4. When it cannot finish, it declines rather than stranding anyone ──────

test('a unit that keeps failing makes the SPLIT decline, so the caller can fall back', async () => {
  // The floor. A professor whose material will not decompose is a dead pilot surface,
  // so the split must hand back a decline and let the existing single-shot carve try —
  // never ship a probe with a unit missing its seed.
  // COUNTER-EXAMPLE: returning ok with an incomplete decomposition would put a
  // half-authored probe in front of a class, and the validator is the only thing that
  // would notice.
  const d = deps({ modelOpts: { failUnits: { U2: 99 } } });
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.ok, false);
  assert.ok(/unit/i.test(out.reason), `reason should name the unit failure, got "${out.reason}"`);
});

test('a failed structure phase declines immediately without authoring any unit', async () => {
  // No structure means no units to author. Spending per-unit calls anyway would burn
  // money to produce nothing. COUNTER-EXAMPLE: running phase 2 off an empty hierarchy.
  const d = deps({ modelOpts: { structureFails: 99 } });
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.ok, false);
  assert.equal(d.calls.filter((c) => c.tool === split.UNIT_TOOL.name).length, 0,
    'no unit content should be authored when the structure never arrived');
});

test('a structure phase with zero units declines rather than assembling an empty probe', async () => {
  // First-use / degenerate case. An empty carve validates as "a probe with nothing in
  // it" downstream and would strand a class on a blank diagnostic.
  const d = deps();
  d.opts.callModelWithTool = async (_s, _m, tool) => ({
    stop_reason: 'tool_use',
    content: [{ type: 'tool_use', name: tool.name, input: { decomposition: [], depth_target: 'x', links: [] } }],
  });
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.ok, false);
  // PINS THE GUARD, not just the outcome. Proven by injection 2026-09-19: asserting
  // only `ok === false` passed even with the empty-hierarchy guard deleted, because
  // the validator rejects the assembled payload a moment later for its own reasons.
  // The guard still earns its place — it stops a pointless prose call and a pointless
  // pass over zero units — but the test has to name it or it pins nothing.
  assert.equal(out.reason, 'structure_empty');
  assert.equal(d.calls.filter((c) => c.tool === split.UNIT_TOOL.name).length, 0,
    'no unit content should be authored for an empty hierarchy');
});

test('a missing prompt declines instead of calling the model with nothing', async () => {
  // The flag is off and the prompts are drafts; a deploy where one is absent must cost
  // nothing rather than sending an empty system prompt to Opus.
  const d = deps();
  delete d.opts.unitPrompt;
  const out = await split.runSplitProbeCarve(SOURCE, d.opts);
  assert.equal(out.ok, false);
  assert.equal(d.calls.length, 0, 'no model call should be made with a missing prompt');
});

// ── 5. The dispatch — two locks, and the single-shot carve as the floor ─────
//
// Added after the engine was green. The engine being correct is worth nothing if the
// carve either never reaches it or reaches it when it should not — and the second is
// the dangerous direction, because behind that flag is a redistribution of SCOTT'S
// pedagogy that he has not reviewed.

const probeCarve = require('../../lib/probe-carve.js');

test('the split is UNAVAILABLE while the flag is off', () => {
  delete process.env.PROBE_CARVE_SPLIT_ENABLED;
  assert.equal(probeCarve.splitCarveDeps({ log() {}, warn() {}, error() {} }), null);
});

test('the flag is now the ONLY lock — Taylor removed the scaffold lock 2026-09-19', (t) => {
  // HISTORY, because this reverses a decision made hours earlier in the same session.
  // The split originally shipped behind TWO locks: the flag, and an ENGINEERING SCAFFOLD
  // sentinel in each phase prompt, so that flipping the flag alone could not put
  // placeholder text in front of a professor's material.
  //
  // That second lock existed because the prompts were EMPTY. They are not any more —
  // Scott's instructions were ported into them verbatim (sliced out of
  // agent_probe_decomposer.md by section, never retyped), so the sentinel would now be
  // guarding real pedagogy that simply has not been reviewed. Taylor ruled 2026-09-19
  // that unreviewed is acceptable and the split should ship.
  //
  // WHAT IS THEREFORE TRUE NOW, and it is worth saying plainly: one env var in Render
  // puts a three-call carve in front of a real upload, and Scott has not seen the split.
  // COUNTER-EXAMPLE: if a future edit re-adds a sentinel to any phase prompt, this goes
  // red — which is the right outcome, because it would mean the split silently stopped
  // running while appearing enabled.
  t.after(() => { delete process.env.PROBE_CARVE_SPLIT_ENABLED; });
  process.env.PROBE_CARVE_SPLIT_ENABLED = '1';
  const d = probeCarve.splitCarveDeps({ log() {}, warn() {}, error() {} });
  assert.ok(d, 'the flag should now unlock the split on its own');
  assert.ok(d.structurePrompt.length > 2000, 'the structure prompt must carry real pedagogy, not a stub');
  assert.ok(d.unitPrompt.length > 2000, 'the unit prompt must carry real pedagogy, not a stub');
  assert.ok(d.prosePrompt.length > 2000, 'the prose prompt must carry real pedagogy, not a stub');
});

test('the ported prompts kept Scott’s instructions verbatim, not paraphrased', (t) => {
  // The split promised a REDISTRIBUTION, never a rewrite. These are load-bearing
  // sentences lifted from agent_probe_decomposer.md; if a future edit starts
  // paraphrasing his pedagogy to "fit" a phase, this is what catches it.
  t.after(() => { delete process.env.PROBE_CARVE_SPLIT_ENABLED; });
  process.env.PROBE_CARVE_SPLIT_ENABLED = '1';
  const d = probeCarve.splitCarveDeps({ log() {}, warn() {}, error() {} });
  const source = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', '..', 'prompts', 'agent_probe_decomposer.md'), 'utf8');

  const MUST_SURVIVE = [
    // the confidentiality boundary — in every phase, because every phase writes ground truth
    'Everything you produce is confidential ground truth',
    // measurement, not teaching — the whole posture
    'A probe is an evaluator, not a teaching tool.',
    // the anti-invention rule, which is the one that protects a real learner's read
    'When in doubt, omit rather than invent.',
  ];
  for (const line of MUST_SURVIVE) {
    assert.ok(source.includes(line), `fixture drift: "${line}" is no longer in the source prompt`);
    for (const [name, text] of Object.entries(d)) {
      assert.ok(text.includes(line), `${name} dropped: "${line}"`);
    }
  }
  // And the phase-specific pedagogy landed where it belongs, not everywhere.
  assert.ok(d.unitPrompt.includes('# THE SEEDS'), 'seed pedagogy must reach the unit phase');
  assert.ok(!d.structurePrompt.includes('# THE SEEDS'), 'the structure phase must not be asked to author seeds');
  assert.ok(d.structurePrompt.includes('# THE DECOMPOSITION'), 'structure pedagogy must reach the structure phase');
});

test('a real prompt with the flag on DOES unlock it — the lock is not simply broken', (t) => {
  // The negative case. Without this, a splitCarveDeps that returned null
  // unconditionally would pass every test above and the feature would be dead code.
  t.after(() => { delete process.env.PROBE_CARVE_SPLIT_ENABLED; });
  process.env.PROBE_CARVE_SPLIT_ENABLED = '1';
  const real = probeCarve.loadSplitPrompt('agent_probe_decomposer.md', { log() {}, warn() {}, error() {} });
  assert.ok(real && real.length > 100, 'the published decomposer prompt should load and not be a scaffold');
});

test('when the split DECLINES, the single-shot carve still runs', async () => {
  // THE FLOOR. The split is the experiment; the single call is what a professor is
  // owed. COUNTER-EXAMPLE: returning the split's decline from runProbeCarve would
  // turn every split failure into a carve failure, which is strictly worse than not
  // having built it.
  let singleShotRan = false;
  const out = await probeCarve.runProbeCarve('SOURCE', {
    prompt: 'SINGLE SHOT PROMPT',
    // Force the split on via injection rather than env, so this test cannot leak a
    // flag into another file.
    splitDeps: { structurePrompt: 's', unitPrompt: 'u', prosePrompt: 'p' },
    logger: { log() {}, warn() {}, error() {} },
    callModelWithTool: async (_sys, _msgs, tool) => {
      if (tool.name === split.STRUCTURE_TOOL.name) return { stop_reason: 'end_turn', content: [] };
      singleShotRan = true;
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: tool.name, input: { decomposition: [], depth_target: 'x' } }] };
    },
  });
  assert.equal(singleShotRan, true, 'the single-shot carve must still be attempted');
  assert.notEqual(out.via, 'split');
});

test('a successful split is labelled, so a carve can be attributed afterwards', async () => {
  // Without `via`, a payload carved by the split and one carved by the single call are
  // indistinguishable in the logs — and the whole reason for shipping this dark is to
  // compare them.
  const d = deps();
  const out = await probeCarve.runProbeCarve(SOURCE, {
    splitDeps: { structurePrompt: 's', unitPrompt: 'u', prosePrompt: 'p' },
    logger: { log() {}, warn() {}, error() {} },
    callModelWithTool: d.opts.callModelWithTool,
  });
  assert.equal(out.ok, true);
  assert.equal(out.via, 'split');
});
