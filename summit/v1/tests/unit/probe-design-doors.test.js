// CONTRACT TEST — the professor is offered exactly ONE door for the fall pilot.
//
// THE FAILURE THIS EXISTS FOR. On 2026-09-15 Taylor opened the probe-design screen and
// saw all three doors — a map of the class, a dress rehearsal, a deep read — offered as
// buttons on the first turn, before any material had even been supplied. Only the map
// (Gap-Finder) is real; shared-todo #352 says so in his own words. The other two were
// meant to be hidden for the pilot and nothing anywhere had ever checked.
//
// Nothing in the suite touched this. A grep of tests/ for "dress rehearsal", "deep read"
// or "DOORS" returned nothing at all, so the array could be edited in either direction
// without a single assertion moving. That is the actual defect this file repairs — the
// doors were not wrong by accident, they were unwatched.
//
// WHY THE PROMPT IS NOT ASSERTED HERE, and this is the part worth not re-deriving:
// Scott's Intake is ALREADY precondition-bound. agent_probe_intake.md offers a dress
// rehearsal "only when the professor can name the assessment it mirrors" and a deep read
// "when the professor has a mandate", while the map is "offered for any material". The
// prompt was never the unconditional surface. THIS ARRAY was — the door is always the
// first decision, so its buttons render on turn one regardless. The prompt is Scott's and
// a prompt edit is the four-step process; this is a client-side list and is not.
//
// WHY IT READS THE SOURCE RATHER THAN DRIVING A BROWSER. DOORS is a client-side constant
// in a page that needs a real session, a real material and a completed carve before it
// will render anything. A browser spec would cost minutes per run to assert one array.
// The honest floor: this proves the SHIPPED LIST is one long. It does not prove the page
// renders one button — probe-design.spec.js is where that would live, and it does not
// cover the doors today.
//
// Origin: Taylor 2026-09-15, three days before the Gap-Finder pilot.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PAGE = path.join(__dirname, '..', '..', 'public', 'probe-design.html');
const html = fs.readFileSync(PAGE, 'utf8');

// The array as shipped, comments and all.
function doorsBlock() {
  const m = html.match(/const DOORS = \[([\s\S]*?)\];/);
  assert.ok(m, 'the DOORS array must still exist and still be named DOORS');
  return m[1];
}

// A door is LIVE only if its line is not commented out. Splitting on lines rather than
// regexing the whole block is deliberate: a commented door still contains its own label,
// so any match against the block as a whole would count hidden doors as live.
function liveDoors() {
  return doorsBlock()
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('[') || l.startsWith("['"))
    .filter((l) => !l.startsWith('//'));
}

// CE: uncomment either hidden door in probe-design.html. This goes red naming the count.
test('exactly one door is live for the pilot', () => {
  const live = liveDoors();
  assert.equal(live.length, 1,
    `the pilot offers one door; found ${live.length}: ${live.join(' | ')}`);
});

// CE: swapping which door survives — leaving a dress rehearsal live and hiding the map —
// would pass the count test above while shipping the one mode that is not real.
test('the live door is the map of the class (Gap-Finder)', () => {
  assert.match(liveDoors()[0], /map of the class/);
});

// CE: deleting the hidden doors instead of commenting them. Taylor ruled 2026-09-15 to
// comment, not delete — the same call made for Pre-Test in professor.html on 2026-08-17,
// because the server branches, agent_pretest.md and one already-published Pre-Test
// material all still work. A delete would make restoring them a rebuild rather than an
// uncomment, and would put that material's path at risk for no gain.
test('the other two doors are hidden, not deleted', () => {
  const block = doorsBlock();
  for (const door of ['dress rehearsal', 'deep read']) {
    assert.ok(block.includes(door),
      `"${door}" must remain in the file, commented out — restoring it is an uncomment`);
  }
});
