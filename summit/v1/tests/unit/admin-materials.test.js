// Admin material API (lib/admin-materials.js → server.js /api/admin/materials/*).
// Taylor 2026-11-10, B1/B2/B3: hand-written material in the Probe Decomposer's own
// format, checked by the same gate a real carve passes; admin-only.
//
// Given valid hand-written material,
// when posted,
// then a probe can start on it and asks about its principles.
//
// "Can start" = the material is PUBLISHED (the start route refuses anything else).
// "Asks about its principles" = the Prober's ACTUAL input — buildProberMessages over
// payloadForProber, the same two calls the chat path makes — carries every unit and
// its seed problem, and none of the answers. Whether the model then asks well is
// prompt behavior, measured by the persona run on staging, not here.
//
// Counter-examples:
//   - skip checkAdmin in a handler → "refused without the admin password" goes red.
//   - publish without validateProbeCarve → "a unit with no seed is refused" goes red.
//   - store the payload but leave it 'ready' → "a probe can start" goes red.
//   - accept report_mode from the document → the consent test goes red.
//
// Run: node --test tests/unit/admin-materials.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { adminMaterialHandlers } = require('../../lib/admin-materials.js');
const probeV2 = require('../../lib/probe-v2.js');
const { payloadForProber } = require('../../lib/probe-legacy-view.js');
const EXAMPLE = () => JSON.parse(JSON.stringify(require('../../materials/hand-written-example.json')));

function fakeDb() {
  const rows = new Map();
  let n = 0;
  return {
    rows,
    createProbeMaterial: async ({ ownerUserId, title, reportMode, probeConfig, sourceText }) => {
      const id = `m${++n}`;
      rows.set(id, { ownerUserId, title, reportMode, config: probeConfig, sourceText, status: 'decomposing', payload: null });
      return id;
    },
    setProbePayload: async (id, owner, payload) => { const r = rows.get(id); if (r.status === 'decomposing') Object.assign(r, { payload, status: 'ready' }); },
    publishProbeMaterial: async (id) => { const r = rows.get(id); if (r.status === 'ready') r.status = 'published'; },
    getProbeMaterialForAdmin: async (id) => { const r = rows.get(id); return r ? { materialId: id, ...r } : null; },
    adminReplaceProbePayload: async (id, { payload, title, probeConfig }) => Object.assign(rows.get(id), { payload, title, config: probeConfig }),
    getProbeMaterialStatusById: async (id) => { const r = rows.get(id); return r ? { status: r.status, reportMode: r.reportMode, config: r.config } : null; },
  };
}

const PW = 'admin-pw';
function setup(extra = {}) {
  const db = fakeDb();
  const jobs = [];
  const h = adminMaterialHandlers({
    db, probeV2, reportMode: 'named_gaps',
    checkAdmin: (req, res) => {
      if (req.headers['x-admin-password'] === PW) return true;
      res.status(401).json({ error: 'Wrong password' }); return false;
    },
    runDecomposeJob: async (...args) => { jobs.push(args); },
    defaultOwnerUserId: null,
    ...extra,
  });
  return { db, h, jobs };
}
function call(handler, { body, params = {}, admin = true, host = 'summit.test' } = {}) {
  const req = { body, params, headers: { ...(admin ? { 'x-admin-password': PW } : {}), host, 'x-forwarded-proto': 'https' }, get: (k) => (k.toLowerCase() === 'host' ? host : undefined) };
  return new Promise((resolve) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); } };
    Promise.resolve(handler(req, res)).catch((e) => resolve({ status: 'threw', body: String(e) }));
  });
}
function proberInput(row) {
  const msgs = probeV2.buildProberMessages(payloadForProber(row.payload, row.config), [{ role: 'user', content: 'Begin.' }], row.config, false, false, false, false);
  const c = msgs[0].content;
  return Array.isArray(c) ? c.map((b) => b.text).join('\n') : String(c);
}

test('every route is refused without the admin password, and nothing is written', async () => {
  const { db, h, jobs } = setup();
  for (const [name, body, params] of [['manual', { ...EXAMPLE(), owner_user_id: 'u1' }], ['decompose', { title: 't', text: 'x', mode: 'pretest', owner_user_id: 'u1' }],
    ['status', null, { id: 'm1' }], ['exportOne', null, { id: 'm1' }]]) {
    const r = await call(h[name], { body, params, admin: false });
    assert.equal(r.status, 401, `${name} answered ${r.status}`);
  }
  assert.equal(db.rows.size, 0);
  assert.equal(jobs.length, 0);
});

