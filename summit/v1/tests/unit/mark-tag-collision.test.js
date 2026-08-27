// mark-tag-collision.test.js — <mark> means TWO things in public/probe.html.
//
// 1. The Gap-Finder's private mark channel:
//      <mark principle="P7" value="gap">misses the branching</mark>
//    stripProbeTags DELETES these before the session screen paints, because their
//    contents are the Scorer's reasoning ABOUT the learner (agent_feedback #64).
//
// 2. The report's highlight of the learner's OWN sentence:
//      'You said <mark>' + gvEsc(n.quote) + '</mark>'
//    This one must SURVIVE. It only does because report text never passes through
//    stripProbeTags.
//
// WHY THE CHANNEL REUSES A NAME ALREADY IN USE: it was measured. Four arms,
// byte-identical except the tag name, 28 cases each, claude-sonnet-4-6:
//      <mark>       0/28 turns died     <- shipped (3 runs, 84 turns, zero fires)
//      <probe_mark> 10/28 (x2)
//      <scan_note>  10/28
//      <scan_mark>  14/28
// Every other name makes the model fire end_probe with NO TEXT instead of writing
// its turn. The 10-vs-14 spread is noise at n=28; the 0-vs-rest cliff is real.
//
// THE MECHANISM IS UNKNOWN. Two explanations fit equally well: <mark> is a real
// HTML element the model knows, OR <mark> is a bare single word where the others
// are compound snake_case identifiers -- the shape of a tool name. <mark> is both,
// so no arm run so far separates them. A bare invented word (<flag>) would.
// Three clean non-colliding names were tried and all three broke the probe, so the
// collision is the price of the only name measured to work. That is why this guard
// exists instead of a rename -- NOT because a rename is impossible in principle.
//
// COUNTER-EXAMPLE (run it): wrap the report's quote render in stripProbeTags(...)
// — e.g. `'You said <mark>' + stripProbeTags(gvEsc(n.quote)) + '</mark>'` — and the
// first test goes red. In the browser that change is SILENT: no error, no crash,
// the learner's quoted sentence simply vanishes from their report.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, '../../public/probe.html'), 'utf8');

// The report's render calls, isolated. Each is a line that emits a <mark> holding
// learner-authored text.
function reportMarkLines() {
  return HTML.split('\n').filter((l) => /<mark>'\s*\+/.test(l) || /'<mark>'\s*\+/.test(l));
}

test('the report renders the learner quote through NO tag-stripper', () => {
  const lines = reportMarkLines();
  assert.ok(lines.length > 0, 'the report no longer emits <mark> — this guard is stale, re-point it');
  for (const l of lines) {
    assert.ok(!/stripProbeTags/.test(l),
      `report <mark> routed through stripProbeTags — this silently deletes the learner's own quoted sentence:\n  ${l.trim()}`);
    assert.ok(!/stripMarkTag/.test(l),
      `report <mark> routed through stripMarkTag — same silent deletion:\n  ${l.trim()}`);
  }
});

test('the session-screen stripper still removes the CHANNEL tag', () => {
  // The other half of the collision: the guard above must not tempt anyone into
  // weakening the strip. If this regresses, the Scorer's reasoning about the
  // learner reaches the learner — the 2026-08-26 walk defect, returning.
  const stripFn = HTML.slice(HTML.indexOf('function stripProbeTags'), HTML.indexOf('function addMsg'));
  assert.ok(/<mark/.test(stripFn) && /gi/.test(stripFn),
    'stripProbeTags no longer strips the <mark> channel');
});

test('the two uses are kept apart by CALL SITE, not by tag name — say so', () => {
  // Documentation-as-test: the reasoning must stay next to the hazard, because the
  // hazard is invisible in a diff. If someone deletes the warning, this fails and
  // makes them read why it was there.
  assert.match(HTML, /OVERLOADED IN THIS FILE/,
    'the <mark> collision warning was removed from the report renderer');
});
