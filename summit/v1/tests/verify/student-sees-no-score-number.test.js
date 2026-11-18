// @covers L26
//
// BUG / BATCH C1 (Taylor, 2026-11-17): "I want students to trust the gap list, not
// the number." The student's own screens must show NO score number. This supersedes
// ruling #116 ("82 · Core" beside the band) for the learner only.
//
// WHAT THE STUDENT SAW (prod walk 2026-11-14, session probe-v2-8740fcc3): a big
// "75 OF 100" dial, a "75 · Forming" line, a number beside every area, and — in the
// Scorer's own write-up, on the prose path — lines like "**Overall Score: 52 / 100**"
// (seven of the last 74 stored student reports carry one, and that one is RAW).
// The project score card showed the big number, a 10-dot track, "starting from 76",
// and a "View reasoning" toggle whose prose states the number (agent4.md).
//
// KEPT, and pinned here so the fix cannot over-delete: the per-area rows (weakest
// first), the gap/shaky/solid tally, the "things to check" walk-through (was "beliefs doing the damage" until C5)
// button, the Scorer's write-up text, and the project card's gaps section. Nothing
// stored or prof-facing is touched — this file only reads the two student pages.
//
// HOW: the render functions live inline in public/probe.html and public/index.html,
// so their SOURCE is lifted out of the shipped files and evaluated here (same
// technique as report-hides-score-number.test.js). A rename makes the lift throw.
//
// RED-BEFORE-GREEN: against the pre-C1 code every "shows no number" test fails on
// its assertion (the number is in the visible text).

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LearnerScale = require('../../public/learner-scale.js');
const { humanizePrincipleId } = require('../../public/probe-report-rows.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const PROBE_HTML = read('probe.html');
const INDEX_HTML = read('index.html');

function lift(src, signature) {
  const start = src.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" — was it renamed?`);
  const end = src.indexOf('\n    }\n', start);
  if (end === -1) throw new Error(`could not find the end of "function ${signature}"`);
  return src.slice(start, end + '\n    }'.length);
}
function liftOneLiner(src, signature) {
  const start = src.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" — was it renamed?`);
  return src.slice(start, src.indexOf('\n', start + 1));
}
// Every inline `function name(` in probe.html between the two markers the report
// code needs. Lifting by name keeps this test honest about WHICH code it runs.
const P = (sig) => lift(PROBE_HTML, sig);
const P1 = (sig) => liftOneLiner(PROBE_HTML, sig);

const probeFns = [
  P1('gvEsc(s)'), P1('gvCode(s)'), P1('gvMd(s)'),
  P('gvStatus(score)'), P('gvStatusOf(row)'), P('gvBand(score)'),
  P('parseStudentReport(md)'), P('arrRows(cards, names)'),
  P('arrBuild(cards, md, lectureScore, title, headline)'),
  P('proseReportHtml(md, lectureScore)'),
];
// The C1 helper that cleans the Scorer's prose. Optional so the red run reports
// the real symptom (a number on screen), not "function not found".
try { probeFns.push(P('stripScoreLines(md)')); } catch (_) { /* pre-C1 */ }
// The pre-C1 "82 · Core" builder; C1 deletes it. Lifted when present so the red
// run fails on the visible number rather than on a ReferenceError.
try { probeFns.push(P('gvScoreLine(score)')); } catch (_) { /* deleted by C1 */ }

const { arrBuild, proseReportHtml } = new Function(
  'humanizePrincipleId', 'LearnerScale', 'window',
  probeFns.join('\n') + '\nreturn { arrBuild, proseReportHtml };',
)(humanizePrincipleId, LearnerScale, {});

function visibleText(html) {
  return html.replace(/<[^>]+>/g, ' ')
    .replace(/&middot;/g, '·').replace(/&mdash;/g, '—').replace(/&rsquo;/g, '’')
    .replace(/&rarr;/g, '→').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// Display scores chosen so none of them can appear by accident in other copy.
const CARDS = [
  { principle_id: 'base_case', principle: 'Base case', kind: 'misconception', label: 'Base case is optional',
    score: 74, scoreStatus: 'gap', scoreRank: 31 },
  { principle_id: 'recursion', principle: 'Recursion', kind: 'held', score: 87, scoreStatus: 'holding', scoreRank: 77 },
  { principle_id: 'memo', principle: 'Memoization', kind: 'unprobed', score: null },
];

// ── probe report: the arrival screen ────────────────────────────────────────

test('the probe report shows no overall score number, no "of 100", no band line', () => {
  // COUNTER-EXAMPLE: pre-C1 arrBuild — the dial ("of 100") and gvScoreLine ("82 · Core").
  const html = arrBuild(CARDS, '', 82, 'Recursion', 'You hold the core of it.');
  const text = visibleText(html);
  assert.doesNotMatch(text, /\b82\b/, `overall number on screen: ${text.slice(0, 300)}`);
  assert.doesNotMatch(text, /of 100/i);
  assert.doesNotMatch(text, /·\s*(Forming|Core|Advanced|Excellent)\b/);
  assert.doesNotMatch(html, /id="arrNum"/, 'the count-up target is gone, so nothing can count up to the score');
});

test('with no Scorer headline, the report does not fall back to the band description', () => {
  // Claude's staging FAIL 2026-11-17 on probe-v2-5bf95c83: "Expert territory — multiple
  // perspectives and topic-wide depth." is the 100/Excellent band in words.
  // COUNTER-EXAMPLE: arrBuild's `hasScore ? band.desc : …` headline fallback.
  for (const display of [70, 80, 93, 100]) {
    const text = visibleText(arrBuild(CARDS, '', display, 'T', null));
    const desc = LearnerScale.bandForDisplay(display).desc;
    assert.ok(!text.includes(desc), `band description for ${display} on screen: ${desc}`);
    assert.match(text, /place worth checking/, 'the count sentence leads instead');
  }
});

test('with no gap or shaky area, the headline claims nothing the rows could contradict', () => {
  // A2 (Taylor 2026-11-18 10:32): "You held every principle..." was shown above write-ups that listed
  // gaps (prod walk 08:45). Rule: fixed student text never asserts a result the data under it can contradict.
  // COUNTER-EXAMPLE: the pre-A2 fallback 'You held every principle the probe reached.'
  const allHeld = CARDS.map((c) => ({ ...c, kind: "held", scoreStatus: "holding" }));
  const text = visibleText(arrBuild(allHeld, "", 90, "T", null));
  assert.ok(text.includes("Here’s where each area landed.") || text.includes("Here's where each area landed."), text.slice(0, 200));
  assert.doesNotMatch(text, /held every principle/);
  assert.doesNotMatch(PROBE_HTML, /held every principle|No gaps surfaced/, "no copy of the old line anywhere in probe.html");
});

test('the probe report shows no number next to any area', () => {
  // COUNTER-EXAMPLE: the `<span class="sc">74</span>` cell on each row.
  const text = visibleText(arrBuild(CARDS, '', 82, 'Recursion', 'h'));
  for (const n of [74, 87, 31, 77]) assert.doesNotMatch(text, new RegExp(`\\b${n}\\b`), `area number ${n} on screen`);
});

test('the probe report still shows the gap list, weakest first, the tally and the walk-through', () => {
  // COUNTER-EXAMPLE: a fix that hides the whole verdict block or the map with the number.
  const text = visibleText(arrBuild(CARDS, '', 82, 'Recursion', 'You hold the core of it.'));
  assert.ok(text.includes('You hold the core of it.'), 'headline kept');
  assert.ok(text.includes('Where you stand'), 'map kept');
  const iBase = text.indexOf('Base case'); const iRec = text.indexOf('Recursion', text.indexOf('Where you stand'));
  assert.ok(iBase > -1 && iRec > iBase, 'weakest-first order kept (Base case before Recursion)');
  assert.match(text, /1 gap\b/, 'tally kept');
  assert.match(text, /One thing to check.|d+ things to check./, 'walk-through kept');
  // C5 wording (Taylor 2026-11-18 10:17): a flagged gap is something to CHECK, not a verdict.
  assert.ok(text.includes('Summit will walk you through each one with your own answer beside it.'), 'walk-through copy');
  // Taylor 10:20: "Don't say this: 'If your answer holds up when you trace it, you had it right.'"
  assert.doesNotMatch(text, /holds up when you trace it/, 'that sentence stays out');
  assert.doesNotMatch(text, /doing the damage|gave way/, 'old verdict wording gone');
});

test('the Scorer\'s write-up loses its score lines but keeps its content', () => {
  // The real shapes, from stored student reports (tally 2026-11-17).
  // COUNTER-EXAMPLE: pre-C1 — the prose fallback renders md verbatim, plus "76 · Forming".
  const md = [
    '**Overall Score: 52 / 100**',
    '',
    '**Lecture score: 38/100** — reflecting two well-owned areas.',
    '',
    '**Overall lecture score: 61**',
    '',
    '**Base case (P2):** you skipped it, so ways(3) never stopped.',
  ].join('\n');
  const prose = visibleText(proseReportHtml(md, 76));
  for (const n of [52, 38, 61, 76]) assert.doesNotMatch(prose, new RegExp(`\\b${n}\\b`), `prose fallback shows ${n}: ${prose}`);
  assert.ok(prose.includes('reflecting two well-owned areas'), 'text after a score line kept');
  assert.ok(prose.includes('ways(3) never stopped'), 'numbers that are NOT scores are kept');

  // Same write-up riding below the map (no misconception cards -> fullProse path).
  const noNotes = CARDS.map((c) => ({ ...c, kind: c.kind === 'misconception' ? 'gap' : c.kind }));
  const map = visibleText(arrBuild(noNotes, md, 76, 'T', 'h'));
  for (const n of [52, 38, 61]) assert.doesNotMatch(map, new RegExp(`\\b${n}\\b`), `write-up under the map shows ${n}`);
  assert.ok(map.includes('ways(3) never stopped'));
});

// ── project score card (public/index.html renderScoreCard) ──────────────────

// Just enough DOM for renderScoreCard: elements with text, children and a class.
function fakeDom() {
  const mk = (tag) => ({
    tag, className: '', style: {}, children: [], textContent: '', type: '', onclick: null,
    appendChild(c) { this.children.push(c); return c; },
  });
  const messages = mk('div');
  const document = { createElement: mk, getElementById: (id) => (id === 'messages' ? messages : null) };
  const textOf = (el) => [el.textContent].concat(el.children.map(textOf)).join(' ');
  return { document, messages, textOf };
}

function renderCard(scoreData, opts) {
  const { document, messages, textOf } = fakeDom();
  const window = { authedFetch: () => new Promise(() => {}) };
  const fn = new Function(
    'document', 'window', 'LearnerScale', 'appendMessage', 'renderToBubble', 'completeLoopBar', 'scrollToBottom', 'startNewSession',
    lift(INDEX_HTML, 'renderScoreCard(scoreData, opts)') + '\nreturn renderScoreCard;',
  )(document, window, LearnerScale, () => {}, (el, md) => { el.textContent = md || ''; }, () => {}, () => {}, () => {});
  fn(scoreData, opts);
  return textOf(messages).replace(/\s+/g, ' ');
}

const PROJECT_SCORE = {
  score: 64, starting_point: 42,
  gaps: 'Where the two-pointer idea breaks on unsorted input.',
  reasoning: 'Overall the learner scored 64 against a starting point of 42.',
  application_read: 'All four parts landed.',
};

test('the project score card shows the score number, starting point and reasoning', () => {
  // BATCH C4 (Taylor 2026-11-18 08:20): "can we show the number only in projects and
  // not in probe?" The project card gets its number back; every probe test above stays.
  // COUNTER-EXAMPLE: the C1 card — no score-current, no "starting from NN", no
  // "View reasoning" toggle.
  const text = renderCard(PROJECT_SCORE, { principle: 'Two pointers', projectId: 'p1', baselineSource: 'probe' });
  const display = LearnerScale.toLearnerScore(64);
  const start = LearnerScale.toLearnerScore(42);
  assert.match(text, new RegExp(`\\b${display}\\b`), `project card lacks its score ${display}: ${text}`);
  assert.match(text, new RegExp(`starting from ${start} \\(your probe\\)`), 'starting point shown');
  assert.ok(text.includes('View reasoning'), 'reasoning toggle shown');
  assert.ok(text.includes('Overall the learner scored 64'), 'reasoning text rendered');
  assert.match(text, /or your score\?/, 'hint says "your score" again');
});

test('the project score card keeps the gaps, the final-problem read and the next-session button', () => {
  // COUNTER-EXAMPLE: a fix that returns early and drops the whole card.
  const text = renderCard(PROJECT_SCORE, { principle: 'Two pointers', projectId: 'p1', baselineSource: 'probe' });
  assert.ok(text.includes('Two pointers'), 'topic kept');
  assert.ok(text.includes('two-pointer idea breaks on unsorted input'), 'gaps kept');
  assert.ok(text.includes('All four parts landed.'), 'final-problem read kept');
  assert.ok(text.includes('Start next session'), 'next-session button kept');
});
