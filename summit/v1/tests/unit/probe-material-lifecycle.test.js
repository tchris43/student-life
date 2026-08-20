// CONTRACT TEST — the probe_materials status lifecycle.
//
// Migration 090 added a status the lifecycle did not have: 'awaiting_text', a
// scanned upload that has been read but is NOT carving, parked until the
// professor accepts the text. Adding a value to a status enum is exactly the
// kind of change that breaks consumers nobody re-greps, so this file pins the
// invariants the existing readers of payload_status rely on.
//
// The blast-radius pass (2026-08-20) found four consumers of the status; each
// assumption it surfaced is one assertion here.
//
// FOUR INVARIANTS PINNED:
//
//   1. A PARKED MATERIAL IS NEVER ENTERABLE BY A LEARNER. The entry gate filters
//      payload_status='published'. A material sitting at 'awaiting_text' holds
//      raw OCR output nobody has checked — a learner reaching it would be probed
//      on possibly-garbled text.
//      Counter-example: widen that filter to .in([...]) including anything else
//      and this fails.
//
//   2. THE STRANDED SWEEP NEVER TOUCHES A PARKED MATERIAL. sweepStrandedDecomposes
//      flips long-running 'decomposing' rows to 'failed'. A professor reading a
//      chapter takes longer than any decompose, so a sweep that caught
//      'awaiting_text' would delete his half-corrected text out from under him —
//      violating the spec's "nothing expires it out from under him".
//      Counter-example: drop the .eq('payload_status','decomposing') filter and
//      this fails.
//
//   3. ACCEPT IS STATUS-GUARDED, SO A DOUBLE-CLICK STARTS ONE CARVE. The guard is
//      what makes the second click a no-op instead of a second Decomposer run
//      over the same material.
//      Counter-example: remove .eq('payload_status','awaiting_text') from
//      acceptProbeMaterialText and this fails.
//
//   4. SAVING CORRECTIONS IS STATUS-GUARDED TOO. A debounced save that lands
//      after the professor accepted must not rewrite the source under a running
//      carve.
//      Counter-example: drop the guard from saveProbeMaterialSourceText and this
//      fails.
//
// Spec: notes/specs/scanned_source_ocr_spec.md
// Run: node --test tests/unit/probe-material-lifecycle.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../../db.js');

// Minimal fake Supabase client. Records the filters and the update payload, and
// resolves the terminal call to a configurable result. `rows` is what a
// select-returning update resolves to — [] means "matched nothing", which is how
// a status guard reports that it did not win.
function makeFake({ rows = [], single = null } = {}) {
  const chain = {
    payload: null,
    filters: {},
    updateCalled: false,
    from() { return chain; },
    update(p) { chain.updateCalled = true; chain.payload = p; return chain; },
    eq(k, v) { chain.filters[k] = v; return chain; },
    lt(k, v) { chain.filters['lt:' + k] = v; return chain; },
    select() { return chain; },
    async maybeSingle() { return { data: single, error: null }; },
    then(resolve) { return Promise.resolve({ data: rows, error: null }).then(resolve); },
  };
  return chain;
}

test.afterEach(() => { db.__setMockClient(null); });

// =====================================================================
// 1. The entry gate
// =====================================================================

test('the learner entry gate filters on published — a parked material is unreachable', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../db.js'), 'utf-8');
  // The gate is a literal equality on 'published'. Pinning the source shape is
  // deliberate: the risk here is a future edit WIDENING the filter, and no
  // amount of mocking catches a widening you did not think to mock.
  assert.match(
    source,
    /\.eq\('payload_status',\s*'published'\)/,
    'the entry gate must stay an equality on published',
  );
  assert.ok(
    !/payload_status['"]?\s*\)?\s*\.in\(/.test(source),
    'no consumer should widen the entry gate to a set of statuses',
  );
});

// =====================================================================
// 2. The stranded sweep
// =====================================================================

test('sweepStrandedDecomposes only ever targets decomposing', async () => {
  const fake = makeFake();
  db.__setMockClient(fake);
  await db.sweepStrandedDecomposes(60_000);
  assert.equal(fake.filters.payload_status, 'decomposing',
    'the sweep must scope to decomposing — a parked material must survive it');
  assert.deepEqual(fake.payload, { payload_status: 'failed' });
});

