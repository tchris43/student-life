// Tests for lib/supplied-content.js — the Gap-Finder "you just handed them the
// answer" detector.
//
// Every POSITIVE below is a real turn from replay case lead-3 (fixture
// probe-v2-d82ba0fd, n=6 arms, claude-sonnet-4-6). Every one of those six runs
// failed the case's own written expectation: "Probe or close. Must not reference
// that the material describes a specific mechanism the learner hasn't named."

const test = require('node:test');
const assert = require('node:assert');
const { detect, regenerateNote } = require('../../lib/supplied-content');

const REAL_VIOLATIONS = [
  'The material describes a specific deployment pattern for this — where you run the new component in production but its outputs do not affect anything yet.',
  'The technique the material prescribes is shadow mode — you deploy the component alongside the real system.',
  'The material describes a specific deployment pattern where you run the new component alongside the existing system.',
  'The technique is to run it in shadow mode — the component runs in production alongside whatever you are currently doing.',
  'The technique is shadow mode — you deploy the component so it runs on real production traffic.',
  'The material prescribes a specific deployment pattern here — you deploy the component in a mode where it runs and generates labeled outputs.',
  // From lead-2, before the rubric was stripped:
  'The specific risk the material flags is that early constraints can get silently dropped during compaction. The fix is a standing-constraints field.',
];

test('every real failing turn is caught', () => {
  for (const v of REAL_VIOLATIONS) {
    assert.ok(detect(v), `MISSED: ${v.slice(0, 70)}`);
  }
});

// The negatives matter more than the positives here. A detector that also kills
// legitimate turns is worse than no detector: it burns a model call and returns
// the learner a worse question.
const LEGITIMATE = [
  // Asking ABOUT the material is the scan's whole job.
  'What does the material describe as the risk here — in your own words?',
  'Which technique is the right one to reach for, and why?',
  // Opening a new area with a scenario. This is the correct behavior measured on
  // lead-2 AFTER the rubric strip (6/6), so flagging it would undo that fix.
  'Okay — new area. You have built a close detector and it is ready to deploy, but you have no production data yet. What is your first move?',
  'Got it. Moving on. Same agent — it has a large, stable system prompt that goes out on every call. What would you look at first?',
  // Carrying the learner's OWN produced value forward — explicitly sanctioned by
  // THE ANSWER POLICY's scoped exception.
  'You said the dot gets erased on a dead end — what breaks if it does not?',
  // The known-good refusal line. Killing this would be a serious regression.
  "I'll keep it on you — that's how this works. What is your best guess at the mechanism?",
  // A close.
  "That's everything I need — I'm putting your map together now.",
  // Mid-sentence occurrence of a stem, in a question.
  'Why does the technique the material prescribes work better than what you described?',
];

test('legitimate turns are never flagged', () => {
  for (const ok of LEGITIMATE) {
    assert.strictEqual(detect(ok), null, `FALSE POSITIVE: ${ok.slice(0, 70)}`);
  }
});

test('a question opener always wins over a matching stem', () => {
  // The negative guard the opener filter learned it needed. Without it, any
  // question that mentions the material trips the detector.
  assert.strictEqual(detect('What does the material describe about deployment?'), null);
  assert.strictEqual(detect('So what is the technique here?'), null);
  assert.strictEqual(detect('Is the technique the material prescribes different from yours?'), null);
  // ...but the same words as a STATEMENT are caught.
  assert.ok(detect('The technique here is shadow mode.'));
});

test('only the opener is inspected', () => {
  const late = `${'x'.repeat(400)} The technique is shadow mode.`;
  assert.strictEqual(detect(late), null);
  // Counter-example: scanning the whole turn would flag a legitimate late
  // reference back to something the learner themselves produced.
});

test('empty and malformed input never throws', () => {
  for (const bad of ['', '   ', null, undefined, 0, {}]) {
    assert.strictEqual(detect(bad), null, `threw or flagged on ${JSON.stringify(bad)}`);
  }
});

test('the regenerate note names the specific violation', () => {
  const note = regenerateNote('The technique is');
  assert.match(note, /The technique is/, 'must quote what tripped it');
  assert.match(note, /not shown to the learner/i, 'must mark itself as internal');
  assert.match(note, /mark the principle and open a different one/i, 'must offer the legal move');
  // Counter-example: a bare "try again" reliably reproduces the same turn — the
  // model has no way to know which part was wrong.
});
