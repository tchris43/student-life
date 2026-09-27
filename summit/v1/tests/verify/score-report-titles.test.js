// @covers L17
//
// BUG (Taylor, 2026-09-19): on the first page of the score report, each row's TITLE
// is the misconception — "Recursive Fibonacci is O(n)" — where it should be the
// concept the row is about, "Complexity analysis". The learner reads a list of
// things they got wrong where they expected a list of areas, and the same wrong
// belief is then repeated underneath as the note, so the row says it twice and
// names nothing.
//
// THE CAUSE, in plain words: a misconception card carries BOTH names and the
// renderer picks the wrong one first. lib/misconception-cards.js toCard() writes
// `principle: gap.name` (the concept, e.g. "Complexity analysis") and
// `label: shortLabel || gap.name` (the matcher's <=80-char paraphrase of the
// BELIEF). public/probe.html arrRows() then builds each row's name as
//     c.label || c.principle || byId[...] || humanizePrincipleId(...)
// so `label` — the belief — wins on every misconception card that has one. The
// concept name is sitting right there in `principle`, one position too late.
//
// The contract these tests pin:
//   1. a misconception row is TITLED with its concept, not with the belief.
//   2. the fallback chain still works, because the concept name is genuinely
//      absent on some cards — a kind:'gap' card writes `principle: null`, and a
//      fix that simply swaps the first two terms would regress those rows to "P1".
//   3. ordering and status are untouched — this is a naming fix, not a re-rank.
//
// HOW THIS READS THE REAL CODE: arrRows lives inline in public/probe.html, so it
// cannot be require()d. The function's SOURCE is lifted out of the shipped file and
// evaluated here with its two dependencies supplied. That means the test runs the
// exact text the browser runs — if the block is renamed or re-indented the lift
// throws, which is louder than testing a copy that has quietly drifted.
//
// RED-BEFORE-GREEN: today every misconception row's `name` is the belief string,
// so tests 1 and 2 fail on their assertion (belief received, concept expected).
//
// NOT COVERED HERE: the card's own note section below the title, and whether the
// belief still appears somewhere on the row. arrBuild renders notes from a separate
// pass over the same cards (noteIndex), so nothing is lost by re-titling — but that
// is a rendering claim, and this file only reaches the row data.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { humanizePrincipleId } = require('../../public/probe-report-rows.js');

// ── Lift arrRows + gvStatus(+Of) out of the shipped page ──────────────────────────
// Both are top-level functions in probe.html's inline <script>, indented four
// spaces, so each ends at the first line that is exactly four spaces and a brace.
function lift(source, signature) {
  const start = source.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" in probe.html — was it renamed?`);
  const end = source.indexOf('\n    }\n', start);
  if (end === -1) throw new Error(`could not find the end of "function ${signature}" in probe.html`);
  return source.slice(start, end + '\n    }'.length);
}

// Line endings normalized: the working tree carries CRLF on Windows and the lift
// anchors on "\n    }".
const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

const arrRows = new Function(
  'humanizePrincipleId',
  `${lift(PROBE_HTML, 'gvStatus(score)')}\n${lift(PROBE_HTML, 'gvStatusOf(row)')}\n${lift(PROBE_HTML, 'arrRows(cards, names)')}\nreturn arrRows;`,
)(humanizePrincipleId);

// ── Fixtures ─────────────────────────────────────────────────────────────────
// Shaped exactly like lib/misconception-cards.js toCard() output: `principle` is
// the concept from the decomposition, `label` is the matcher's paraphrase of what
// the learner believes.
function misconception(over = {}) {
  return {
    principle_id: 'complexity_analysis',
    principle: 'Complexity analysis',
    kind: 'misconception',
    label: 'Recursive Fibonacci is O(n) because it makes n calls',
    belief: 'They counted the depth of the recursion rather than the number of calls.',
    score: 25,
    ...over,
  };
}

// A kind:'gap' card records an ABSENCE. Verified on probe-v2-c60497da: all nine
// cards wrote `principle: null`, which is why the name fallback chain exists.
function gapCard(over = {}) {
  return {
    principle_id: 'two_pointers',
    principle: null,
    kind: 'gap',
    label: null,
    score: 10,
    ...over,
  };
}

