// Tests for lib/element-defect-routing.js — mis-cut element sets go upstream (#276 item 6).
//
// The rule this defends is a correctness rule, not a preference: a defect is
// REPORTED and never repaired in place. A3 patching its own denominator mid-session
// would change what k/n means halfway through, and Agent 4 would score the back half
// of a session against a different element set than the front half.
'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  routeElementDefects, hasElementDefects, normalizeKind, MAX_DEFECTS_PER_CLOSE,
} = require('../../lib/element-defect-routing.js');

const DECOMP = [
  { unit_id: 'u1', label: 'reversal of reputation' },
  { unit_id: 'u2', label: 'the trust question' },
  { unit_id: 'u3', label: 'the sign' },
  { unit_id: 'u4', label: 'a fourth' },
];

// --- the happy path ---------------------------------------------------------------

test('a defect becomes a re-carve request in scoped-recarve\'s own shape', () => {
  // Routing is a HANDOFF, not a translation: lib/scoped-recarve.js already takes
  // {missing, why}, caps attempts, and refuses to fabricate. Counter-example:
  // inventing a second request dialect here, which would need its own cap and its
  // own out-of-scope handling.
  const r = routeElementDefects(
    [{ unit_id: 'u1', kind: 'element_missing', note: 'they had to derive the middle step themselves' }],
    DECOMP,
  );
  assert.strictEqual(r.requests.length, 1);
  const req = r.requests[0];
  assert.strictEqual(req.unitId, 'u1');
  assert.strictEqual(req.kind, 'element_missing');
  assert.ok(typeof req.missing === 'string' && req.missing.length > 0);
  assert.ok(typeof req.why === 'string' && req.why.length > 0);
});

test('the request names the principle by LABEL, not by id', () => {
  // The Decomposer goes looking for this in the source material, where a unit_id
  // means nothing. Counter-example: interpolating unit_id into `missing`.
  const r = routeElementDefects([{ unit_id: 'u1', kind: 'boundary_miscut' }], DECOMP);
  assert.ok(r.requests[0].missing.includes('reversal of reputation'));
  assert.ok(!r.requests[0].missing.includes('u1'));
});

test('a unit with no label falls back to its id rather than saying "undefined"', () => {
  const r = routeElementDefects([{ unit_id: 'x1', kind: 'boundary_miscut' }], [{ unit_id: 'x1' }]);
  assert.ok(r.requests[0].missing.includes('x1'));
  assert.ok(!/undefined|null/.test(r.requests[0].missing));
});

// --- validation: nothing is silently dropped ----------------------------------------

test('a defect naming a unit that does not exist is REJECTED, not routed', () => {
  // Routing it would send the Decomposer looking for a node it cannot find, burn a
  // re-carve attempt against the cap, and come back unmet — noise that reads like a
  // source problem. It usually means A3 is reasoning about a stale or renamed carve.
  const r = routeElementDefects([{ unit_id: 'u_GONE', kind: 'element_missing' }], DECOMP);
  assert.strictEqual(r.requests.length, 0);
  assert.deepStrictEqual(r.rejected.map((x) => x.reason), ['unknown_unit']);
});

test('every rejection is surfaced with its reason', () => {
  // Counter-example: filtering invalid defects out silently, which makes a
  // misbehaving A3 look like a quiet session.
  const r = routeElementDefects([null, 'nope', {}, { unit_id: '   ' }], DECOMP);
  assert.strictEqual(r.requests.length, 0);
  assert.deepStrictEqual(
    r.rejected.map((x) => x.reason),
    ['malformed', 'malformed', 'no_unit_id', 'no_unit_id'],
  );
});

test('two defects on the SAME principle become one request', () => {
  // The Decomposer re-cuts a principle's whole element set, so asking twice spends
  // the cap on the same work. The second is rejected visibly, not merged away.
  const r = routeElementDefects([
    { unit_id: 'u1', kind: 'boundary_miscut' },
    { unit_id: 'u1', kind: 'element_missing' },
  ], DECOMP);
  assert.strictEqual(r.requests.length, 1);
  assert.deepStrictEqual(r.rejected.map((x) => x.reason), ['duplicate_unit']);
});

