// CONTRACT TEST — the LEARNER is never offered Pre-Test unless a flag says so.
//
// THE FAILURE THIS EXISTS FOR. The 2026-08-17 Pre-Test suppression covered the professor
// path only. onboarding/dashboard.html kept a live, ungated `value="pretest"` radio on
// the learner's own project-creation wizard, so a student could pick a mode the pilot is
// not ready to run — with PRE_TEST_DOOR_ENABLED off, and with nothing anywhere red.
// lib/door-flags.js documented that hole rather than closing it. Taylor closed it
// 2026-09-18, the day the pilot froze.
//
// WHY IT EXECUTES THE PAGE'S OWN SOURCE RATHER THAN A COPY. Same reason as
// probe-design-doors.test.js: the gate is a client-side block in a page that needs a real
// Supabase session before it renders anything. The block between the PRETEST DOOR GATE
// markers is extracted from the shipped HTML and executed verbatim, so if someone edits
// the page, this test runs the edit. A copy could drift; this cannot.
//
// THE HONEST FLOOR. This proves what the gate RETURNS and what the markup ships. It does
// NOT prove the browser paints nothing — the label carries an inline `display:flex` that
// beats a plain `[hidden]` rule, which is precisely the kind of miss a source-level test
// cannot see. tests/browser/dashboard-pretest-door.spec.js covers that, and the two are
// load-bearing together.
//
// Origin: Taylor 2026-09-18.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PAGE = path.join(__dirname, '..', '..', 'public', 'onboarding', 'dashboard.html');
const html = fs.readFileSync(PAGE, 'utf8');

// Extract and execute the gate exactly as it ships. The markers are load-bearing: if
// someone removes them this throws rather than silently testing nothing.
function loadGate() {
  const m = html.match(/\/\/ ---- PRETEST DOOR GATE START ----([\s\S]*?)\/\/ ---- PRETEST DOOR GATE END ----/);
  assert.ok(m, 'the PRETEST DOOR GATE markers must still bracket the door logic in dashboard.html');
  // eslint-disable-next-line no-new-func
  const factory = new Function(m[1] + '\nreturn { setDashboardDoorFlags, preTestDoorOpen };');
  return factory();
}

// Is the learner offered Pre-Test, given whatever the server said (or did not say)?
function offeredPreTest(...args) {
  const gate = loadGate();
  if (args.length > 0) gate.setDashboardDoorFlags(args[0]);
  return gate.preTestDoorOpen();
}

// ===== OFF IS OFF. The load-bearing half. =====

// CE: initialise dashboardDoorFlags to { preTest: true }, or have preTestDoorOpen return
// true when the answer has not arrived yet ("optimistic" reveal). Either ships the door.
test('with no word from the server, the learner is not offered Pre-Test', () => {
  assert.equal(offeredPreTest(), false);
});

// CE: compare with `!= null` or truthiness instead of `=== true`.
test('an explicit OFF from the server keeps it shut', () => {
  assert.equal(offeredPreTest({ preTest: false, deepConcept: false }), false);
});

// CE: drop the `=== true` in setDashboardDoorFlags, or the typeof/Array guard. Then a
// failed fetch that resolved to a string, or a 404 HTML body parsed loosely, opens it.
test('junk from the server reads as off, never as a door', () => {
  const junk = [
    null, undefined, 'true', 1, 0, [], ['preTest'],
    { preTest: 'true' }, { preTest: 1 }, { preTest: 'yes' }, { preTest: {} },
    { deepConcept: true }, { PreTest: true }, { pretest: true },
  ];
  for (const v of junk) {
    assert.equal(offeredPreTest(v), false, `expected shut for ${JSON.stringify(v)}`);
  }
});

// CE: the deep-concept door is a probe-design conversational door and has never had a
// learner surface. Wiring it to this radio would open Pre-Test off the wrong flag.
test('the deep-concept flag never opens the learner Pre-Test radio', () => {
  assert.equal(offeredPreTest({ preTest: false, deepConcept: true }), false);
});

// ===== THE COUNTER-EXAMPLE, RUN. Force it on, watch the door open. =====

// CE: hard-code preTestDoorOpen to return false. This goes red — which is what proves
// every off-is-off test above is measuring a real gate and not a stuck one.
test('PRE_TEST on opens the learner radio', () => {
  assert.equal(offeredPreTest({ preTest: true, deepConcept: false }), true);
  assert.equal(offeredPreTest({ preTest: true, deepConcept: true }), true);
});

