// Contract test — `application_read`, the score card's "How you did on the final
// problem" section.
//
// WHY (2026-08-03). The closing transfer problem is the one unaided attempt a session
// builds toward, and the teaching agent's inline correction on Taylor's answer was the
// single best piece of feedback in that session — it confirmed the four parts landed,
// then showed his discriminator reasoning was sound but applied to a pair that doesn't
// actually compete. The score card showed "62 ↑52". Taylor: "I would want to hear this
// in the score." index.html had carried a deferred SEAM at that exact slot since
// 2026-07-17, blocked on there being no isolated A4 field. This is that field.
//
// THE INVARIANT PINNED HERE: `application_read` is OPTIONAL and additive — a score
// without it must validate and behave exactly as before. A required field is one the
// model can silently omit into an Ajv failure, and the scoring retry loop is an
// expensive place to discover that.
//
// Counter-examples (must turn these red):
//   * moving application_read into required[]        → test 2
//   * dropping it from properties while additionalProperties:false → test 1
//   * widening the schema to accept a non-string     → test 3
//
// Run: node --test tests/unit/score-application-read.test.js

'use strict';

process.env.SUMMIT_TEST_AUTH = '1';
process.env.TEST_MOCK_ANTHROPIC = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Ajv = require('ajv');
const { SCORING_TOOL_SCHEMA } = require('../../server.js');

const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(SCORING_TOOL_SCHEMA);

const BASE = {
  score: 62,
  starting_point: 14,
  reasoning: 'Holistic, prof-audience read of the whole session.',
  gaps: 'Hash map mechanics; edge-case enumeration depth.',
};

const REAL_READ = 'All four parts are there. One thing worth sharpening: you ruled out hash '
  + 'map because the problem wants a contiguous substring — but the sliding-window solution '
  + 'uses a hash map internally, so it is part of the right answer, not the wrong one. The '
  + 'nearer wrong pattern here is brute force.';

test('a score WITH application_read validates', () => {
  assert.equal(validate({ ...BASE, application_read: REAL_READ }), true,
    ajv.errorsText(validate.errors));
});

// The load-bearing one: every score written before this field existed, and every score
// from a prompt that has not been updated yet, must still pass.
test('a score WITHOUT application_read still validates (optional, additive)', () => {
  assert.equal(validate({ ...BASE }), true, ajv.errorsText(validate.errors));
  assert.ok(!(SCORING_TOOL_SCHEMA.required || []).includes('application_read'),
    'application_read must NOT be required — an omitted required field fails Ajv and '
    + 'burns a scoring retry');
});

test('a non-string application_read is rejected, not coerced', () => {
  assert.equal(validate({ ...BASE, application_read: 42 }), false);
  assert.equal(validate({ ...BASE, application_read: { text: 'x' } }), false);
});

test('the remaining required fields are still required (the field did not loosen the contract)', () => {
  // `starting_point` LEFT this list on 2026-08-19 (#290, Scott) — see the block at the
  // bottom of this file. The other three are unchanged: a score with no number, no
  // reasoning or no gaps is a real A4 failure and must stay loud.
  for (const missing of ['score', 'reasoning', 'gaps']) {
    const payload = { ...BASE };
    delete payload[missing];
    assert.equal(validate(payload), false, `${missing} must still be required`);
  }
});

// The card half of the contract: the section renders only when the field carries text,
// so an un-updated prompt cannot produce an empty header on a learner's card.
test('index.html gates the section on non-empty text and renders it above the gaps', () => {
  const page = fs.readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');

  const guard = page.indexOf("typeof application_read === 'string' && application_read.trim()");
  assert.notEqual(guard, -1,
    'the section must be gated on non-empty text — a blank string would render a header '
    + 'with nothing under it');

  // Anchor on the ASSIGNMENTS, not the copy. The gaps wording also appears in a
  // 2026-07-30 comment far earlier in the file, and matching that would compare this
  // section against a comment instead of the real header.
  const header = page.indexOf("applicationHeader.textContent = 'How you did on the final problem'");
  const gapsHeader = page.indexOf('gapsHeader.textContent =');
  assert.notEqual(header, -1, 'the section header went missing');
  assert.notEqual(gapsHeader, -1, 'the gaps header went missing');
  assert.ok(header < gapsHeader,
    'this reads as "how the thing you just did went", so it belongs ABOVE the '
    + 'forward-looking gaps section');

  // It must NOT be folded into the collapsed reasoning toggle: reasoning is holistic and
  // prof-audience, this is the learner's own closing attempt.
  const collapsed = page.indexOf('// Reasoning — collapsed behind a toggle');
  assert.ok(collapsed === -1 || header < collapsed,
    'the capstone read must not live inside the collapsed reasoning section');
});

// --- #290: starting_point is OPTIONAL (Scott 2026-08-19) -----------------------------