// --- the cap ------------------------------------------------------------------------

test('a close reporting too many defects is truncated, and says so', () => {
  // A session reporting a dozen defects is describing a bad carve, not a dozen
  // problems; re-carving twelve nodes off one session's evidence churns a good set.
  // Counter-example: routing all of them, or dropping the excess without a count.
  const many = DECOMP.map((u) => ({ unit_id: u.unit_id, kind: 'boundary_miscut' }));
  const r = routeElementDefects(many, DECOMP);
  assert.strictEqual(r.requests.length, MAX_DEFECTS_PER_CLOSE);
  assert.strictEqual(r.truncated, many.length - MAX_DEFECTS_PER_CLOSE);
});

// --- the vocabulary -------------------------------------------------------------------

test('Scott\'s three defect kinds are recognized', () => {
  for (const k of ['boundary_miscut', 'element_missing', 'element_falsely_split']) {
    assert.strictEqual(normalizeKind(k), k);
  }
});

test('kind spelling is tolerated the way a prompt would write it', () => {
  assert.strictEqual(normalizeKind('Boundary Miscut'), 'boundary_miscut');
  assert.strictEqual(normalizeKind('element-missing'), 'element_missing');
  assert.strictEqual(normalizeKind('  ELEMENT_FALSELY_SPLIT  '), 'element_falsely_split');
});

test('an unrecognized kind is kept as unspecified, never dropped', () => {
  // A defect nobody has a word for yet is still a defect. Dropping it would make the
  // vocabulary look complete when it is not — and the vocabulary is Scott's to grow.
  const r = routeElementDefects([{ unit_id: 'u1', kind: 'something_new' }], DECOMP);
  assert.strictEqual(r.requests.length, 1);
  assert.strictEqual(r.requests[0].kind, 'unspecified');
});

test('an unspecified defect does not invent a diagnosis for the Decomposer to act on', () => {
  // It must say "the specific defect was not named" rather than guessing a shape,
  // because the Decomposer will try to act on whatever it is told.
  const r = routeElementDefects([{ unit_id: 'u1', kind: 'mystery' }], DECOMP);
  assert.ok(/not named/.test(r.requests[0].missing), r.requests[0].missing);
});

// --- the cheap guard --------------------------------------------------------------------

test('hasElementDefects is false for the overwhelming majority of closes', () => {
  for (const empty of [undefined, null, [], [null], 'nope', {}]) {
    assert.strictEqual(hasElementDefects(empty), false, JSON.stringify(empty));
  }
  assert.strictEqual(hasElementDefects([{ unit_id: 'u1' }]), true);
});

// --- purity ---------------------------------------------------------------------------

test('routing never mutates the close payload or the decomposition', () => {
  // It runs on the close path, where the same objects are about to be persisted.
  const defects = [{ unit_id: 'u1', kind: 'boundary_miscut', note: 'n' }];
  const beforeD = JSON.stringify(defects);
  const beforeC = JSON.stringify(DECOMP);
  routeElementDefects(defects, DECOMP);
  assert.strictEqual(JSON.stringify(defects), beforeD);
  assert.strictEqual(JSON.stringify(DECOMP), beforeC);
});

test('a missing decomposition rejects everything rather than routing blind', () => {
  // Fail-CLOSED here, deliberately opposite to leaf triage's fail-open. There, the
  // cost of a wrong call was a surplus drill card; here it is asking the Decomposer
  // to re-carve a node that may not exist, against the attempt cap. Nothing is lost
  // by declining — the defect is still in the close, and A3 will surface it again
  // next session if the set is still wrong.
  const r = routeElementDefects([{ unit_id: 'u1', kind: 'element_missing' }], null);
  assert.strictEqual(r.requests.length, 0);
  assert.strictEqual(r.rejected[0].reason, 'unknown_unit');
});