// CE: a gate that only ever climbs is the fluency-ladder bug in a new costume.
test('on then off closes it again', () => {
  const gate = loadGate();
  gate.setDashboardDoorFlags({ preTest: true });
  assert.equal(gate.preTestDoorOpen(), true);
  gate.setDashboardDoorFlags({ preTest: false });
  assert.equal(gate.preTestDoorOpen(), false);
});

// CE: an ignored junk update must not silently CLEAR a door that was legitimately open —
// setDashboardDoorFlags returns early on junk, it does not reset to closed. This pins
// which of the two behaviours is intended, so a later "tidy-up" cannot flip it unnoticed.
test('junk after a real ON is ignored, not treated as a fresh OFF', () => {
  const gate = loadGate();
  gate.setDashboardDoorFlags({ preTest: true });
  gate.setDashboardDoorFlags(null);
  assert.equal(gate.preTestDoorOpen(), true);
});

// ===== THE MARKUP THE GATE CANNOT SEE =====

// CE: delete `hidden` from the label. Every assertion above still passes while the page
// ships the radio to every student until the fetch resolves — or forever, if it fails.
test('the Pre-Test label ships hidden in the markup', () => {
  const m = html.match(/<label id="probe-mode-pretest-label"([^>]*)>/);
  assert.ok(m, 'the Pre-Test label must keep its stable id');
  assert.match(m[1], /\bhidden\b/, 'it must ship hidden — off is the default, not a state JS reaches');
});

// CE: the inline `display:flex` on that label beats a plain `[hidden] { display: none }`.
// Dropping the !important makes `hidden` a no-op on this one element: the attribute is
// there, the id is there, the test above is green, and the radio is on screen.
test('the hidden rule can actually beat the inline display', () => {
  assert.match(html, /#probe-mode-pretest-label\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/,
    'the scoped [hidden] rule must carry !important or the inline display:flex wins');
});

// CE: the pretest radio is the ONLY one inside the gated label. If a future edit moves
// the gapfinder radio in there too, hiding the door would hide the one real mode.
test('exactly one probe_mode radio lives behind the door, and it is pretest', () => {
  const block = html.match(/<label id="probe-mode-pretest-label"[\s\S]*?<\/label>/);
  assert.ok(block);
  const radios = block[0].match(/<input[^>]*name="probe_mode"[^>]*>/g) || [];
  assert.equal(radios.length, 1);
  assert.match(radios[0], /value="pretest"/);
});

// CE: leave the gapfinder radio out of the markup, or gate it by accident. Quick scope is
// the one mode the pilot actually runs and must never be behind a flag.
test('Quick scope is never behind the door', () => {
  const block = html.match(/<label id="probe-mode-pretest-label"[\s\S]*?<\/label>/);
  assert.ok(!/value="gapfinder"/.test(block[0]), 'gapfinder must not sit inside the gated label');
  assert.match(html, /<input type="radio" name="probe_mode" value="gapfinder"/);
});

// ===== THE WIRING THE GATE CANNOT SEE =====

// CE: delete the setDashboardDoorFlags call in the fetch. The flag would then never
// arrive and the door could not be opened at all — a silent no-op flag, worse than none.
test('the page feeds the server answer into the gate', () => {
  assert.match(html, /fetch\('\/api\/door-flags'\)/,
    'dashboard.html must ask the server for the flags');
  assert.match(html, /setDashboardDoorFlags\(await res\.json\(\)\)/,
    'the response must be fed into the gate, not read directly at the call site');
});

// CE: drop the `if (!res.ok) return;`. A 404 from an older server would then be handed to
// res.json(), and any parse that happened to succeed would be trusted.
test('a non-OK response never reaches the gate', () => {
  assert.match(html, /if \(!res\.ok\) return;/);
});

// CE: remove the try/catch. A network failure would reject an unhandled promise and, more
// importantly, whatever ran after it would never run — including applyPreTestDoor.
test('a failed fetch is caught and falls through to off', () => {
  const fetchBlock = html.match(/const doorFlagsReady = \(async \(\) => \{[\s\S]*?\}\)\(\)\.then\(applyPreTestDoor\);/);
  assert.ok(fetchBlock, 'the flag fetch must resolve into applyPreTestDoor, always');
  assert.match(fetchBlock[0], /catch \(e\) \{/);
});

// CE: have applyPreTestDoor set `label.style.display` instead of `label.hidden`. The
// attribute is the contract the markup and the CSS rule are both written against.
test('the reveal drives the hidden attribute, and the door re-asserts on every open', () => {
  assert.match(html, /label\.hidden = !open;/);
  assert.match(html, /applyPreTestDoor\(\);\s*\/\/ re-assert the door on every open/);
});
