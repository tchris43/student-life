// Weakest-first ordering on the probe arrival map, after the 70-100 display scale.
//
// WHY THIS FILE EXISTS. The map's spine is "weakest principle first." Taylor's
// 2026-09-22 display scale compresses everything below raw 70 into ten displayed
// points (7:1), so raw 42 and raw 48 both render as 76. Sorting on the DISPLAYED
// number therefore collapses the ordering to arbitrary across most of a real
// report — lecture median is 51, so most rows live in that compressed range.
// The fix is `scoreRank` (the raw value, sort-only, never rendered); this pins it.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { humanizePrincipleId } = require('../../public/probe-report-rows.js');
const SCALE = require('../../public/learner-scale.js');

const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

function lift(signature) {
  const start = PROBE_HTML.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" in probe.html`);
  const end = PROBE_HTML.indexOf('\n    }\n', start);
  if (end === -1) throw new Error(`could not find the end of "function ${signature}"`);
  return PROBE_HTML.slice(start, end + '\n    }'.length);
}

const arrRows = new Function(
  'humanizePrincipleId', 'LearnerScale',
  `${lift('gvStatus(score)')}\n${lift('gvStatusOf(row)')}\n${lift('arrRows(cards, names)')}\nreturn arrRows;`,
)(humanizePrincipleId, SCALE);

// Build the card exactly as lib/probe-v2.js toLearnerCards emits it.
function card(id, raw) {
  return {
    principle_id: id,
    principle: 'Principle ' + id.toUpperCase(),
    kind: 'gap',
    score: SCALE.toLearnerScore(raw),
    scoreStatus: SCALE.rawStatus(raw),
    scoreRank: raw,
  };
}

test('rows come back weakest-first by the RAW score, not the displayed one', () => {
  // raw 20/42/48/65 all display in the 70s, and 42 vs 48 collide exactly.
  // CE: sort on `r.score` instead of `r.scoreRank` and this ordering goes arbitrary.
  const rows = arrRows([card('p3', 48), card('p1', 20), card('p4', 65), card('p2', 42)], {});
  assert.deepEqual(rows.map((r) => r.id), ['p1', 'p2', 'p3', 'p4']);
});

test('two principles whose displayed scores collide still order by the real gap', () => {
  // THE EXACT CASE the compression creates. Both display the same number, so a
  // display-based sort cannot tell them apart and leaves input order standing.
  // CE: sort on `r.score` and this returns ['p_better', 'p_worse'].
  const worse = card('p_worse', 42);
  const better = card('p_better', 48);
  assert.equal(worse.score, better.score, 'fixture must actually collide on display');
  const rows = arrRows([better, worse], {});
  assert.deepEqual(rows.map((r) => r.id), ['p_worse', 'p_better']);
});

test('unprobed principles stay last however the scored ones sort', () => {
  // CE: fold the unprobed rows into the scored sort and they drift up the list,
  // which reads as "you did worst here" on a principle nobody asked about.
  const unprobed = { principle_id: 'p9', principle: 'P9', kind: 'unprobed', score: null, scoreStatus: 'none', scoreRank: null };
  const rows = arrRows([unprobed, card('p1', 60), card('p2', 10)], {});
  assert.equal(rows[rows.length - 1].id, 'p9');
  assert.deepEqual(rows.slice(0, 2).map((r) => r.id), ['p2', 'p1']);
});

test('a payload with no scoreRank still sorts, falling back to the shown score', () => {
  // Pre-remap stubs and the demo fixtures carry no scoreRank. They must not throw
  // or invert — they just lose the tie-breaking the raw value would have given.
  // CE: drop the `typeof r.scoreRank === 'number'` guard and these rows sort as NaN.
  const legacy = (id, s) => ({ principle_id: id, principle: id, kind: 'gap', score: s });
  const rows = arrRows([legacy('b', 80), legacy('a', 30)], {});
  assert.deepEqual(rows.map((r) => r.id), ['a', 'b']);
});

test('scoreRank is never printed to the screen', () => {
  // It is a RAW number on a learner payload — it exists only to order rows. If it
  // reaches the DOM it defeats the entire floor-at-70 ruling.
  // CE: add `+ r.scoreRank` to the row template in arrRows.
  const rendered = /scoreRank[^\n]*(innerHTML|textContent|'<|"<|\+ *'<)/.test(PROBE_HTML);
  assert.equal(rendered, false, 'scoreRank appears in a render expression in probe.html');
});
