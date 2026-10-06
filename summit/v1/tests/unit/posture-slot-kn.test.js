// Contract test — the k/n posture slot (#276 item 5).
//
// A3's identifier tag changes its posture slot from `Tier <N>` (1-4) to `k/n`
// (elements in play / total; every learner opens at n/n). #277 says to "extend the
// tag parser (same one #242 touches) to accept k/n in the posture slot."
//
// WHAT THE INVESTIGATION FOUND. There is no backend parser to extend. Nothing in
// server.js or lib/ branches on `Tier <N>` — #242's step 1 was "confirm nothing
// branches on the old values", and nothing does, which is why it closed. So item 5
// is a verification, like item 2, and the work is proving the change is SAFE rather
// than making it possible.
//
// THE ONE REAL HAZARD, and the reason this file exists. Two different fractions now
// ride in the head of the same A3 turn:
//
//   ⟦n/N⟧  the hidden progress marker — n = principle index, N = total principles
//   k/n    the posture slot           — k = elements in play, n = total elements
//
// #277 item 7 names this overload explicitly. If the progress-bar parser ever
// matched a bare `k/n`, the learner's session-progress bar would advance off the
// SCORING posture instead of the principle index — a wrong bar with no error, on a
// surface nobody checks against the transcript.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const INDEX = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8',
);

// Pull the REAL regex literal out of the page and exercise it, rather than
// re-typing it here. A copy would keep passing after the original changed, which is
// the failure mode this whole file is guarding against.
function loopMarkerRe() {
  const m = INDEX.match(/const LOOP_MARKER_RE = (\/.*?\/);/);
  assert.ok(m, 'LOOP_MARKER_RE must still exist in public/index.html');
  // eslint-disable-next-line no-eval
  return eval(m[1]);   // a regex literal read from our own source
}

// --- the hazard: a posture fraction must never read as progress ---------------------

test('a bare k/n posture does NOT match the progress marker', () => {
  // THE assertion. Counter-example: relaxing LOOP_MARKER_RE to /(\d+)\s*\/\s*(\d+)/
  // "so the marker survives a missing bracket" — which would make every posture
  // slot drive the progress bar.
  const re = loopMarkerRe();
  for (const posture of ['3/7', 'k/n', '7/7', 'Tier 3', '1/4', 'posture 2/5']) {
    assert.strictEqual(re.test(posture), false, `must not match: ${posture}`);
  }
});

test('the progress marker still matches when it IS bracketed', () => {
  // The positive half — the guard above must not be satisfied by breaking the marker.
  const re = loopMarkerRe();
  assert.ok(re.test('⟦2/9⟧ some teaching turn'));
  assert.ok(re.test('⟦ 2 / 9 ⟧ whitespace tolerated'));
});

test('a turn carrying BOTH fractions still reads the right one', () => {
  // The live shape once A3 cuts over: the identifier tag and the progress marker
  // ride in the same head. The bar must key off the bracketed one regardless of
  // which appears first.
  const re = loopMarkerRe();
  // Scott's VERBATIM line (#300 ask 3), replacing an invented example:
  //   ⟦2/6⟧ [Agent 3 — August 19 — Core Loop — Develop — 3/5 — Master]
  const turn = '⟦2/6⟧ [Agent 3 — August 19 — Core Loop — Develop — 3/5 — Master] now, what follows?';
  const m = turn.match(re);
  assert.ok(m, 'the bracketed marker is found');
  assert.strictEqual(m[1], '2', 'n comes from the PROGRESS marker, not the posture');
  assert.strictEqual(m[2], '6', 'N comes from the PROGRESS marker, not the posture 3/5');
});

test('the posture-first ordering is also safe', () => {
  const re = loopMarkerRe();
  const turn = '⟦2/6⟧ [Agent 3 — August 19 — Core Loop — Develop — 3/5 — Master] text';
  const m = turn.match(re);
  assert.strictEqual(m[1], '2');
});

// --- nothing branches on the retired Tier vocabulary ---------------------------------

test('no runtime code BRANCHES on a Tier posture value', () => {
  // #242 step 1, re-asserted for the posture change. The word "Tier" appears
  // legitimately in tool DESCRIPTIONS sent to the model — prose explaining the dial
  // to Agent 2 is not a branch. What would break the cutover is a COMPARISON: the
  // value stops being 1-4 and becomes a fraction, so `tier === 4` or `tier < 2`
  // would silently start reading false forever.
  const LIB = path.join(__dirname, '..', '..', 'lib');
  // RECURSIVE (2026-10-06): lib/probe/ (engine, modes, wiring) is a subfolder, and a
  // top-level read would silently stop guarding it.
  const sources = fs.readdirSync(LIB, { recursive: true }).filter((f) => f.endsWith('.js'))
    .map((f) => [f, fs.readFileSync(path.join(LIB, f), 'utf8')]);
  sources.push(['server.js', fs.readFileSync(path.join(LIB, '..', 'server.js'), 'utf8')]);
  // Branch-shaped uses only: a comparison against tier, or arithmetic on it.
  const BRANCHY = /\btier\s*(===|!==|==|!=|>=|<=|>|<)|\(\s*tier\s*\)|\btier\s*\?/i;
  for (const [name, src] of sources) {
    const code = src.replace(/^\s*\/\/.*$/gm, '')
      // A TYPE CHECK is not a posture branch: server.js forwards the optional end_loop.tier
      // as `typeof endLoopInput.tier === 'number' ? ... : null` (pinned by the next test).
      // Exempt exactly that shape so the guard can stay live without flagging it.
      // (Until 2026-10-06 this regex held literal backspace characters where `\b` was
      // meant, so it could never match anything and the guard was silently dead.)
      .replace(/typeof\s+[\w.]*\btier\s*===\s*['"]number['"]/g, '');
    assert.ok(!BRANCHY.test(code), `${name} must not branch on a tier value`);
  }
});

test('end_loop.tier is OPTIONAL, so an A3 that stops emitting it cannot break the close', () => {
  // The one live consumer of the old vocabulary: A3 reports `tier` (integer 1-4) on
  // end_loop and the backend forwards it to A4 as scoring context. end_loop is a
  // forced tool call, so if `tier` were REQUIRED, the reworked A3 dropping it would
  // fail validation and the session would never close — the same shape as the
  // starting_point bug on #290.
  //
  // It is optional (only close_type is required), so the cutover is safe. Pinned
  // because "add it to required for completeness" is an easy, quiet mistake.
  const server = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  assert.ok(server.includes("required: ['close_type']"), 'end_loop requires ONLY close_type');
});

// --- the marker's own guard rails still hold -------------------------------------------

test('a nonsense progress marker is rejected rather than rendering a broken bar', () => {
  // Pinned because the posture slot legitimately opens at n/n — if someone ever
  // relaxed the n>N rejection to accommodate that, a genuinely garbled marker would
  // start rendering. The two fractions must keep separate validity rules.
  assert.ok(
    INDEX.includes('n > N) return null'),
    'parseLoopMarker must keep rejecting n>N',
  );
  assert.ok(INDEX.includes('N < 1 || n < 1'), 'and must keep rejecting zero/negative');
});

test('the marker is read from the head of the turn only', () => {
  // Bounds per-token cost AND avoids matching an ⟦a/b⟧ in body prose. With a second
  // fraction now in play, a full-body scan is more dangerous than it was.
  assert.ok(INDEX.includes('text.slice(0, 200)'), 'the head-only scan must stay');
});
