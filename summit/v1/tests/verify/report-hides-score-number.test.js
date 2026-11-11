// @covers L26
//
// BUG / RULING #116 (Taylor, 2026-10-06): the student's probe report should show
// the score NUMBER next to its band — "82 · Core" — on the existing 70-100 display
// scale (finishers never read below 70, ruling #74). This supersedes the 2026-07-29
// "score hidden from the learner" call documented at gvBand() in probe.html.
//
// WHAT THE LEARNER SEES TODAY: the arrival screen (arrBuild) draws a dial whose
// number counts up from 0, and a headline. The band NAME — Forming / Core /
// Advanced / Excellent — never appears anywhere on the report, so the learner gets
// a bare number with nothing to say what it means, or (during the count-up) a
// number that is not the score at all.
//
// The contract these tests pin:
//   1. the report text carries "<display score> · <band name>" together, the
//      number being the shifted display value the firewall sent (not raw).
//   2. the pairing is the SAME band learner-scale.js picks — one band table.
//   3. no score from the Scorer -> no number and no band invented (never a 0 or 70).
//   4. the PROSE FALLBACK (cards with no principle_id — what the mock AI and some
//      real reports produce) shows the same line. Before the fix it showed the
//      Scorer's write-up and no score at all; the pilot suite hit exactly this.
//
// HOW THIS READS THE REAL CODE: arrBuild and its helpers live inline in
// public/probe.html, so their SOURCE is lifted out of the shipped file and evaluated
// here, the same technique as score-report-titles.test.js. A rename makes the lift
// throw, which is louder than testing a stale copy.
//
// RED-BEFORE-GREEN: before the fix, arrBuild's output contains no band name at all,
// so tests 1 and 2 fail on their assertion.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LearnerScale = require('../../public/learner-scale.js');
const { humanizePrincipleId } = require('../../public/probe-report-rows.js');

const PROBE_HTML = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'probe.html'), 'utf8').replace(/\r\n/g, '\n');

function lift(signature) {
  const start = PROBE_HTML.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" in probe.html — was it renamed?`);
  const end = PROBE_HTML.indexOf('\n    }\n', start);
  if (end === -1) throw new Error(`could not find the end of "function ${signature}" in probe.html`);
  return PROBE_HTML.slice(start, end + '\n    }'.length);
}
function liftOneLiner(signature) {
  const start = PROBE_HTML.indexOf(`\n    function ${signature} {`);
  if (start === -1) throw new Error(`could not find "function ${signature}" in probe.html — was it renamed?`);
  return PROBE_HTML.slice(start, PROBE_HTML.indexOf('\n', start + 1));
}

const { arrBuild, proseReportHtml } = new Function(
  'humanizePrincipleId', 'LearnerScale', 'window',
  [
    liftOneLiner('gvEsc(s)'),
    liftOneLiner('gvCode(s)'),   // arrBuild renders model text through it (L38, 2026-11-11)
    liftOneLiner('gvMd(s)'),
    lift('gvStatus(score)'),
    lift('gvStatusOf(row)'),
    lift('gvBand(score)'),
    lift('gvScoreLine(score)'),
    lift('parseStudentReport(md)'),
    lift('arrRows(cards, names)'),
    lift('arrBuild(cards, md, lectureScore, title, headline)'),
    lift('proseReportHtml(md, lectureScore)'),
    'return { arrBuild, proseReportHtml };',
  ].join('\n'),
)(humanizePrincipleId, LearnerScale, {});

// What a learner would read: tags out, entities decoded, whitespace collapsed.
function visibleText(html) {
  return html.replace(/<[^>]+>/g, ' ')
    .replace(/&middot;/g, '·').replace(/&mdash;/g, '—').replace(/&rsquo;/g, '’')
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// Cards shaped like toLearnerCards() output — display scores + scoreStatus.
const CARDS = [
  { principle_id: 'base_case', principle: 'Base case', kind: 'gap', score: 74, scoreStatus: 'gap', scoreRank: 30 },
  { principle_id: 'recursion', principle: 'Recursion', kind: 'held', score: 85, scoreStatus: 'holding', scoreRank: 75 },
];

// ── 1. The reported behaviour ────────────────────────────────────────────────

test('the report shows the score number next to its band', () => {
  // COUNTER-EXAMPLE: today's arrBuild — the dial prints the number (starting at 0
  // until arrWire counts it up) and nothing anywhere prints "Core".
  const text = visibleText(arrBuild(CARDS, '', 82, 'Recursion', 'You hold the core of it.'));
  assert.match(text, /\b82 · Core\b/, `expected "82 · Core" on the report; got: ${text.slice(0, 300)}`);
});

test('the number and band pair come from the one band table, across every band', () => {
  // COUNTER-EXAMPLE: a hardcoded band list in probe.html, or bandForRaw applied to
  // an already-shifted display number (76 would read Core).
  for (const [display, name] of [[70, 'Forming'], [76, 'Forming'], [80, 'Core'], [93, 'Advanced'], [100, 'Excellent']]) {
    assert.equal(LearnerScale.bandForDisplay(display).name, name, 'fixture assumption about learner-scale.js');
    const text = visibleText(arrBuild(CARDS, '', display, 'T', 'h'));
    assert.ok(text.includes(`${display} · ${name}`), `display ${display} should read "${display} · ${name}"`);
  }
});

test('the prose-fallback report also shows the score beside its band', () => {
  // COUNTER-EXAMPLE: renderReport's old else-branch — marked.parse(md) into #report
  // and nothing else, so the learner on this path never saw a score.
  const text = visibleText(proseReportHtml('**Base case:** you skipped it.', 76));
  assert.ok(text.startsWith('76 · Forming'), `prose report should open on "76 · Forming"; got: ${text}`);
  assert.ok(text.includes('Base case'), 'the write-up itself is still there');
  assert.equal(visibleText(proseReportHtml('Write-up.', null)), 'Write-up.', 'no score -> no line');
});

// ── 2. The negative case ─────────────────────────────────────────────────────

test('no score from the Scorer -> no number and no band invented', () => {
  // lecture_score is OPTIONAL (shared-todo #51). COUNTER-EXAMPLE: a fix that
  // defaults a missing score to 70 and prints "70 · Forming" for a measurement
  // nobody made.
  const text = visibleText(arrBuild(CARDS, '', null, 'T', 'A headline.'));
  assert.doesNotMatch(text, /·\s*(Forming|Core|Advanced|Excellent)\b/);
});