test('given valid hand-written material, when posted, then a probe can start on it and asks about its principles', async () => {
  const { db, h } = setup();
  const doc = EXAMPLE();
  const r = await call(h.manual, { body: { ...doc, owner_user_id: 'u1' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.probeLink, `https://summit.test/probe.html?materialId=${r.body.materialId}`);
  const row = db.rows.get(r.body.materialId);
  assert.equal(row.status, 'published', 'the start route refuses anything not published');
  assert.equal(row.ownerUserId, 'u1');
  assert.equal(row.reportMode, 'named_gaps', 'the fixed professor default, never the document');
  assert.deepEqual(row.config, { mode: 'pretest' });

  const input = proberInput(row);
  for (const u of doc.material.decomposition) {
    assert.ok(input.includes(u.unit_id), `principle ${u.unit_id} missing from the Prober's input`);
    assert.ok(input.includes(u.seed.problem), `seed problem for ${u.unit_id} missing`);
  }
  for (const u of doc.material.decomposition) {
    assert.ok(!input.includes(u.seed.answer), `seed answer for ${u.unit_id} reached the Prober`);
    for (const s of u.scoring_path) if (s.canonical) assert.ok(!input.includes(s.canonical), `${s.step_key} canonical reached the Prober`);
  }
});

test('a unit with no seed is refused, and the error names the unit and the field', async () => {
  const { db, h } = setup();
  const doc = EXAMPLE();
  delete doc.material.decomposition[1].seed;
  const r = await call(h.manual, { body: { ...doc, owner_user_id: 'u1' } });
  assert.equal(r.status, 400);
  assert.ok(r.body.errors.some((e) => /loop_control_exactness/.test(e) && /seed/.test(e)), JSON.stringify(r.body.errors));
  assert.equal(db.rows.size, 0);
});

test('a derivable step with no canonical is refused (the validator, not the schema, requires it)', async () => {
  const { h } = setup();
  const doc = EXAMPLE();
  delete doc.material.decomposition[0].scoring_path[0].canonical;
  const r = await call(h.manual, { body: { ...doc, owner_user_id: 'u1' } });
  assert.equal(r.status, 400);
  assert.ok(r.body.errors.some((e) => /seq_expr_values_types_s1.*canonical/.test(e)), JSON.stringify(r.body.errors));
});

test('a document that sets report_mode is refused, not silently ignored (consent ruling)', async () => {
  const { h } = setup();
  const r = await call(h.manual, { body: { ...EXAMPLE(), report_mode: 'none', owner_user_id: 'u1' } });
  assert.equal(r.status, 400);
  assert.ok(r.body.errors.some((e) => /report_mode/.test(e)));
});

test('replace keeps the id and the link, swaps the answer key, and refuses to change units', async () => {
  const { db, h } = setup();
  const first = await call(h.manual, { body: { ...EXAMPLE(), owner_user_id: 'u1' } });
  const id = first.body.materialId;
  const fixed = EXAMPLE();
  fixed.material.decomposition[0].seed.answer = 'FIXED ANSWER';
  const r = await call(h.manual, { body: { ...fixed, material_id: id } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.materialId, id);
  assert.equal(db.rows.get(id).payload.decomposition[0].seed.answer, 'FIXED ANSWER');
  assert.equal(db.rows.get(id).status, 'published');

  const renamed = EXAMPLE();
  renamed.material.decomposition[1].unit_id = 'something_else';
  renamed.material.decomposition[1].scoring_path.forEach((s) => { s.step_key = s.step_key.replace('loop_control_exactness', 'something_else'); });
  const bad = await call(h.manual, { body: { ...renamed, material_id: id } });
  assert.equal(bad.status, 400);
});

test('export returns the stored material in the same document format, and it validates', async () => {
  const { h } = setup();
  const first = await call(h.manual, { body: { ...EXAMPLE(), owner_user_id: 'u1' } });
  const r = await call(h.exportOne, { params: { id: first.body.materialId } });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['material', 'mode', 'title']);
  assert.deepEqual(r.body.material, EXAMPLE().material);
});

test('decompose starts the normal carve with autoPublish and reports a link once published', async () => {
  const { db, h, jobs } = setup();
  const r = await call(h.decompose, { body: { title: 'Handout', text: 'Some handout text.', mode: 'gapfinder', owner_user_id: 'u1' } });
  assert.equal(r.status, 202);
  const id = r.body.jobId;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0][0], id);
  assert.equal(jobs[0][2], 'Some handout text.');
  assert.equal(jobs[0][3].autoPublish, true);
  let s = await call(h.status, { params: { id } });
  assert.deepEqual(s.body, { jobId: id, status: 'decomposing', ready: false });
  db.rows.get(id).status = 'published';
  s = await call(h.status, { params: { id } });
  assert.equal(s.body.ready, true);
  assert.equal(s.body.probeLink, `https://summit.test/probe.html?materialId=${id}`);
});
