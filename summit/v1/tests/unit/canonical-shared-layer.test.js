// Contract tests for the SHARED canonical layer — shared-todo #128, migration 089.
//
// WHAT THIS PINS. The professor's carving is authored ONCE into canonical_nodes
// and every enrolled student's fluency_nodes row points at that master, so one
// correction reaches the whole class. Three invariants carry that, and each one
// fails silently if it regresses — no crash, no failing drill, just a cohort
// quietly out of sync with its professor:
//
//   1. A course item's word bank is keyed on the TEMPLATE project, not the
//      course. Two items in one course both emit unit_ids like 'p1'.
//   2. A STUDENT copy links to the master and never writes it. A student's
//      approve rewriting the shared bank would edit all thirty learners.
//   3. A correction patches only canonical columns. Per-learner state
//      (is_thin, ignored, sharpen_due) must never be fanned across a cohort.
//
// Own tiny mock client, matching the house pattern in fluency-word-bank-db.test.js
// (the shared projects mock has no .upsert()). Injected via db.__setMockClient.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');

// Mock that answers the three query shapes this path uses: the projects lookup
// (select→eq→maybeSingle), the canonical_nodes upsert/select, and the
// fluency_nodes upsert. Records every call so assertions can read the payloads.
function makeClient({ project = null, canonical = [], fluencyUpdated = [] } = {}) {
  const calls = [];
  const client = {
    from(table) {
      const ctx = { table, op: null, rows: null, opts: null, filters: {} };
      calls.push(ctx);
      const builder = {
        select() { return builder; },
        eq(col, val) { ctx.filters[col] = val; return builder; },
        upsert(rows, opts) { ctx.op = 'upsert'; ctx.rows = rows; ctx.opts = opts; return builder; },
        update(row) { ctx.op = 'update'; ctx.rows = row; return builder; },
        maybeSingle() {
          if (table === 'projects') return Promise.resolve({ data: project, error: null });
          if (table === 'canonical_nodes') return Promise.resolve({ data: { id: 'cn-1' }, error: null });
          return Promise.resolve({ data: null, error: null });
        },
        then(f, r) {
          const data = table === 'canonical_nodes' ? canonical
            : (table === 'fluency_nodes' && ctx.op === 'update' ? fluencyUpdated : null);
          return Promise.resolve({ data, error: null }).then(f, r);
        },
      };
      return builder;
    },
    async rpc() { return { data: null, error: null }; },
  };
  return { client, calls };
}

test.afterEach(() => db.__setMockClient(null));

const DECOMP = [{
  unit_id: 'p1',
  label: 'Reversal of reputation',
  canonical_branch: { label: 'Reversal of reputation', canonical_text: 'reversal of reputation' },
  leaves: [{ leaf_key: 'p1.l1', label: 'liberal', canonical_text: 'confident / secure' }],
}];

// --- 1. the professor's item authors the master, keyed on the template ---------
// CE: fails if the canonical upsert keys on course_id — two items in one course
// both carve a 'p1' and would collide into one row, merging unrelated carvings.
test("a course TEMPLATE authors canonical_nodes keyed on (template_project_id, node_key)", async () => {
  const { client, calls } = makeClient({
    project: { id: 'tpl-1', is_template: true, template_project_id: null, course_id: 'course-9' },
    canonical: [{ id: 'cn-p1', node_key: 'p1' }, { id: 'cn-l1', node_key: 'p1.l1' }],
  });
  db.__setMockClient(client);

  await db.writeCanonicalFluencyNodes({
    userId: 'prof', scopeId: 'tpl-1', projectId: 'tpl-1', decomposition: DECOMP,
  });

  const canon = calls.find((c) => c.table === 'canonical_nodes' && c.op === 'upsert');
  assert.ok(canon, 'the template must WRITE the shared master');
  assert.deepEqual(canon.opts, { onConflict: 'template_project_id,node_key' });
  assert.equal(canon.rows[0].template_project_id, 'tpl-1');
  assert.equal(canon.rows[0].course_id, 'course-9', 'course rides along, denormalized');

  // and the learner rows link to it
  const nodes = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'upsert');
  assert.equal(nodes.rows.find((r) => r.node_key === 'p1').canonical_node_id, 'cn-p1');
  assert.equal(nodes.rows.find((r) => r.node_key === 'p1.l1').canonical_node_id, 'cn-l1');
});

// --- 2. a student copy links but NEVER writes ---------------------------------
// CE: fails if the student branch upserts canonical_nodes — one student's approve
// would then rewrite the word bank for every other student on the item.
test('a STUDENT copy links to the master and never writes it', async () => {
  const { client, calls } = makeClient({
    project: { id: 'stu-1', is_template: false, template_project_id: 'tpl-1', course_id: 'course-9' },
    canonical: [{ id: 'cn-p1', node_key: 'p1' }, { id: 'cn-l1', node_key: 'p1.l1' }],
  });
  db.__setMockClient(client);

  await db.writeCanonicalFluencyNodes({
    userId: 'student', scopeId: 'stu-1', projectId: 'stu-1', decomposition: DECOMP,
  });

  const wrote = calls.find((c) => c.table === 'canonical_nodes' && c.op === 'upsert');
  assert.equal(wrote, undefined, 'a student must NEVER write the shared word bank');

  const read = calls.find((c) => c.table === 'canonical_nodes' && c.op === null);
  assert.equal(read.filters.template_project_id, 'tpl-1', 'reads the item it was copied from');

  const nodes = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'upsert');
  assert.equal(nodes.rows.find((r) => r.node_key === 'p1').canonical_node_id, 'cn-p1');
});