test('starting_point is NOT required — a score without it validates', () => {
  // Scott's deploy-gate condition (b). The element-scorer emits a starting point only
  // when a REAL prior measurement exists, and omits it otherwise; estimated baselines
  // (intake read, opening hypothesis, "estimated — thin evidence") are dropped.
  //
  // record_score is a FORCED tool call. While this field was required, a prompt that
  // correctly omitted it failed Ajv and NO SCORE WAS WRITTEN AT ALL — the learner
  // finishes a session and gets nothing, for the prompt doing the right thing.
  //
  // Counter-example: putting 'starting_point' back into required[].
  assert.ok(!(SCORING_TOOL_SCHEMA.required || []).includes('starting_point'),
    'starting_point must NOT be required');
  const noBaseline = { score: 62, reasoning: 'r', gaps: 'g' };
  assert.equal(validate(noBaseline), true, ajv.errorsText(validate.errors));
});

test('a present starting_point is still range-checked', () => {
  // Optional does not mean unvalidated. The card subtracts this from the score, so a
  // 0-100 field arriving as 900 would render a nonsense delta.
  assert.equal(validate({ ...BASE, starting_point: 0 }), true);
  assert.equal(validate({ ...BASE, starting_point: 900 }), false);
  assert.equal(validate({ ...BASE, starting_point: 'ten' }), false);
});

test('a missing starting_point is now SALVAGEABLE rather than fatal', () => {
  // salvageScoreInput derives its droppable set as (properties - required), so moving
  // the field out of required also means a MALFORMED starting_point costs the baseline
  // line instead of the whole score. Counter-example: hardcoding the droppable list.
  const { salvageScoreInput } = require('../../server.js');
  const salvaged = salvageScoreInput({ ...BASE, starting_point: 900 });
  assert.ok(salvaged, 'a bad baseline must not discard the score');
  assert.equal(salvaged.score, BASE.score);
  assert.equal(salvaged.starting_point, undefined, 'the bad field was dropped');
});

test('the card renders without a baseline instead of showing a phantom jump', () => {
  // The display half. index.html guards on `typeof starting_point === 'number'`, so an
  // absent baseline renders no delta and no "starting from" line — rather than
  // NaN or "↑ NaN". Counter-example: removing that guard once the field became optional.
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes("typeof starting_point === 'number'"),
    'the card must keep its has-a-baseline guard');
  assert.ok(/if \(hasBaseline && baselineMeasured\)/.test(html),
    'the delta must stay behind the baseline guard');
});

// --- #276 item 4 / #300 ask 2: the element engine's output --------------------------

test('principle_scores is accepted and NOT required', () => {
  // Scott ruled ask 2 as (b) on #300: A4 EMITS per-principle k/n. record_score is a
  // FORCED tool call, so both halves of this matter across the cutover, in either order:
  // the holistic A4 live today emits nothing here and must keep scoring, and the
  // reworked element scorer emits it and must not be rejected for doing so.
  //
  // Counter-example: leaving the field undeclared under additionalProperties:false,
  // which is the #290 starting_point bug in the other direction — a correct prompt
  // fails validation and NO SCORE IS WRITTEN AT ALL.
  assert.ok(SCORING_TOOL_SCHEMA.properties.principle_scores, 'declared');
  assert.ok(!(SCORING_TOOL_SCHEMA.required || []).includes('principle_scores'), 'not required');
  assert.equal(validate({ ...BASE }), true, 'the live holistic A4 still validates');
  assert.equal(
    validate({ ...BASE, principle_scores: [{ node_key: 'u1', k: 3, n: 5 }] }), true,
    ajv.errorsText(validate.errors),
  );
});

test('an entry needs all three of node_key, k and n', () => {
  // A posture missing its denominator is the NaN case that #298 ask 4 kept as a hard
  // reject one layer up; it must not sneak in here as a half-entry either.
  for (const partial of [{ node_key: 'u1', k: 3 }, { node_key: 'u1', n: 5 }, { k: 3, n: 5 }]) {
    assert.equal(validate({ ...BASE, principle_scores: [partial] }), false, JSON.stringify(partial));
  }
});

test('k and n are raw counts, not percentages', () => {
  // Scott: "Raw integer counts, NOT 0-100". They share a payload with `score`, which IS
  // 0-100, so the two scales sit side by side — a k of 3 is three elements, never three
  // percent. Counter-example: copying score's 0-100 bounds onto k/n, which would reject
  // a legitimate 12-element principle... and silently accept a percentage.
  assert.equal(validate({ ...BASE, principle_scores: [{ node_key: 'u1', k: 0, n: 0 }] }), true);
  assert.equal(validate({ ...BASE, principle_scores: [{ node_key: 'u1', k: 7, n: 120 }] }), true,
    'n is not capped at 100');
  assert.equal(validate({ ...BASE, principle_scores: [{ node_key: 'u1', k: -1, n: 5 }] }), false,
    'but a negative count is nonsense');
  assert.equal(validate({ ...BASE, principle_scores: [{ node_key: 'u1', k: 1.5, n: 5 }] }), false,
    'and a fractional element count is nonsense');
});

test('no per-step verdicts ride along', () => {
  // Scott ruled the scorer reports the posture, not a transcript of it. items is
  // additionalProperties-closed by the schema default here only if declared — assert the
  // shape stays three fields so a future "steps: [...]" addition is a deliberate change.
  const props = Object.keys(SCORING_TOOL_SCHEMA.properties.principle_scores.items.properties);
  assert.deepEqual(props.sort(), ['k', 'n', 'node_key']);
});
