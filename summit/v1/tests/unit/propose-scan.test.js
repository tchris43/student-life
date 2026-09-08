// #344 item 5 — `propose_scan`, the Probe-Architect's only output.
//
// WHAT IT IS. The professor never sees this JSON. He sees a rendered plan — "your
// probe touches X, Y, Z in that order (~15 min); out of budget: W; skipped: V (not
// yet taught — your call)" — confirms or corrects it, and confirming publishes.
// This object is what that display is built from and what `<scan_order>` later reads.
//
// WHY THE VALIDATORS ARE THE INTERESTING PART. Every failure here is silent and
// expensive: a scan referencing a unit the carve does not hold publishes a probe
// that opens on nothing; a node in the scan without a seed gives the Gap-Finder a
// principle it cannot ask about (#311, still open); a node appearing in neither the
// scan nor the drop lists is a principle that silently vanished from a professor's
// coverage without anyone deciding to drop it. None of these throw at publish time.
// They surface as a bad probe in front of a class.
//
// THE ONE THAT IS NOT AN OVERSIGHT: a scan is ordered TOPS FIRST, by leverage — the
// reverse of a project arc's build order. Scott says it explicitly: do NOT run the
// project arc validators (topological order, orphan-taught) on a scan. Reusing them
// here would reject every correct scan.
//
// Run: node --test tests/unit/propose-scan.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validateProposeScan, PROPOSE_SCAN_TOOL } = require('../../lib/propose-scan.js');

// A carve with four nodes, all fully formed.
const NODES = ['p1', 'p2', 'p3', 'p4'].map((id, i) => ({
  unit_id: id,
  label: 'Principle ' + id,
  depends_on: [],
  open_question: 'q' + i,
  scoring_n: 2,
  scoring_path: [{ step_key: 's', kind: 'derivable', prompt: 'p', canonical: 'c' }],
  seed: { problem: 'prob ' + id, answer: 'a', rubric: 'r', extensions: [] },
}));
const CARVE = () => ({ decomposition: NODES.map((n) => JSON.parse(JSON.stringify(n))) });

const PLAN = () => ({
  scope: 'Hash tables',
  probe_mode: 'gapfinder',
  depth_target: 'exam level',
  budget: { coverage: 'load_bearing', minutes_estimate: 15, principles_in_scan: 3 },
  scan: [
    { unit_id: 'p1', order: 1, leverage: 9, rationale: 'everything sits on it' },
    { unit_id: 'p2', order: 2, leverage: 6, rationale: 'load bearing' },
    { unit_id: 'p3', order: 3, leverage: 4, rationale: 'reachable' },
  ],
  recall_checks: [],
  out_of_budget_units: [{ unit_id: 'p4', reason: 'past 15 minutes' }],
  dropped_units: [],
  dropped_leaf_keys: [],
  completion: { model: 'single-scan', criteria: 'done when every unit in scan is marked' },
});

const ok = (plan, carve) => validateProposeScan(plan || PLAN(), carve || CARVE());

test('a well-formed plan validates', () => {
  const r = ok();
  assert.equal(r.valid, true, JSON.stringify(r.errors));
  assert.deepEqual(r.errors, []);
});

// ── references ───────────────────────────────────────────────────────

test('a scan naming a unit the carve does not hold is rejected', () => {
  const p = PLAN();
  p.scan[1].unit_id = 'ghost';
  const r = ok(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /ghost/.test(e)), r.errors.join('; '));
});

test('a node in the scan missing its seed is rejected', () => {
  // The Gap-Finder can only ask about a principle that has a seed problem — the
  // open half of #311. Publishing a scan over a seedless node bakes that gap in.
  const c = CARVE();
  delete c.decomposition[0].seed;
  const r = ok(null, c);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /seed/.test(e) && /p1/.test(e)), r.errors.join('; '));
});

test('a node in the scan missing its open_question is rejected', () => {
  const c = CARVE();
  delete c.decomposition[1].open_question;
  assert.equal(ok(null, c).valid, false);
});

test('a node in the scan missing scoring_n is rejected', () => {
  // A missing count makes k/n read NaN downstream — Scott's #300 ruling keeps the
  // hard reject for absence (and only downgrades a MISMATCH to a warning).
  const c = CARVE();
  delete c.decomposition[2].scoring_n;
  assert.equal(ok(null, c).valid, false);
});

test('a node OUT of the scan may be incomplete without failing the plan', () => {
  // p4 is out of budget. It is never posed, so its seed is irrelevant — requiring
  // one would reject a correct plan over a node nobody will ever see.
  const c = CARVE();
  delete c.decomposition[3].seed;
  delete c.decomposition[3].open_question;
  assert.equal(ok(null, c).valid, true);
});

// ── ordering and size ────────────────────────────────────────────────

test('scan must be ordered by leverage, descending', () => {
  const p = PLAN();
  p.scan[0].leverage = 1;
  const r = ok(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /leverage/.test(e)));
});

