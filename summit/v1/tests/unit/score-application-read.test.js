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

test('the four original fields are still required (the field did not loosen the contract)', () => {
  for (const missing of ['score', 'starting_point', 'reasoning', 'gaps']) {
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
