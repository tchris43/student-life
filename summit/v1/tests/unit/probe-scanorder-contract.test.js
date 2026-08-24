// CONTRACT TEST — buildProberMessages is a shared surface, and <scan_order> is new
// cargo on it.
//
// Written at creation time per CLAUDE.md ("when the diff creates or changes a
// shared surface whose silent regression is expensive, write a contract test
// pinning the invariant consumers rely on"). Four consumers read this builder
// today: the probe-v2 chat handler (production), experiments/gapfinder/replay.js,
// experiments/gapfinder/apex.js, and tests/unit/probe-v2-prober.test.js. Three of
// them must be completely unaffected, and the fourth is the reason the parameter
// exists.
//
// The expensive silent failure here is the ANSWER KEY. buildProberMessages is the
// single chokepoint where sealProberPayload strips seed answers, rubrics, and
// bridge_value before anything reaches a model. A new block appended after that
// seal is a new way to leak past it, and nothing would fail loudly if it did — the
// scan would simply run with the answers in its context and score a learner who
// was handed them.

'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { buildProberMessages } = require('../../lib/probe-v2.js');

// A payload carrying every kind of thing the seal exists to remove.
const PAYLOAD = {
  principle_hierarchy: [
    { id: 'P1', label: 'The base case', depends_on: [] },
    { id: 'P2', label: 'The recursive case', depends_on: ['P1'] },
    { id: 'P3', label: 'The unwind', depends_on: ['P2'], bridge_value: 'SECRET-BRIDGE' },
  ],
  seeds: [{
    problem: 'Climb the staircase.',
    answer: 'SECRET-ANSWER-f(n)=f(n-1)+f(n-2)',
    rubric: 'SECRET-RUBRIC',
    extensions: ['SECRET-EXTENSION'],
  }],
  depth_target: 'the level the course operates at',
};
const CFG = { mode: 'gapfinder', gapfinder_target_areas: 5 };
const TURNS = [{ role: 'user', content: 'Begin.' }];

const textOf = (msgs) => msgs[0].content.map((b) => b.text).join('\n');

// THE DEFAULT MUST NOT MOVE. Every existing caller omits the new parameter, so
// omitting it has to produce exactly what it produced before the block existed.
// Counter-example: default withScanOrder to true → this fails.
test('omitting the flag leaves the message byte-identical — no block, same blocks', () => {
  const out = buildProberMessages(PAYLOAD, TURNS, CFG, false, false, false);
  assert.strictEqual(out[0].content.length, 2);         // config + payload, as before
  assert.strictEqual(textOf(out).includes('<scan_order>'), false);
});

test('with the flag, the block is present and names the map’s apex', () => {
  const out = buildProberMessages(PAYLOAD, TURNS, CFG, false, false, false, true);
  const text = textOf(out);
  assert.match(text, /<scan_order>/);
  assert.match(text, /P3 — The unwind \(2 beneath\)/);
});

// POSITION IS THE MEASURED CONFIGURATION, not a preference. The arm that produced
// the numbers in agent_fix_attempts 22 put the block AFTER the payload, and source
// doc §7 puts a short instruction-bearing block after long data. Shipping it
// somewhere else would make the recorded number a claim about a different prompt.
// Counter-example: move the push above the payload block → this fails.
test('the block sits AFTER the payload block, where it was measured', () => {
  const blocks = buildProberMessages(PAYLOAD, TURNS, CFG, false, false, false, true)[0].content;
  const payloadIdx = blocks.findIndex((b) => b.cache_control);
  const orderIdx = blocks.findIndex((b) => b.text.includes('<scan_order>'));
  assert.ok(payloadIdx >= 0 && orderIdx > payloadIdx, `payload ${payloadIdx}, scan_order ${orderIdx}`);
});

// THE ONE THAT MATTERS. The block is appended AFTER the seal, so it is the newest
// path by which the answer key could reach a model.
//
// SCOPED TO THE BLOCK, and the first draft of this test was wrong about that: it
// asserted over the whole message and failed on SECRET-RUBRIC — which comes from
// the PAYLOAD block, not this one. The seal is layered on purpose. sealProberPayload
// always strips seed answers and bridge_value; the rubric is governed separately by
// `stripRubric`, which production sets true for exactly this mode
// (lib/probe-v2.js, `stripRubric = effectiveMode === 'gapfinder'`). Asserting the
// wider claim here would have made this test a duplicate of the seal's own tests
// AND made it fail for a reason that has nothing to do with the change.
// Counter-example: have formatScanOrder emit anything from the raw payload beyond
// id/label/count — a seed's answer, a rubric, bridge_value → this fails.
test('the scan_order block itself carries no answer, rubric, extension, or bridge premise', () => {
  const blocks = buildProberMessages(PAYLOAD, TURNS, CFG, false, false, false, true)[0].content;
  const block = blocks.find((b) => b.text.includes('<scan_order>'));
  assert.ok(block, 'no scan_order block was emitted');
  for (const secret of ['SECRET-ANSWER', 'SECRET-RUBRIC', 'SECRET-EXTENSION', 'SECRET-BRIDGE']) {
    assert.strictEqual(block.text.includes(secret), false, `${secret} reached the model via <scan_order>`);
  }
});

// The Gap-Finder's own configuration strips the rubric at the seal. Pinned here
// because the block sits beside that payload and a future edit that reorders the
// seal's flags would otherwise only be caught somewhere far from this file.
test('in the Gap-Finder configuration the payload carries no answer or rubric either', () => {
  const text = textOf(buildProberMessages(PAYLOAD, TURNS, CFG, false, true, true, true));
  assert.strictEqual(text.includes('SECRET-ANSWER'), false);
  assert.strictEqual(text.includes('SECRET-RUBRIC'), false);
  assert.strictEqual(text.includes('SECRET-BRIDGE'), false);
});

// A model-authored hierarchy can be unusable. The block is orientation; a probe
// that cannot render it must still run, and the reference in the prompt dangling
// is the accepted degraded state (documented at the call site).
test('an unreadable hierarchy omits the block instead of throwing', () => {
  for (const bad of [{}, { principle_hierarchy: [] }, { principle_hierarchy: 'nope' }]) {
    const out = buildProberMessages(bad, TURNS, CFG, false, false, false, true);
    assert.strictEqual(textOf(out).includes('<scan_order>'), false);
  }
});

// A fan truncates to the top 8. The count of what was dropped has to be stated:
// a model handed 8 of 15 tops with no note would reasonably read them as all of
// them, and then "work down that list" means something different than intended.
test('a truncated list says how many tops it did not show', () => {
  const wide = {
    principle_hierarchy: [
      { id: 'root', label: 'root', depends_on: [] },
      ...Array.from({ length: 12 }, (_, i) => ({ id: 't' + i, label: 'top ' + i, depends_on: ['root'] })),
    ],
  };
  const text = textOf(buildProberMessages(wide, TURNS, CFG, false, false, false, true));
  assert.match(text, /4 further top-level concepts are not listed/);
});
