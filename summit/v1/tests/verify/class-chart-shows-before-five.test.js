// @covers P10
//
// BUG (pilot suite, 2026-10-06, "Reynolds sees names, scores and a gaps graph"):
// the professor's class concept chart — "where the class landed", one bar per
// concept with the class mean — appears from the FIRST completed student. The
// "what students got wrong" list beside it already waits for five.
//
// THE CONTRACT (ruling #81, Taylor 2026-10-05: "both should wait for 5"): BOTH the
// class concept/gap distribution chart and the misconceptions list stay hidden
// until 5 students have completed the probe. Supersedes spec F8 ("small classes
// are shown anyway") for the chart.
//
// It mirrors the misconceptions gate exactly: server-side in shapeProfReport, the
// same constant (MIN_MISCONCEPTION_CLASS_SIZE), the same count (completers, one per
// student after _latestPerStudent), and the same withheld shape so the page can say
// why the chart is missing instead of looking broken.
//   C1  4 completers → aggregate is [] and aggregateWithheld = {cohort_too_small, need:5, have:4}
//   C2  5 completers → the chart rows ship (one per concept, with means)
//   C3  one student with 5 attempts is ONE completer (the dedupe still governs the count)
//   C4  the named roster and each student's own scores still show below 5 —
//       ruling #81 holds back the CLASS chart, not the students
//   C5  the page names the cause when withheld, and the chart is a labelled figure
//
// RED BEFORE GREEN: today C1 fails (aggregate has a row per concept with 4
// completers) and C5 fails (no withheld branch, no figure). C2-C4 guard a fix that
// hides too much.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { shapeProfReport } = require('../../lib/probe-v2.js');

const LABELS = { p1: 'Loop bounds', p2: 'Off-by-one' };
let n = 0;
function completer(over = {}) {
  n += 1;
  return {
    sessionId: `probe-v2-${n}`,
    studentKey: `k${n}`,
    name: `Student ${n}`,
    completion: 'complete',
    phase: 'probe_v2_report',
    createdAt: `2026-10-06T00:00:${String(n).padStart(2, '0')}Z`,
    principleGaps: [{ principle_id: 'p1', score: 80 }, { principle_id: 'p2', score: 60 }],
    ...over,
  };
}
const report = (sessions) => shapeProfReport({ reportMode: 'named_gaps', sessions, principleLabels: LABELS, includeMisconceptions: true });

test('C1: with 4 completers the class chart is withheld, and says why', () => {
  const r = report([1, 2, 3, 4].map(() => completer()));
  assert.deepEqual(r.aggregate, [], 'no class chart rows below 5 completers');
  assert.deepEqual(r.aggregateWithheld, { reason: 'cohort_too_small', need: 5, have: 4 });
  assert.deepEqual(r.misconceptionsWithheld, { reason: 'cohort_too_small', need: 5, have: 4 }, 'the misconceptions gate is unchanged');
});

test('C2: at 5 completers the chart ships, one row per concept', () => {
  const r = report([1, 2, 3, 4, 5].map(() => completer()));
  assert.equal(r.aggregate.length, 2);
  assert.equal(r.aggregate.find((a) => a.principleId === 'p1').meanScore, 80);
  assert.equal(r.aggregateWithheld, undefined);
});

test('C3: one student\'s five attempts are one completer', () => {
  const r = report([1, 2, 3, 4, 5].map(() => completer({ studentKey: 'same' })));
  assert.deepEqual(r.aggregate, []);
  assert.equal(r.aggregateWithheld.have, 1);
});

test('C4: below 5 the roster and each student\'s own scores still show', () => {
  const r = report([completer({ name: 'Ana' })]);
  assert.equal(r.roster.length, 1);
  assert.equal(r.roster[0].name, 'Ana');
  assert.ok(r.students && r.students[0].principleGaps.length > 0, 'the student\'s own scores still cross');
});

test('C5: the page names the withheld chart and labels the chart as a figure', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'class-gap-map.html'), 'utf8');
  assert.match(html, /aggregateWithheld/, 'the page must handle a withheld chart instead of showing nothing');
  assert.match(html, /<div id="concepts"[^>]*role="figure"[^>]*aria-label="[^"]*gap[^"]*"/i, 'the chart is a labelled figure');
});

// C6 — added after 3f2b044 shipped the withheld note with an unescaped apostrophe
// ('Each student's …'): a syntax error that killed the WHOLE class report page,
// while C5's source match stayed green. Every inline script must parse.
test('C6: every inline script on the class report page parses', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'class-gap-map.html'), 'utf8');
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(blocks.length > 0);
  blocks.forEach((src, i) => {
    assert.doesNotThrow(() => new Function(src), `inline script #${i} of class-gap-map.html must parse`);
  });
});

// C10 (Taylor review, 2026-10-06): the per-student list renders ONLY in named_gaps
// mode, so the withheld note may promise "each student's own results are below"
// only there. In aggregate_gaps it says the class map appears at 5, and nothing else.
test('C10: the withheld note promises per-student results only in a named report', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'class-gap-map.html'), 'utf8').replace(/\r\n/g, '\n');
  const a = html.indexOf('} else if (data.aggregateWithheld');
  const b = html.indexOf('} else if (agg.length && !agg.some', a);
  assert.ok(a !== -1 && b !== -1, 'the withheld branch is where it was');
  const branch = new Function('data', 'setState', `if (false) {\n${html.slice(a, b)}}`);
  const said = (mode) => { let msg = ''; branch({ mode, aggregateWithheld: { reason: 'cohort_too_small', need: 5, have: 3 } }, (m) => { msg = m; }); return msg; };
  assert.match(said('named_gaps'), /appears once 5 students/);
  assert.match(said('named_gaps'), /own results are below/, 'named mode lists the students below, so it may say so');
  const agg = said('aggregate_gaps');
  assert.match(agg, /appears once 5 students have completed/);
  assert.doesNotMatch(agg, /below|own results|particular students/i, 'an anonymous report has no student list below and must not promise one');
});
