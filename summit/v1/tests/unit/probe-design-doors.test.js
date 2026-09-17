// CONTRACT TEST — the professor is offered exactly ONE door unless a flag says otherwise.
//
// THE FAILURE THIS EXISTS FOR. On 2026-09-15 Taylor opened the probe-design screen and
// saw all three doors — a map of the class, a dress rehearsal, a deep read — offered as
// buttons on the first turn, before any material had even been supplied. Only the map
// (Gap-Finder) is real; shared-todo #352 says so in his own words. The other two were
// meant to be hidden for the pilot and nothing anywhere had ever checked. A grep of
// tests/ for "dress rehearsal", "deep read" or "DOORS" returned nothing at all.
//
// WHAT CHANGED 2026-09-17. The two doors were suppressed by COMMENTING THEM OUT. They
// are live code again, gated on PRE_TEST_DOOR_ENABLED / DEEP_CONCEPT_DOOR_ENABLED. So
// the assertion moves with them: the old file could only ask "is the line commented?",
// which is a question about text. This one RUNS the shipped gate and asks what a
// professor would actually see — with the flags off, with each one on, and with the
// server saying nothing at all.
//
// WHY IT EXECUTES THE PAGE'S OWN SOURCE RATHER THAN A COPY. The gate is a client-side
// block in a page that needs a real session, a real material and a completed carve
// before it renders anything, so a browser spec would cost minutes per run to assert
// one list. Instead the block between the DOOR GATE markers is extracted from the
// shipped HTML and executed verbatim. A copy could drift from the page; this cannot —
// if someone edits the page, this test runs the edit.
//
// THE HONEST FLOOR. This proves what liveDoors() RETURNS. It does not prove the page
// paints one button, and it cannot see CSS hiding one. probe-design.spec.js is where
// that would live and it does not cover the doors today.
//
// Origin: Taylor 2026-09-15; flag cutover 2026-09-17.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PAGE = path.join(__dirname, '..', '..', 'public', 'probe-design.html');
const PROF = path.join(__dirname, '..', '..', 'public', 'professor.html');
const html = fs.readFileSync(PAGE, 'utf8');
const profHtml = fs.readFileSync(PROF, 'utf8');

// Extract and execute the gate exactly as it ships. The markers are load-bearing: if
// someone removes them this throws rather than silently testing nothing, which is the
// failure mode that let the doors go unwatched in the first place.
function loadGate() {
  const m = html.match(/\/\/ ---- DOOR GATE START ----([\s\S]*?)\/\/ ---- DOOR GATE END ----/);
  assert.ok(m, 'the DOOR GATE markers must still bracket the door logic in probe-design.html');
  // eslint-disable-next-line no-new-func
  const factory = new Function(m[1] + '\nreturn { ALL_DOORS, liveDoors, setDoorFlags };');
  return factory();
}

// What a professor is offered, given whatever the server said (or did not say).
function doorsFor(...args) {
  const gate = loadGate();
  if (args.length > 0) gate.setDoorFlags(args[0]);
  return gate.liveDoors().map((d) => d.label);
}

// ===== OFF IS OFF. The load-bearing half. =====

// CE: flip either `flag:` key to null in ALL_DOORS, or default doorFlags to
// { preTest: true }. This goes red naming the doors that appeared.
test('with no word from the server, exactly one door — the map', () => {
  assert.deepEqual(doorsFor(), ['A map of the class']);
});

// CE: change setDoorFlags to test `incoming.preTest` for truthiness, or have liveDoors
// read doorFlags[d.flag] without the === true. Then "false" / 0 / {} open the door.
test('an explicit OFF from the server is still one door', () => {
  assert.deepEqual(doorsFor({ preTest: false, deepConcept: false }), ['A map of the class']);
});

// CE: drop the typeof guard in setDoorFlags, or the === true comparisons. A broken
// contract must read as OFF, never as on.
test('junk from the server reads as off, never as a door', () => {
  const junkValues = [null, undefined, 'true', 1, [], { preTest: 'true' }, { preTest: 1 }, { deepConcept: {} }];
  for (const junk of junkValues) {
    assert.deepEqual(doorsFor(junk), ['A map of the class'],
      `expected one door for ${JSON.stringify(junk)}`);
  }
});