// --- 3. a personal project is untouched by any of this ------------------------
// CE: fails if the shared layer engages for a non-course project — that is every
// project in production today, so this is the "changes nothing" guarantee.
test('a PERSONAL project writes no canonical_nodes and stays self-owned', async () => {
  const { client, calls } = makeClient({
    project: { id: 'proj1', is_template: false, template_project_id: null, course_id: null },
  });
  db.__setMockClient(client);

  const res = await db.writeCanonicalFluencyNodes({
    userId: 'u1', scopeId: 'proj1', projectId: 'proj1', decomposition: DECOMP,
  });

  assert.equal(res.written, 2);
  assert.equal(calls.some((c) => c.table === 'canonical_nodes'), false, 'no shared layer at all');
  const nodes = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'upsert');
  for (const r of nodes.rows) assert.equal(r.canonical_node_id, undefined);
});

// --- 4. the shared layer failing must not cost the learner their word bank ----
// CE: fails if resolveCanonicalOwner lets a throw escape — a projects-read blip
// would then abort the fluency_nodes write entirely, which is strictly worse than
// the duplication this whole feature exists to remove.
test('a broken projects read degrades to pre-089 behavior, not a lost word bank', async () => {
  const broken = {
    from(table) {
      if (table === 'projects') return { select() { throw new Error('no such query shape'); } };
      const ctx = { table, rows: null };
      const b = {
        upsert(rows) { ctx.rows = rows; broken.captured = ctx; return b; },
        select() { return b; },
        then(f, r) { return Promise.resolve({ data: null, error: null }).then(f, r); },
      };
      return b;
    },
    async rpc() { return { data: null, error: null }; },
  };
  db.__setMockClient(broken);

  const res = await db.writeCanonicalFluencyNodes({
    userId: 'u1', scopeId: 'proj1', projectId: 'proj1', decomposition: DECOMP,
  });
  assert.equal(res.written, 2, 'the learner still gets their nodes');
});

// --- 5. a correction fans out, and only over canonical columns ----------------
// CE: fails if propagateCanonicalCorrection passes the patch through unfiltered —
// a professor's wording fix could then carry `ignored: true` or `is_thin` and
// reset drill state for an entire cohort in one statement.
test('a correction patches the master + every learner, canonical columns ONLY', async () => {
  const { client, calls } = makeClient({
    fluencyUpdated: [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }],
  });
  db.__setMockClient(client);

  const res = await db.propagateCanonicalCorrection({
    templateProjectId: 'tpl-1',
    nodeKey: 'p1.l1',
    patch: { canonical_text: 'secure / unafraid', ignored: true, is_thin: true },
  });

  assert.deepEqual(res, { updated: true, learners: 3 });

  const fan = calls.find((c) => c.table === 'fluency_nodes' && c.op === 'update');
  assert.equal(fan.rows.canonical_text, 'secure / unafraid');
  assert.equal('ignored' in fan.rows, false, 'per-learner state must not ride along');
  assert.equal('is_thin' in fan.rows, false, 'per-learner state must not ride along');
  assert.equal(fan.filters.canonical_node_id, 'cn-1', 'fans out by the master link');
});

// CE: fails if the allowlist ever grows to include a per-learner column — the
// filter in test 5 would keep passing while quietly letting that column through.
test('CANONICAL_COLUMNS holds the professor-owned columns and no learner state', async () => {
  assert.deepEqual(db.CANONICAL_COLUMNS, [
    'parent_node_key', 'type', 'label', 'canonical_text',
    'canonical_reasoning', 'material_type', 'kind', 'is_input',
  ]);
  for (const learnerOwned of ['is_thin', 'is_partial', 'sharpen_due', 'ignored', 'is_canonical']) {
    assert.equal(db.CANONICAL_COLUMNS.includes(learnerOwned), false, `${learnerOwned} is the learner's`);
  }
});

// CE: fails if a patch naming no canonical column silently no-ops instead of
// throwing — a caller with a typo'd field would report success having changed
// nothing, and the professor would believe the correction landed.
test('a patch naming no canonical column throws rather than no-opping', async () => {
  const { client } = makeClient();
  db.__setMockClient(client);
  await assert.rejects(
    () => db.propagateCanonicalCorrection({
      templateProjectId: 'tpl-1', nodeKey: 'p1', patch: { ignored: true },
    }),
    /names no canonical column/,
  );
});
