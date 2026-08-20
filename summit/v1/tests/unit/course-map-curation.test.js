// Contract test — the professor course map renders the Architect's curation (#288 item 5).
//
// THE BUG THIS PINS. A dropped unit is absent from `curriculum` but still present in
// `decomposition`. Before this, it fell through to the map's "Other concepts / Not yet
// scheduled into a session" catch-all — describing a deliberate, reasoned curation
// decision as an oversight. The professor is the one person who needs to tell those
// two apart, because Scott ruled completeness is theirs to review and there is NO
// automated coverage check by design.
//
// course-map.html is a browser page with no module seam, so this asserts against the
// source. That is weaker than executing it, and it is the right weak test: the failure
// mode being guarded is "someone deletes the curation branch", which source assertions
// catch, rather than a subtle rendering bug, which they would not.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'public', 'course-map.html'), 'utf8',
);

test('the map reads dropped_units off the gameplan', () => {
  // Counter-example: rendering curation from `curriculum` absence instead, which
  // cannot distinguish "curated away with a reason" from "never scheduled".
  assert.ok(SRC.includes('master.dropped_units'), 'must read dropped_units');
  assert.ok(SRC.includes('droppedReasonById'), 'must key reasons by unit id');
});

test('a dropped unit joins the skipped group, NOT the not-yet-scheduled catch-all', () => {
  // The whole point. Counter-example: reverting the `mastered` filter to the status
  // check alone, which sends every curated unit back to "Other concepts".
  assert.ok(
    /u\.status === 'verified' \|\| u\.status === 'skipped' \|\| droppedReasonById\.has\(u\.unit_id\)/.test(SRC),
    'the skipped group must include curated-away units',
  );
});

test('a dropped unit is marked placed, so it cannot ALSO appear as an orphan', () => {
  // Counter-example: rendering the curation section without adding to `placed` —
  // the unit would then show twice, once correctly and once as an oversight.
  const idx = SRC.indexOf('mastered.forEach');
  assert.ok(idx > -1, 'the skipped group renders');
  const block = SRC.slice(idx, idx + 600);
  assert.ok(/placed\.add\(u\.unit_id\)/.test(block), 'must mark curated units placed');
});

test('the drop REASON is rendered, not just the fact of the drop', () => {
  // A drop the professor cannot see the reason for is a drop they cannot review,
  // and reviewing is explicitly their job here.
  assert.ok(SRC.includes("'skipped — ' + reason"), 'the authored reason is shown');
});

test('a reasonless drop renders visibly rather than being tidied away', () => {
  // Counter-example: skipping the note when reason is blank, which makes an
  // unreviewable drop look identical to a well-documented one.
  assert.ok(SRC.includes('skipped — no reason recorded'), 'a missing reason is stated');
});

test('individually dropped CARDS render separately from dropped units', () => {
  // A topic can be kept while specific facts are curated out of the drill. Folding
  // cards into the unit list would make that invisible.
  assert.ok(SRC.includes('master.dropped_leaf_keys'), 'must read dropped_leaf_keys');
  assert.ok(SRC.includes('Cards skipped for this learner'), 'cards get their own section');
});

test('the map renders curation but never judges coverage', () => {
  // Scott: "Completeness stays the professor's to review — there is NO automated
  // coverage check by design." Counter-example: adding a "coverage: 80%" figure or
  // a warning when too much was dropped.
  //
  // Comments are stripped first — the file legitimately QUOTES that rule in a
  // comment, and a check that cannot tell a quoted rule from a violation of it is
  // a check that gets deleted the first time it cries wolf.
  const code = SRC.replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/coverage/i.test(code), 'no coverage metric may appear on the map');
  assert.ok(!/too many.*dropped|incomplete/i.test(code), 'no completeness warning');
});

test('a gameplan with NO curation is unaffected', () => {
  // Every master carved before the curator ships. Both reads are guarded by
  // Array.isArray, so absent fields produce empty lists and no new sections.
  assert.ok(
    SRC.includes('Array.isArray(master.dropped_units) ? master.dropped_units : []'),
    'dropped_units must be absence-tolerant',
  );
  assert.ok(
    SRC.includes('Array.isArray(master.dropped_leaf_keys) ? master.dropped_leaf_keys : []'),
    'dropped_leaf_keys must be absence-tolerant',
  );
});

test('labels reach the DOM as text, never as markup', () => {
  // Unit labels, card labels and drop reasons are all model-authored. The page's
  // `el(cls, text)` helper sets textContent; the curation code must keep using it
  // rather than reaching for innerHTML.
  const idx = SRC.indexOf('droppedCards.forEach');
  const block = SRC.slice(idx, idx + 500);
  assert.ok(!/innerHTML/.test(block), 'the curation block must not use innerHTML');
});