// ── 1. The reported bug ──────────────────────────────────────────────────────

test('a misconception row is titled with the CONCEPT, not the belief', () => {
  // THE REPORTED BUG. COUNTER-EXAMPLE: this is the live behaviour — arrRows reads
  // `c.label || c.principle`, and on a misconception card `label` is the belief, so
  // the row's headline is the wrong answer rather than the area it belongs to.
  const [row] = arrRows([misconception()], {});
  assert.equal(row.name, 'Complexity analysis',
    'the row headline should name the area; it is naming the misconception instead');
});

test('every row in a mixed report is titled with its concept', () => {
  // The whole first page, not one row: a report is a LIST of areas, and one row out
  // of five reading as a belief is enough to make the column stop looking like areas.
  const cards = [
    misconception(),
    misconception({ principle_id: 'base_case', principle: 'Base case', label: 'A base case is optional if the input shrinks', score: 40 }),
    misconception({ principle_id: 'memoisation', principle: 'Memoisation', label: 'Caching is always safe', score: 70 }),
  ];
  const rows = arrRows(cards, {});
  assert.deepEqual(rows.map((r) => r.name).sort(),
    ['Base case', 'Complexity analysis', 'Memoisation']);
});

// ── 2. The fallbacks a naive swap would break ────────────────────────────────

test('a card with NO concept name still falls back to the Scorer prose name', () => {
  // NEGATIVE CASE. `principle: null` is the normal shape for a kind:'gap' card, and
  // probe_principle_gaps carries no name either — so the name only exists in the
  // Scorer's prose, passed in as `names`. COUNTER-EXAMPLE: a fix that titles rows
  // with `c.principle` alone renders this row as `undefined`.
  const [row] = arrRows([gapCard()], { TWO_POINTERS: 'Two pointers' });
  assert.equal(row.name, 'Two pointers');
});

test('a card with no concept name and no prose falls back to the humanized id', () => {
  // The last rung. COUNTER-EXAMPLE: dropping the humanize fallback renders the row
  // as the raw slug `two_pointers`, which is the "P1..P9" complaint in a new costume.
  const [row] = arrRows([gapCard()], {});
  assert.equal(row.name, 'Two pointers');
});

test('a misconception card whose concept name is missing still uses its label', () => {
  // The one case where the belief IS the best name available: no `principle`, no
  // prose entry. Titling it with the belief beats titling it "Complexity analysis"
  // when nothing said that. COUNTER-EXAMPLE: removing `label` from the chain
  // entirely would send this row to the humanized id and lose real information.
  const [row] = arrRows([misconception({ principle: null })], {});
  assert.equal(row.name, 'Recursive Fibonacci is O(n) because it makes n calls');
});

// ── 3. Nothing else moves ────────────────────────────────────────────────────

test('re-titling does not change the ranking or the statuses', () => {
  // The rows are sorted weakest-first with unprobed last, and `hasNote` decides
  // which rows become buttons. A title fix that reordered the page would be a
  // different, louder bug than the one being fixed.
  const cards = [
    misconception({ principle_id: 'a', principle: 'Alpha', label: 'belief a', score: 70 }),
    misconception({ principle_id: 'b', principle: 'Beta', label: 'belief b', score: 20 }),
    { principle_id: 'c', principle: 'Gamma', kind: 'unprobed', label: null, score: null },
  ];
  const rows = arrRows(cards, {});
  assert.deepEqual(rows.map((r) => r.id), ['b', 'a', 'c'], 'weakest first, unprobed last');
  assert.deepEqual(rows.map((r) => r.status), ['gap', 'holding', 'none']);
  assert.deepEqual(rows.map((r) => r.hasNote), [true, true, false]);
});

test('a card with no principle_id creates no row at all', () => {
  // First-use / malformed case, unchanged by the fix: a blank titled row is worse
  // than a missing one.
  assert.deepEqual(arrRows([{ kind: 'misconception', label: 'orphan' }], {}), []);
  assert.deepEqual(arrRows(null, {}), []);
});