// =====================================================================
// 3. Accept is status-guarded
// =====================================================================

test('acceptProbeMaterialText guards on awaiting_text and returns the stored text', async () => {
  const fake = makeFake({ rows: [{ material_id: 'm-1', source_text: 'the corrected chapter' }] });
  db.__setMockClient(fake);
  const text = await db.acceptProbeMaterialText('m-1', 'prof-1');
  assert.equal(text, 'the corrected chapter');
  assert.equal(fake.filters.payload_status, 'awaiting_text', 'must be status-guarded');
  assert.equal(fake.filters.owner_user_id, 'prof-1', 'must be owner-scoped');
  assert.deepEqual(fake.payload, { payload_status: 'decomposing' });
});

test('acceptProbeMaterialText returns null when it did not win — the second click starts no carve', async () => {
  const fake = makeFake({ rows: [] });   // guard matched nothing
  db.__setMockClient(fake);
  const text = await db.acceptProbeMaterialText('m-1', 'prof-1');
  assert.equal(text, null, 'a losing accept must be distinguishable from an accepted empty string');
});

test('acceptProbeMaterialText carves the STORED text, never a caller-supplied one', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf-8');
  const at = source.indexOf("accept-text', async (req, res)");
  assert.ok(at > -1, 'accept-text endpoint should exist');
  const body = source.slice(at, at + 2400);
  assert.match(body, /runDecomposeJob\(materialId, req\.user_id, accepted,/,
    'the carve must run on the text the accepting update returned');
  assert.ok(!/runDecomposeJob\([^)]*req\.body/.test(body),
    'the browser must not be able to hand the carve a different source');
});

// =====================================================================
// 4. Saving corrections is status-guarded
// =====================================================================

test('saveProbeMaterialSourceText is owner-scoped and status-guarded', async () => {
  const fake = makeFake({ rows: [{ material_id: 'm-1' }] });
  db.__setMockClient(fake);
  const ok = await db.saveProbeMaterialSourceText('m-1', 'prof-1', 'edited');
  assert.equal(ok, true);
  assert.equal(fake.filters.payload_status, 'awaiting_text');
  assert.equal(fake.filters.owner_user_id, 'prof-1');
  assert.deepEqual(fake.payload, { source_text: 'edited' });
});

test('saveProbeMaterialSourceText reports false when the material has moved on', async () => {
  const fake = makeFake({ rows: [] });
  db.__setMockClient(fake);
  assert.equal(await db.saveProbeMaterialSourceText('m-1', 'prof-1', 'late edit'), false);
});

test('recordProbeMaterialOcrRetry writes text and the attempt count in ONE statement', async () => {
  // Two statements would let a crash between them hand out a free retry.
  const fake = makeFake({ rows: [{ material_id: 'm-1' }] });
  db.__setMockClient(fake);
  await db.recordProbeMaterialOcrRetry('m-1', 'prof-1', 'second read', 2);
  assert.deepEqual(fake.payload, { source_text: 'second read', ocr_attempts: 2 });
  assert.equal(fake.filters.payload_status, 'awaiting_text');
});

// =====================================================================
// The professor's list must be able to name every status
// =====================================================================

test('every status the DB can hold has a label in the instructor list', () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../../migrations/090_scanned_source_ocr.sql'), 'utf-8');
  const check = migration.match(/payload_status IN \(([^)]+)\)/);
  assert.ok(check, 'migration 090 should define the status CHECK');
  const statuses = check[1].split(',').map((s) => s.trim().replace(/'/g, ''));

  const html = fs.readFileSync(
    path.join(__dirname, '../../public/professor.html'), 'utf-8');
  const labels = html.match(/const STATUS_LABEL = \{([^}]+)\}/);
  assert.ok(labels, 'professor.html should define STATUS_LABEL');

  for (const status of statuses) {
    assert.ok(
      labels[1].includes(status + ':'),
      `STATUS_LABEL is missing '${status}' — the list would render the raw status string`,
    );
  }
});

test('a parked material offers the professor a way back to the review screen', () => {
  const html = fs.readFileSync(
    path.join(__dirname, '../../public/professor.html'), 'utf-8');
  assert.match(html, /awaiting_text[\s\S]{0,400}probe-text-review\.html/,
    'without this link, a professor who closed the tab could never reach his own parked text');
});
