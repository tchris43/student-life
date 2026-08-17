// Lecture Mode — routing a lecture material (spec F1/F2).
// Each test names the counter-example: the change that would make it fail.
const { test } = require('node:test');
const assert = require('node:assert');
const { routeLecture, REVIEW_LECTURE_THRESHOLD } = require('../../lib/lecture-route');
const { GAPFINDER_SCAN_MAX } = require('../../lib/probe-v2');

const item = (i) => ({ id: `a${i}`, label: `Assumed thing ${i}` });
const items = (n) => Array.from({ length: n }, (_, i) => item(i + 1));

test('F1: a material that assumes nothing runs NO probe and yields the plain outline', () => {
  // Counter-example: falling back to probing the lecture's own foundational topics —
  // the failure the whole prerequisite design exists to avoid. That would return a
  // probe route here instead of plain_outline.
  const out = routeLecture({ assumed_knowledge: [] });
  assert.equal(out.route, 'plain_outline');
  assert.equal(out.probeItems.length, 0);
  assert.equal(out.postScan, false);
});

test('F1 fires for a missing or malformed assumed_knowledge too, never a throw', () => {
  // Counter-example: reading .length off undefined 500s the learner's page.
  for (const bad of [undefined, null, {}, 'nope', 42]) {
    const out = routeLecture({ assumed_knowledge: bad });
    assert.equal(out.route, 'plain_outline');
  }
  assert.equal(routeLecture(undefined).route, 'plain_outline');
  assert.equal(routeLecture({}).route, 'plain_outline');
});

test('the normal case: a short prerequisite probe, no post-scan', () => {
  const out = routeLecture({ assumed_knowledge: items(3) });
  assert.equal(out.route, 'prerequisite_probe');
  assert.equal(out.assumedCount, 3);
  assert.equal(out.postScan, false);
});

test('F2: a review lecture — more assumed than the wide-scan ceiling — becomes a wide scan, pre AND post', () => {
  const out = routeLecture({ assumed_knowledge: items(REVIEW_LECTURE_THRESHOLD + 1) });
  // Counter-example: leaving it as a prerequisite probe makes a "2-minute check" run
  // for 40 minutes, which is what settled the anti-homework objection.
  assert.equal(out.route, 'wide_scan');
  assert.equal(out.postScan, true);
});

test('the threshold is INCLUSIVE — exactly at the ceiling is still a short probe', () => {
  // Counter-example: an off-by-one (>= instead of >) sends an ordinary 8-item lecture
  // down the review path and doubles its cost.
  const out = routeLecture({ assumed_knowledge: items(REVIEW_LECTURE_THRESHOLD) });
  assert.equal(out.route, 'prerequisite_probe');
  assert.equal(out.assumedCount, REVIEW_LECTURE_THRESHOLD);
});

test('the threshold is the existing wide-scan ceiling, not a second invented number', () => {
  // Counter-example: hardcoding 8 here would silently drift the day GAPFINDER_SCAN_MAX
  // moves — which is exactly what the width-ruler work may do.
  assert.equal(REVIEW_LECTURE_THRESHOLD, GAPFINDER_SCAN_MAX);
});

test('a malformed item cannot push a lecture over the review threshold', () => {
  const padded = [...items(REVIEW_LECTURE_THRESHOLD), { id: '  ' }, { label: 'no id' }, null];
  // Counter-example: counting raw array length would route this as a review lecture on
  // the strength of three unusable entries.
  const out = routeLecture({ assumed_knowledge: padded });
  assert.equal(out.route, 'prerequisite_probe');
  assert.equal(out.assumedCount, REVIEW_LECTURE_THRESHOLD);
  assert.ok(out.probeItems.every((i) => i.id.trim() && i.label.trim()));
});

test('every route carries a plain-language reason', () => {
  // Counter-example: a silent route is undebuggable at 11pm when a prof asks why a
  // lecture ran no probe.
  for (const p of [{ assumed_knowledge: [] }, { assumed_knowledge: items(2) }, { assumed_knowledge: items(99) }]) {
    assert.ok(routeLecture(p).reason.length > 10);
  }
});
