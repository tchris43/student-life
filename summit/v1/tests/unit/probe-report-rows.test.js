// @covers P4 (seeded from risk_register.md — claim not yet confirmed by a human)
// Unit tests for buildConceptRows — the probe report card's data-first row builder.
//
// WHY (2026-08-03): the card used to render ONLY when a regex found `**P1 — Name**`
// headings in the Scorer's free prose. probe-v2-fc41a329 (Taylor's live probe) wrote
// its headings as "Two Sum / Two Pointers" instead, matched nothing, and the learner
// got a raw markdown wall while 8 stored principle scores went unrendered. Whether you
// got the card or the wall depended on the model's wording that run.
//
// THE INVARIANT PINNED HERE: rows come from principle_gaps (structured data), prose is
// enrichment only. If a row can be built, the card can render.
//
// Run: node --test tests/unit/probe-report-rows.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildConceptRows, humanizePrincipleId, rowsMissingAllBlurbs,
} = require('../../public/probe-report-rows.js');

// The exact shape stored for Taylor's session (probe-v2-fc41a329) — slug ids, no names.
const REAL_GAPS = [
  { score: 15, principle_id: 'pattern_recognition' },
  { score: 10, principle_id: 'complexity_analysis' },
  { score: 30, principle_id: 'two_pointers' },
  { score: 5, principle_id: 'two_pointers_discriminator' },
  { score: 20, principle_id: 'sliding_window' },
  { score: 15, principle_id: 'intervals' },
  { score: 5, principle_id: 'trees_recursion_frame' },
  { score: 15, principle_id: 'topological_sort' },
];

// THE REGRESSION. This is the case that produced the wall: real scores, and prose the
// regex cannot parse. It must still produce a full set of rows.
test('the live failing case: 8 scores + unparseable prose → 8 rows, not zero', () => {
  const parsed = { principles: [], topic: '', overall: null, advice: '' };
  const rows = buildConceptRows(parsed, REAL_GAPS);
  assert.equal(rows.length, 8, 'the card must render from scores alone');
  assert.equal(rows[3].id, 'two_pointers_discriminator');
  assert.equal(rows[3].score, 5, 'scores survive intact');
});

test('a slug id becomes a readable label when nothing else names it', () => {
  const rows = buildConceptRows({ principles: [] }, [{ principle_id: 'trees_recursion_frame', score: 5 }]);
  assert.equal(rows[0].name, 'Trees recursion frame');
  assert.equal(humanizePrincipleId('two_pointers_discriminator'), 'Two pointers discriminator');
  assert.equal(humanizePrincipleId(''), 'Concept', 'never render an empty label');
  assert.equal(humanizePrincipleId(null), 'Concept');
});

test('prose still binds when the report DOES use the P1 shape (old reports keep working)', () => {
  const parsed = {
    principles: [
      { id: 'P1', name: 'Tax wedge', blurb: 'You produced the split cleanly.' },
      { id: 'P2', name: 'Deadweight loss', blurb: 'Reached the shape, not the why.' },
    ],
  };
  const rows = buildConceptRows(parsed, [
    { principle_id: 'p1', score: 80 },
    { principle_id: 'p2', score: 40 },
  ]);
  assert.equal(rows[0].name, 'Tax wedge', 'case-insensitive id match: prose "P1" vs stored "p1"');
  assert.equal(rows[0].blurb, 'You produced the split cleanly.');
  assert.equal(rows[1].score, 40);
});

// Precedence is the whole point: the structured field is the only source that cannot
// drift with the model's wording, so it must win.
test('structured name/blurb beat the prose heading, which beats the humanized id', () => {
  const parsed = { principles: [{ id: 'P1', name: 'From prose', blurb: 'prose blurb' }] };

  const structured = buildConceptRows(parsed, [
    { principle_id: 'p1', score: 50, name: 'From field', blurb: 'field blurb' },
  ]);
  assert.equal(structured[0].name, 'From field');
  assert.equal(structured[0].blurb, 'field blurb');

  const proseOnly = buildConceptRows(parsed, [{ principle_id: 'p1', score: 50 }]);
  assert.equal(proseOnly[0].name, 'From prose');
  assert.equal(proseOnly[0].blurb, 'prose blurb');

  const neither = buildConceptRows({ principles: [] }, [{ principle_id: 'p1', score: 50 }]);
  assert.equal(neither[0].name, 'P1', 'humanized id is the floor');
  assert.equal(neither[0].blurb, null);
});

test('blank structured values fall through instead of rendering empty', () => {
  const parsed = { principles: [{ id: 'P1', name: 'From prose', blurb: 'prose blurb' }] };
  const rows = buildConceptRows(parsed, [{ principle_id: 'p1', score: 50, name: '   ', blurb: '' }]);
  assert.equal(rows[0].name, 'From prose', 'whitespace-only name must not win');
  assert.equal(rows[0].blurb, 'prose blurb');
});

test('malformed entries are dropped, not rendered as blank rows', () => {
  const rows = buildConceptRows({ principles: [] }, [
    { principle_id: 'ok', score: 10 },
    null,
    {},                                   // no principle_id
    { score: 20 },                        // no principle_id
    { principle_id: 'ok2' },              // no score → row survives, score null
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].id, 'ok2');
  assert.equal(rows[1].score, null, 'a missing score is "not probed", not zero');
});

test('no gaps → no rows (the caller falls back to plain prose)', () => {
  assert.deepEqual(buildConceptRows({ principles: [] }, []), []);
  assert.deepEqual(buildConceptRows({ principles: [] }, null), []);
  assert.deepEqual(buildConceptRows(null, undefined), []);
});

// Drives the collapsed "Read the full write-up" escape hatch, so moving to data-first
// rendering cannot lose prose the learner would previously have seen.
test('rowsMissingAllBlurbs: true only when NOT ONE row has a blurb', () => {
  assert.equal(rowsMissingAllBlurbs([{ blurb: null }, { blurb: null }]), true);
  assert.equal(rowsMissingAllBlurbs([{ blurb: null }, { blurb: 'something' }]), false,
    'one bound blurb means the prose is already represented in the card');
  assert.equal(rowsMissingAllBlurbs([]), false, 'no rows → nothing to rescue');
});