test('order must run contiguously from 1', () => {
  const p = PLAN();
  p.scan[2].order = 5;
  assert.equal(ok(p).valid, false);
});

test('a scan shorter than 3 is rejected when the carve has more nodes', () => {
  const p = PLAN();
  p.scan = p.scan.slice(0, 2);
  p.budget.principles_in_scan = 2;
  p.out_of_budget_units = [{ unit_id: 'p3', reason: 'x' }, { unit_id: 'p4', reason: 'y' }];
  const r = ok(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /at least 3/.test(e)));
});

test('a 2-node carve may have a 2-node scan', () => {
  // The floor is "3, or all of them when there are fewer" — a two-principle lecture
  // is a real material, not a malformed plan.
  const carve = { decomposition: [NODES[0], NODES[1]].map((n) => JSON.parse(JSON.stringify(n))) };
  const p = PLAN();
  p.scan = p.scan.slice(0, 2);
  p.budget.principles_in_scan = 2;
  p.out_of_budget_units = [];
  assert.equal(ok(p, carve).valid, true);
});

test('principles_in_scan must equal scan.length', () => {
  // These two disagreeing means the number the professor was SHOWN is not the number
  // he confirmed — the display is built from the budget, the probe runs off the scan.
  const p = PLAN();
  p.budget.principles_in_scan = 5;
  const r = ok(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /principles_in_scan/.test(e)));
});

// ── partition ────────────────────────────────────────────────────────

test('every node must appear exactly once across scan, out-of-budget and dropped', () => {
  const p = PLAN();
  p.out_of_budget_units = [];      // p4 now appears nowhere
  const r = ok(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /p4/.test(e)), r.errors.join('; '));
});

test('a node appearing twice is rejected', () => {
  const p = PLAN();
  p.dropped_units = [{ unit_id: 'p1', reason: 'also dropped?' }];
  const r = ok(p);
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => /p1/.test(e)));
});

// ── mode-conditional fields ──────────────────────────────────────────

test('assessment_mirror is required for pretest and forbidden otherwise', () => {
  const a = PLAN(); a.probe_mode = 'pretest';
  assert.equal(ok(a).valid, false, 'pretest without a mirror must fail');
  a.assessment_mirror = { format: 'short answer', register: 'exam', length: '50 min' };
  assert.equal(ok(a).valid, true);

  const b = PLAN(); b.assessment_mirror = { format: 'x', register: 'y', length: 'z' };
  assert.equal(ok(b).valid, false, 'a gapfinder carrying a mirror must fail');
});

test('mandate_unit_ids is required for prober, and must be inside the scan', () => {
  const a = PLAN(); a.probe_mode = 'prober';
  assert.equal(ok(a).valid, false, 'prober with no mandate must fail');
  a.mandate_unit_ids = ['p1'];
  assert.equal(ok(a).valid, true);
  a.mandate_unit_ids = ['p4'];   // out of budget, so it can never be posed
  assert.equal(ok(a).valid, false, 'a mandate outside the scan is unreachable');
});

test('an unknown probe_mode is rejected', () => {
  const p = PLAN(); p.probe_mode = 'freeform';
  assert.equal(ok(p).valid, false);
});

// ── the project-arc fields that must never appear ────────────────────

test('project-arc fields are rejected outright', () => {
  // A scan is not an arc. These fields appearing means the Architect ran in the
  // wrong mode, and accepting them would publish a curriculum as a probe.
  for (const key of ['spine', 'mastery_archetype', 'episode', 'session_length_target_minutes']) {
    const p = PLAN();
    p[key] = 'anything';
    const r = ok(p);
    assert.equal(r.valid, false, `${key} must be rejected`);
    assert.ok(r.errors.some((e) => e.includes(key)));
  }
});

test('a tops-first scan is NOT rejected for violating build order', () => {
  // The counter-example that makes this test worth having: run the project arc's
  // topological validator here and every correct scan fails, because a scan is
  // deliberately the reverse of build order. p1 depends on p2 and still leads.
  const c = CARVE();
  c.decomposition[0].depends_on = ['p2'];
  assert.equal(ok(null, c).valid, true);
});

// ── the tool schema ──────────────────────────────────────────────────

test('the tool schema names the fields the validators check', () => {
  const props = PROPOSE_SCAN_TOOL.input_schema.properties;
  for (const k of ['probe_mode', 'budget', 'scan', 'out_of_budget_units', 'dropped_units', 'completion']) {
    assert.ok(props[k], `missing ${k}`);
  }
  assert.deepEqual(PROPOSE_SCAN_TOOL.input_schema.properties.probe_mode.enum,
    ['gapfinder', 'pretest', 'prober']);
});

test('the validator never throws on garbage', () => {
  // It runs on every Architect pass, on model output. A throw is a dead design
  // session for the professor; an invalid verdict is a re-prompt.
  for (const bad of [null, undefined, {}, 'nope', { scan: 'no' }]) {
    const r = validateProposeScan(bad, CARVE());
    assert.equal(r.valid, false);
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  }
});
