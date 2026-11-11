// @covers L35
// Every student who starts a course project re-carves the professor's material from
// scratch: getOrCreateStudentCopy copies the template's text and gameplan but not its
// carve, so the copy reads as "has source, never decomposed" and the session-start gate
// kicks a fresh decompose job (prod 2026-11-11: copy bb439ba2 went to running, and came
// back with 9 links where the template has 7). Students should reuse the template's
// carve. Test name is Taylor's.
//
// "No decompose job runs" is pinned at the deciding point: the gate kicks a job only when
// decomposeRunner.deriveDecomposeState says the project is not 'ready' (server.js, the
// DECOMPOSE GATE block). A copy that derives 'ready' never reaches the kick.
//
// Counter-examples:
//   - drop master_decomposition / _links / _decomposed_source from the insert → red.
//   - copy the outputs but not decompose_status → the copy derives 'not_started' → red.
//   - stamp 'ready' on a copy of a template whose carve is NOT ready → the second test
//     goes red (that copy would skip its carve and have no decomposition at all).
//
// Run: node --test tests/verify/course-copy-recarves.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../../db.js');
const { deriveDecomposeState } = require('../../lib/decompose-runner.js');

const DECOMPOSITION = [{ unit_id: 'tree_structure', leaves: [{ leaf_key: 'tree_structure_l1', label: 'a branch is a tree' }] }];
const LINKS = [{ from_unit_id: 'tree_structure', to_unit_id: 'tree_gather', statement: 'Because a branch is a whole tree…' }];
const PROSE = 'Trees. A tree has a label and a list of branches, each itself a tree.';

function fakeClient(template, sourceFiles) {
  const inserts = [];
  function from(table) {
    const ctx = { table, op: 'select', args: null, filters: [] };
    const resolve = () => {
      if (table === 'projects' && ctx.op === 'insert') { inserts.push(ctx.args); return { data: { id: 'copy1' }, error: null }; }
      if (table === 'projects' && ctx.op === 'select') {
        const isTemplateLoad = ctx.filters.some((f) => f[0] === 'is_template' && f[1] === true);
        return { data: isTemplateLoad ? template : null, error: null };
      }
      if (table === 'project_source_files' && ctx.op === 'select') return { data: sourceFiles, error: null };
      return { data: null, error: null };
    };
    const b = {
      select() { if (ctx.op !== 'insert') ctx.op = 'select'; return b; },
      insert(args) { ctx.op = 'insert'; ctx.args = args; return b; },
      delete() { ctx.op = 'delete'; return b; },
      eq(col, val) { ctx.filters.push([col, val]); return b; },
      in() { return b; },
      single() { return Promise.resolve(resolve()); },
      maybeSingle() { return Promise.resolve(resolve()); },
      then(f, r) { return Promise.resolve(resolve()).then(f, r); },
    };
    return b;
  }
  return { client: { from }, inserts };
}

const TEMPLATE_BASE = {
  id: 'tpl-trees', name: 'Trees', scope_description: null, item_type: 'project', master_gameplan: null,
  course_id: 'course-1', is_template: true, probe_opt_in: false, probe_material_id: null,
};
const SOURCE = [{ filename: 'trees.md', mime_type: 'text/markdown', parsed_text: PROSE }];

// The copy row as the session-start gate reads it (db.getProject → server.js startRow).
function gateState(copy) {
  return deriveDecomposeState(
    { status: copy.decompose_status, reason: copy.decompose_reason, attempts: copy.decompose_attempts, updatedAt: copy.decompose_updated_at },
    { hasSource: true, hasMasterGameplan: !!copy.master_gameplan },
  ).state;
}

test.afterEach(() => db.__setMockClient(null));

test('given a course template whose decompose is ready, when a student starts it, then their copy has the template\'s master_decomposition, links and decomposed source, decompose_status is ready, and no decompose job runs', async () => {
  const template = { ...TEMPLATE_BASE, decompose_status: 'ready', master_decomposition: DECOMPOSITION,
    master_decomposition_links: LINKS, master_decomposed_source: PROSE };
  const { client, inserts } = fakeClient(template, SOURCE);
  db.__setMockClient(client);

  const r = await db.getOrCreateStudentCopy({ userId: 'stu1', templateProjectId: 'tpl-trees' });
  assert.deepEqual(r, { copyId: 'copy1', created: true });
  const copy = inserts[0];
  assert.deepEqual(copy.master_decomposition, DECOMPOSITION);
  assert.deepEqual(copy.master_decomposition_links, LINKS);
  assert.equal(copy.master_decomposed_source, PROSE);
  assert.equal(copy.decompose_status, 'ready');
  assert.equal(gateState(copy), 'ready', 'the session-start gate would kick a decompose job for this copy');
});

test('given a course template whose decompose is NOT ready, when a student starts it, then the copy does not claim a carve it does not have', async () => {
  const template = { ...TEMPLATE_BASE, decompose_status: 'running', master_decomposition: null,
    master_decomposition_links: null, master_decomposed_source: null };
  const { client, inserts } = fakeClient(template, SOURCE);
  db.__setMockClient(client);

  await db.getOrCreateStudentCopy({ userId: 'stu1', templateProjectId: 'tpl-trees' });
  const copy = inserts[0];
  assert.notEqual(copy.decompose_status, 'ready');
  assert.equal(copy.master_decomposition ?? null, null);
  assert.notEqual(gateState(copy), 'ready', 'a copy with no carve must still get one');
});
