// Contract test — the close carries element defects to the Decomposer (#276 item 6, wiring).
//
// The pure routing is covered by element-defect-routing.test.js. This pins the WIRING,
// which is where the value actually is: a defect that A3 reports and the backend
// forgets is strictly worse than not noticing, because the session correctly refused
// to repair it in place on the promise that something upstream would.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

// The body of a function, from its declaration to its closing brace at that indent.
// Used instead of a fixed character window so adding a step to a promise chain does
// not silently push an assertion's target out of view.
function fnBody(decl) {
  const start = SERVER.indexOf(decl);
  if (start === -1) return '';
  const end = SERVER.indexOf('\n      };', start);
  return SERVER.slice(start, end === -1 ? start + 4000 : end);
}

// --- the close accepts the field ---------------------------------------------------

test('end_loop declares element_defects', () => {
  assert.ok(SERVER.includes('element_defects:'), 'the close tool must accept the field');
});

test('element_defects is OPTIONAL — close_type stays the only required field', () => {
  // end_loop is a FORCED tool call. Requiring a field the live A3 does not emit would
  // fail validation and the session would never close — the starting_point failure
  // (#290) and the end_loop.tier hazard are both this exact shape.
  assert.ok(SERVER.includes("required: ['close_type']"), 'end_loop requires ONLY close_type');
});

test('each defect requires only a unit_id', () => {
  // A defect with no kind and no note is still a real report: it says "this set did
  // not hold up". Routing folds an unnamed kind to 'unspecified' rather than dropping
  // it. Requiring `kind` would make the least-articulate reports vanish.
  const idx = SERVER.indexOf('element_defects:');
  const block = SERVER.slice(idx, idx + 1400);
  assert.ok(/required: \['unit_id'\]/.test(block), 'only unit_id is required per defect');
});

test('the tool tells A3 to report, never to repair', () => {
  // The correctness rule, stated where the model will read it. A3 re-cutting its own
  // denominator mid-session changes what k/n means halfway through the session.
  const idx = SERVER.indexOf('element_defects:');
  const block = SERVER.slice(idx, idx + 1400);
  assert.ok(/do NOT try to fix the set yourself/i.test(block), 'the description must forbid self-repair');
});

// --- the wiring actually fires -------------------------------------------------------

test('the save runs on BOTH close paths, wherever world_state saves', () => {
  // world_state is the proven template for a project-scoped, fire-and-forget close
  // side effect, and there are two close paths. Wiring only one is the classic way a
  // close-path effect works in testing and silently misses half of production.
  const world = (SERVER.match(/saveWorldStateOnClose\(\);/g) || []).length;
  const defects = (SERVER.match(/saveElementDefectsOnClose\(\);/g) || []).length;
  assert.strictEqual(world, 2, 'the template still fires twice');
  assert.strictEqual(defects, world, 'element defects must fire on the same paths');
});

test('the save is fire-and-forget — never awaited on the close path', () => {
  // The learner is finishing a session. A diagnostic note must not be able to delay
  // or fail their close. Counter-example: `await saveElementDefectsOnClose()`.
  assert.ok(!/await\s+saveElementDefectsOnClose/.test(SERVER), 'must not be awaited');
  // Slice to the end of the function rather than a fixed character window — the
  // first version used 1800 chars and went red the moment the drain's .then() was
  // chained in, reporting a missing .catch that had simply moved.
  const block = fnBody('const saveElementDefectsOnClose');
  assert.ok(/\.catch\(/.test(block), 'the chain must still terminate in a catch');
});

test('the drain is chained onto the park, on the SAME fire-and-forget chain', () => {
  // #276 item 6's trigger. Draining at CLOSE rather than at the next session's start
  // is what lets it be free: the learner has finished, so nothing waits on the
  // scoped-recall call, and the corrected carve is in place before the next session
  // reads it. Session-start would have forced a choice between adding a model call to
  // the learner's wait and leaving the fix a session late.
  const block = fnBody('const saveElementDefectsOnClose');
  const parkAt = block.indexOf('appendPendingRecarveRequests');
  const drainAt = block.indexOf('drainPendingRecarves');
  assert.ok(parkAt > -1 && drainAt > -1, 'both steps present');
  assert.ok(parkAt < drainAt, 'park first, then drain what was parked');
  assert.ok(block.indexOf('.catch(') > drainAt, 'the catch still covers the drain');
});

test('defects are validated against the persisted carve before being parked', () => {
  // A stale A3 naming a unit that no longer exists would otherwise spend the
  // re-carve attempt cap on a node nobody can find, and come back unmet — noise that
  // reads like a source problem.
  const idx = SERVER.indexOf('const saveElementDefectsOnClose');
  const block = SERVER.slice(idx, idx + 1800);
  assert.ok(/getProjectDecomposition/.test(block), 'must read the real carve');
  assert.ok(/routeElementDefects/.test(block), 'must route rather than persist raw');
});

test('rejected and truncated defects are logged, not silently dropped', () => {
  const idx = SERVER.indexOf('const saveElementDefectsOnClose');
  const block = SERVER.slice(idx, idx + 1800);
  assert.ok(/rejected\.length/.test(block), 'rejections are surfaced');
  assert.ok(/truncated/.test(block), 'the cap is surfaced');
});

test('the save is skipped entirely when nothing was reported', () => {
  // The overwhelming majority of closes. Counter-example: reading the decomposition
  // on every close to discover there is nothing to do.
  const idx = SERVER.indexOf('const saveElementDefectsOnClose');
  const block = SERVER.slice(idx, idx + 900);
  assert.ok(/hasElementDefects/.test(block), 'the cheap guard must run first');
});

// --- the parking space --------------------------------------------------------------

test('pending requests merge by unit rather than accumulating duplicates', () => {
  // Two sessions reporting the same bad node are ONE request: the Decomposer re-cuts
  // a principle's whole element set, so a second ask spends the cap on identical work.
  const db = fs.readFileSync(path.join(ROOT, 'db.js'), 'utf8');
  const idx = db.indexOf('async function appendPendingRecarveRequests');
  const block = db.slice(idx, idx + 2200);
  assert.ok(/byUnit\.has\(r\.unitId\)/.test(block), 'must dedupe on unitId');
  assert.ok(/if \(!added\) return false/.test(block), 'must skip the write when nothing is new');
});

test('an existing request keeps its attempt count', () => {
  // The cap has to survive a fresh report, or a node that keeps failing gets an
  // unlimited retry budget one report at a time.
  const db = fs.readFileSync(path.join(ROOT, 'db.js'), 'utf8');
  const idx = db.indexOf('async function appendPendingRecarveRequests');
  const block = db.slice(idx, idx + 2200);
  assert.ok(/continue;/.test(block), 'an existing unit is left untouched');
});

test('migration 085 exists and is additive', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'migrations', '085_projects_pending_recarve.sql'), 'utf8',
  );
  assert.ok(/ADD COLUMN IF NOT EXISTS pending_recarve_requests/.test(sql));
  assert.ok(!/NOT NULL/.test(sql.split('COMMENT')[0]), 'the column must be nullable');
});
