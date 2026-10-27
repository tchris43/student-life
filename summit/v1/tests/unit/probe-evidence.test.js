// CM-08 — the shared evidence envelope (lib/probe/evidence.js, rulings #136, #163).
// Run: node --test tests/unit/probe-evidence.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkEvidence, STATUSES } = require('../../lib/probe/evidence.js');

const item = (over) => ({ status: 'missed', lane: 'syllabus', kind: 'wrong_turn', label: 'Complexity of a DP', ...over });

test('given a record in the envelope, then it passes unchanged, for each of the four statuses and both lanes', () => {
  for (const status of STATUSES) for (const lane of ['fluency', 'syllabus']) {
    const r = { mode: 'challenge', items: [item({ status, lane })] };
    assert.equal(checkEvidence(r), r);
  }
  assert.ok(checkEvidence({ mode: 'challenge', items: [] }), 'no findings is a valid record');
});

test('given anything outside the envelope, then it is refused', () => {
  const bad = [
    null, [], { items: [] }, { mode: 'challenge' },
    { mode: 'challenge', items: [item({ status: 'shown_partly' })] },
    { mode: 'challenge', items: [item({ lane: 'project' })] },
    { mode: 'challenge', items: [item({ label: '' })] },
    { mode: 'challenge', items: [item({ said: 42 })] },
  ];
  for (const r of bad) assert.throws(() => checkEvidence(r), /evidence record/, JSON.stringify(r));
  // COUNTER-EXAMPLE: drop the STATUSES check and 'shown_partly' passes.
});