// ===== THE COUNTER-EXAMPLE, RUN. Force each flag on, watch its door appear. =====

// CE: remove the preTest row from ALL_DOORS. This goes red — which is what proves the
// off-is-off tests above are measuring a real gate and not an empty list.
test('PRE_TEST on adds the dress rehearsal, and only that', () => {
  assert.deepEqual(doorsFor({ preTest: true, deepConcept: false }),
    ['A map of the class', 'A dress rehearsal']);
});

// CE: wire both doors to the same flag key — a plausible copy-paste — and this goes red,
// because deep-concept-on would then also produce the dress rehearsal.
test('DEEP_CONCEPT on adds the deep read, and only that', () => {
  assert.deepEqual(doorsFor({ preTest: false, deepConcept: true }),
    ['A map of the class', 'A deep read on one thing']);
});

test('both on restores all three doors in their original order', () => {
  assert.deepEqual(doorsFor({ preTest: true, deepConcept: true }),
    ['A map of the class', 'A dress rehearsal', 'A deep read on one thing']);
});

// CE: turning a flag on and then off within one page life must close the door again. A
// gate that only ever climbs is the fluency-ladder bug wearing a different costume.
test('on then off closes the door again', () => {
  const gate = loadGate();
  gate.setDoorFlags({ preTest: true, deepConcept: true });
  assert.equal(gate.liveDoors().length, 3);
  gate.setDoorFlags({ preTest: false, deepConcept: false });
  assert.deepEqual(gate.liveDoors().map((d) => d.label), ['A map of the class']);
});

// ===== THE WIRING THE GATE CANNOT SEE =====

// CE: leave renderChoiceButtons(ALL_DOORS.map(...)) at the call site. Every assertion
// above would still pass while the page shipped all three doors — this is the one that
// catches a correct gate nobody consults.
test('the render site consults liveDoors(), not the raw list', () => {
  assert.match(html, /renderChoiceButtons\(liveDoors\(\)\.map\(/,
    'offerChoices must map over liveDoors(); mapping ALL_DOORS ships every door');
  assert.ok(!/renderChoiceButtons\(ALL_DOORS/.test(html),
    'ALL_DOORS must never be handed straight to the renderer');
});

// CE: the button has ALWAYS sent the door's LABEL. Sending `phrase` instead looks tidier
// and quietly feeds Scott's Intake a string it has never received.
test('the button still sends the label, not the phrase', () => {
  assert.match(html, /return \{ label: d\.label, detail: d\.detail, send: d\.label \};/);
});

// CE: delete the setDoorFlags call in boot(). The flags would then never arrive and the
// doors could not be opened at all — a silent no-op flag, which is worse than no flag.
test('boot feeds the server answer into the gate', () => {
  assert.match(html, /setDoorFlags\(body\.doorFlags\);/,
    'boot() must pass the payload response into setDoorFlags');
});

// ===== PROFESSOR.HTML — the other half of the same Pre-Test decision =====

// CE: put <option value="pretest"> back in the markup. With the flag off that option is
// in the DOM, selectable, and one CSS change away from visible.
test('professor.html ships no pretest option in its markup', () => {
  const select = profHtml.match(/<select id="pProbeMode">([\s\S]*?)<\/select>/);
  assert.ok(select, 'the probe-mode select must still exist');
  // HTML comments stripped first. A commented tag is not in the DOM, and the
  // surrounding comment legitimately needs to name the mode it is explaining — on the
  // first run this test went red against its own documentation, which is a false
  // positive, not a finding.
  const markup = select[1].replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/<option value="pretest"/.test(markup),
    'pretest must be appended by JS behind the flag, never sit in the markup');
});

// CE: append the option unconditionally, or key it off a different literal than the one
// lib/door-flags.js emits. Either one ships Pre-Test to every professor.
test('professor.html appends pretest only when the server lists it', () => {
  assert.match(profHtml, /availableModes\.includes\('pretest'\)/,
    'the pretest option must be gated on the server-sent availableModes');
});
