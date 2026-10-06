// @covers L22
//
// BUG (Taylor + Scott, CS111 pilot 2026-09-30): on every probe carved in the new
// shape, both Gap-Finder and Pre-Test ask questions they made up — simpler than the
// exam, and covering only some of the six principles — instead of the exam-style
// seed problems the carve holds. Taylor's Pre-Test run on staging opened on a
// `def list(x)` puzzle that is in nothing the carve produced.
//
// THE CAUSE, in plain words: the Prober is handed the stored payload as-is. New
// carves store `decomposition[]` (unit_id / seed / leaves); the Prober's input
// builder (sealProberPayload) reads only the OLD fields `principle_hierarchy` and
// `seeds`. So the model's entire view of the material was:
//     {"seeds":[],"depth_target":"Hand-trace a complete short Python program..."}
// — no principles, no problems. lib/probe-legacy-view.js was built to bridge
// exactly this (#344 item 3) but was only ever wired into one review endpoint.
//
// THE CONTRACT:
//   1. a new-shape payload reaches the Prober with its principles and its seed
//      problems (code included);
//   2. the answer firewall still holds on the way: no seed answer, no
//      scoring_path canonical, no leaf canonical_text reaches the Prober;
//   3. the professor's CONFIRMED scan order (probe_config.scan_plan.scan) decides
//      the seed order;
//   4. an old-shape payload passes through untouched;
//   5. server.js's chat path actually uses it (static wiring check).
//
// RED-BEFORE-GREEN: payloadForProber does not exist yet, so the require-time
// destructure yields undefined and each call throws TypeError — then, once the
// helper exists, the server wiring test fails until server.js calls it.
//
// NOT COVERED: whether the model then USES the seeds well. That is prompt behavior
// (Scott's), measured by a real session, not here.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const legacy = require('../../lib/probe-legacy-view.js');
const probeV2 = require('../../lib/probe-v2.js');

const CARVE = () => ({
  depth_target: 'Hand-trace a complete short program.',
  decomposition: [
    {
      unit_id: 'p1_seq', label: 'Sequence expressions', depends_on: [],
      open_question: 'OQ one',
      scoring_path: [{ prompt: 'what does range give', canonical: 'SECRET_PATH_ANSWER' }],
      leaves: [{ leaf_key: 'p1_leaf_range', label: 'range args', canonical_text: 'SECRET_LEAF_ANSWER' }],
      seed: { problem: 'P1 PROBLEM: what prints?', code: 'for i in range(11, 0, -3):\n    pass',
        answer: 'SECRET_SEED_ANSWER', rubric: 'r1', extensions: [{ condition: 'c', answer: 'SECRET_EXT_ANSWER' }] },
    },
    {
      unit_id: 'p2_dict', label: 'Dictionaries', depends_on: ['p1_seq'],
      seed: { problem: 'P2 PROBLEM: what happens?', code: 'd = {}', answer: 'SECRET_SEED_ANSWER_2', rubric: 'r2', extensions: [] },
    },
  ],
});

function proberText(payload, config) {
  const msgs = probeV2.buildProberMessages(
    legacy.payloadForProber(payload, config), [{ role: 'user', content: 'hi' }], config, false, false, false, false);
  const c = msgs[0].content;
  return Array.isArray(c) ? c.map((b) => b.text).join('\n') : String(c);
}

test('1. the Prober sees the principles and the seed problems', () => {
  const t = proberText(CARVE(), { mode: 'pretest' });
  assert.match(t, /p1_seq/, 'principle ids missing from the Prober input');
  assert.match(t, /P1 PROBLEM: what prints\?/, 'seed problem missing');
  assert.match(t, /range\(11, 0, -3\)/, 'seed code missing');
  assert.match(t, /P2 PROBLEM/, 'second seed missing');
});

test('2. no answer reaches the Prober', () => {
  const t = proberText(CARVE(), { mode: 'pretest' });
  for (const secret of ['SECRET_SEED_ANSWER', 'SECRET_EXT_ANSWER', 'SECRET_PATH_ANSWER', 'SECRET_LEAF_ANSWER']) {
    assert.ok(!t.includes(secret), `${secret} leaked to the Prober`);
  }
});

test('3. the confirmed scan decides seed order', () => {
  const cfg = { mode: 'gapfinder', scan_plan: { scan: [{ order: 1, unit_id: 'p2_dict' }, { order: 2, unit_id: 'p1_seq' }] } };
  const view = legacy.payloadForProber(CARVE(), cfg);
  assert.deepEqual(view.seeds.map((s) => s.problem.slice(0, 2)), ['P2', 'P1']);
});

test('4. an old-shape payload passes through untouched', () => {
  const old = { principle_hierarchy: [{ id: 'a', label: 'A' }], seeds: [{ problem: 'x' }], depth_target: 'd' };
  assert.equal(legacy.payloadForProber(old, null), old);
});

test('5. the chat path hands the Prober the converted payload', () => {
  // The chat path's deps moved from server.js to lib/probe/wiring.js in refactor
  // step 2 (2026-10-06); the Prober's getPayload is built there now.
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'lib', 'probe', 'wiring.js'), 'utf8');
  assert.match(src, /payloadForProber\(/, 'the probe wiring never calls payloadForProber — the Prober still gets the raw payload');
});
