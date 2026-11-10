// ==== Admin material API — hand-written and decomposed probe materials ====
// PUBLIC API
//   validateManualMaterial(doc) -> { valid, errors: [string], warnings: [string] }
//   publishManualMaterial(doc, { ownerUserId, materialId }, deps) -> { materialId, replaced }
//   exportMaterial(materialId, deps) -> doc | null
//   startDecompose({ title, text, mode, ownerUserId }, deps) -> materialId
//   decomposeStatus(materialId, deps) -> { status, ready } | null
//   MANUAL_MODES, DOC_KEYS
// USED BY: server.js (/api/admin/materials/*), tools/material-cli.js (validate, locally)
// TO CHANGE: the format IS lib/probe-decompose-tool.js + validateProbeCarve. Change those,
//   not this file. Add a case to tests/verify/hand-written-material-starts-probe.test.js.
// ====
// =====================================================================
// lib/admin-materials.js (Taylor 2026-11-10, B1 ruling)
// =====================================================================
// IN ONE LINE: a material document is { title, mode, material }, where `material` is
// EXACTLY what the Probe Decomposer emits (PROBE_DECOMPOSE_SCHEMA) and must pass the
// same validateProbeCarve gate a real carve passes before it is published. A hand-
// written material is therefore held to the carve's bar, no lower and no different.
//
// TWO GATES, because neither is enough alone:
//   * the SCHEMA requires the top-level and per-unit fields (seed, scoring_path,
//     open_question, depth_target, ...) but not several the engine reads — a derivable
//     step's prompt/element/canonical/builds_on, an input step's leaf_ref.
//   * validateProbeCarve requires those, the one-namespace rule for keys, and resolves
//     depends_on / leaf_ref — but does not check types the schema does.
//
// NOT IN THE DOCUMENT, ON PURPOSE:
//   * report_mode — every professor material is pinned to PROF_MATERIAL_REPORT_MODE
//     for life (server.js "THE report-mode PUT IS DELETED", a consent ruling). A
//     document that carries one is REJECTED, not silently ignored, so nobody believes
//     they set it.
//   * the owner — that is who the material belongs to, not what it is. It rides on
//     the request (owner_user_id), so the same file can be published by anyone.
//
// No AI calls anywhere in this file. The decompose path hands off to the server's own
// runDecomposeJob (injected), which is the normal carve.
'use strict';

const Ajv = require('ajv');
const { PROBE_DECOMPOSE_SCHEMA } = require('./probe-decompose-tool.js');
const { validateProbeCarve } = require('./probe-carve-validate.js');

// 'lecture' is behind its own flag on the professor path; a manual material does not
// open that door. Absent mode = the base Prober, which is legal but rarely meant.
const MANUAL_MODES = ['pretest', 'gapfinder'];
const DOC_KEYS = ['title', 'mode', 'material'];
const TITLE_MAX = 200;

let compiled = null;
function schemaValidator() {
  if (!compiled) compiled = new Ajv({ allErrors: true, strict: false }).compile(PROBE_DECOMPOSE_SCHEMA);
  return compiled;
}

// "/decomposition/1/seed" → "material.decomposition[1] (loop_control)"-style names, so
// an error says which unit, not which array index.
function placeOf(material, instancePath) {
  const parts = String(instancePath || '').split('/').filter(Boolean);
  let where = 'material';
  let node = material;
  for (const p of parts) {
    node = node == null ? undefined : node[p];
    if (/^\d+$/.test(p)) {
      const id = node && (node.unit_id || node.leaf_key || node.step_key);
      where += `[${p}]${id ? ` (${id})` : ''}`;
    } else {
      where += `.${p}`;
    }
  }
  return where;
}

function schemaErrors(material) {
  const v = schemaValidator();
  if (v(material)) return [];
  return (v.errors || []).map((e) => {
    const where = placeOf(material, e.instancePath);
    if (e.keyword === 'required') return `${where}: missing ${e.params.missingProperty}`;
    if (e.keyword === 'additionalProperties') return `${where}: unknown field ${e.params.additionalProperty}`;
    return `${where}: ${e.message}`;
  });
}

// Fields the engine reads that neither gate requires. Missing ones still publish, but
// each costs something specific, so it is said out loud.
function readButOptional(material) {
  const warnings = [];
  for (const u of Array.isArray(material.decomposition) ? material.decomposition : []) {
    if (!u || typeof u !== 'object') continue;
    for (const leaf of Array.isArray(u.leaves) ? u.leaves : []) {
      if (leaf && typeof leaf.canonical_text !== 'string') {
        warnings.push(`material: ${u.unit_id} leaf ${leaf.leaf_key} has no canonical_text — the scorer has no answer for that recall item`);
      }
    }
  }
  return warnings;
}

function validateManualMaterial(doc) {
  const errors = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { valid: false, errors: ['document: not a JSON object'], warnings: [] };
  }
  for (const k of Object.keys(doc)) {
    if (k === 'report_mode') errors.push('document: report_mode cannot be set — every professor material uses the fixed default (consent ruling)');
    else if (!DOC_KEYS.includes(k)) errors.push(`document: unknown field ${k} (allowed: ${DOC_KEYS.join(', ')})`);
  }
  if (typeof doc.title !== 'string' || !doc.title.trim()) errors.push('document: missing title');
  else if (doc.title.length > TITLE_MAX) errors.push(`document: title is longer than ${TITLE_MAX} characters`);
  if (!MANUAL_MODES.includes(doc.mode)) errors.push(`document: mode must be one of ${MANUAL_MODES.join(', ')}`);
  const m = doc.material;
  if (!m || typeof m !== 'object' || Array.isArray(m)) {
    errors.push('document: missing material (the Probe Decomposer payload)');
    return { valid: false, errors, warnings: [] };
  }
  errors.push(...schemaErrors(m));
  const carve = validateProbeCarve(m);
  errors.push(...carve.errors.map((e) => e.replace(/^probe carve: /, 'material: ')));
  const warnings = [...carve.warnings.map((w) => w.replace(/^probe carve: /, 'material: ')), ...readButOptional(m)];
  return { valid: errors.length === 0, errors: [...new Set(errors)], warnings };
}

function badRequest(errors) {
  const e = new Error('invalid material');
  e.code = 'invalid_material';
  e.errors = errors;
  return e;
}

// The scan size the decompose job derives for a Gap-Finder material (server.js
// runDecomposeJob, #210). Pre-Test and an explicit number leave config as given.
function configFor(doc, probeV2) {
  const cfg = { mode: doc.mode };
  if (doc.mode === 'gapfinder' && probeV2 && probeV2.deriveGapfinderTargetAreas) {
    const derived = probeV2.deriveGapfinderTargetAreas(doc.material);
    if (derived) cfg.gapfinder_target_areas = derived;
  }
  return cfg;
}

// deps: { db, probeV2, reportMode }
async function publishManualMaterial(doc, { ownerUserId, materialId } = {}, deps) {
  const check = validateManualMaterial(doc);
  if (!check.valid) throw badRequest(check.errors);
  const { db, probeV2, reportMode } = deps;
  const probeConfig = configFor(doc, probeV2);

  if (materialId) {
    // REPLACE in place: the student link (and anyone mid-probe on it) keeps working.
    // AUDIT: an in-flight session reads the NEW payload from its next turn on. That is
    // the point for an answer-key fix; a replace that renames or drops units would
    // strand those sessions' progress rail, so the replace refuses to change unit ids.
    const existing = await db.getProbeMaterialForAdmin(materialId);
    if (!existing) { const e = new Error('not found'); e.code = 'not_found'; throw e; }
    const oldIds = (existing.payload && Array.isArray(existing.payload.decomposition) ? existing.payload.decomposition : []).map((u) => u.unit_id).sort();
    const newIds = doc.material.decomposition.map((u) => u.unit_id).sort();
    if (JSON.stringify(oldIds) !== JSON.stringify(newIds)) {
      throw badRequest([`material: a replace must keep the same unit_ids (had ${oldIds.join(', ')}; got ${newIds.join(', ')}) — publish a new material instead`]);
    }
    await db.adminReplaceProbePayload(materialId, { payload: doc.material, title: doc.title.trim(), probeConfig: { ...(existing.config || {}), ...probeConfig } });
    return { materialId, replaced: true, warnings: check.warnings };
  }

  if (!ownerUserId) { const e = new Error('owner required'); e.code = 'owner_required'; throw e; }
  const id = await db.createProbeMaterial({
    ownerUserId, title: doc.title.trim(), reportMode, probeConfig,
    sourceText: typeof doc.material.decomposed_source_material === 'string' ? doc.material.decomposed_source_material : null,
  });
  await db.setProbePayload(id, ownerUserId, doc.material, null);   // 'decomposing' → 'ready'
  await db.publishProbeMaterial(id, ownerUserId);                  // 'ready' → 'published'
  return { materialId: id, replaced: false, warnings: check.warnings };
}

// The stored material, back in the document format. Only the new carve shape exports:
// an old-shape payload (principle_hierarchy + seeds) has no manual equivalent.
async function exportMaterial(materialId, deps) {
  const row = await deps.db.getProbeMaterialForAdmin(materialId);
  if (!row) return null;
  if (!row.payload || !Array.isArray(row.payload.decomposition)) {
    const e = new Error('old carve shape'); e.code = 'old_shape'; throw e;
  }
  return { title: row.title || '', mode: (row.config && row.config.mode) || null, material: row.payload };
}

// deps: { db, runDecomposeJob, reportMode }
async function startDecompose({ title, text, mode, ownerUserId }, deps) {
  const errors = [];
  if (typeof title !== 'string' || !title.trim()) errors.push('missing title');
  if (typeof text !== 'string' || !text.trim()) errors.push('missing text');
  if (!MANUAL_MODES.includes(mode)) errors.push(`mode must be one of ${MANUAL_MODES.join(', ')}`);
  if (errors.length) throw badRequest(errors);
  if (!ownerUserId) { const e = new Error('owner required'); e.code = 'owner_required'; throw e; }
  const probeConfig = { mode };
  const materialId = await deps.db.createProbeMaterial({
    ownerUserId, title: title.trim(), reportMode: deps.reportMode, probeConfig, sourceText: text,
  });
  // The NORMAL carve. autoPublish: the admin who asked for it is the reviewer, and the
  // status call hands back a link that has to work. Fire-and-forget like the upload
  // route; runDecomposeJob marks 'failed' itself on expected failures.
  deps.runDecomposeJob(materialId, ownerUserId, text, { probeConfig, autoPublish: true })
    .catch((err) => console.error(`[admin-materials] decompose job crashed material=${materialId}:`, err && err.message));
  return materialId;
}

async function decomposeStatus(materialId, deps) {
  const s = await deps.db.getProbeMaterialStatusById(materialId);
  if (!s) return null;
  return { status: s.status, ready: s.status === 'published' };
}

// ---- the HTTP layer ------------------------------------------------------
// The student's link. Built from the request's own host so staging hands out staging
// links and prod hands out prod links; Render terminates TLS, so the proto comes from
// x-forwarded-proto.
function probeLinkFor(req, materialId) {
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || 'https').split(',')[0].trim();
  const host = req.get ? req.get('host') : (req.headers && req.headers.host);
  return `${proto}://${host}/probe.html?materialId=${encodeURIComponent(materialId)}`;
}

const ERROR_STATUS = { invalid_material: 400, owner_required: 400, not_found: 404, old_shape: 409 };
function sendError(res, err, where) {
  const status = ERROR_STATUS[err && err.code];
  if (status) return res.status(status).json({ error: err.code, ...(err.errors ? { errors: err.errors } : {}) });
  console.error(`[admin-materials] ${where} failed:`, err && err.message);
  return res.status(500).json({ error: 'internal' });
}

// deps: { db, probeV2, reportMode, checkAdmin(req,res)->bool, runDecomposeJob, defaultOwnerUserId }
// RULE: checkAdmin is the FIRST line of every handler — before reading the body, before
// any lookup — so a refused caller learns nothing and causes nothing.
function adminMaterialHandlers(deps) {
  const ownerOf = (body) => (body && body.owner_user_id) || deps.defaultOwnerUserId || null;
  return {
    // POST /api/admin/materials/manual   body: { title, mode, material, owner_user_id? | material_id? }
    async manual(req, res) {
      if (!deps.checkAdmin(req, res)) return;
      const { owner_user_id: _o, material_id: materialId, ...doc } = req.body || {};
      try {
        const out = await publishManualMaterial(doc, { ownerUserId: ownerOf(req.body), materialId }, deps);
        return res.status(out.replaced ? 200 : 201).json({ ...out, probeLink: probeLinkFor(req, out.materialId) });
      } catch (err) { return sendError(res, err, 'manual'); }
    },
    // GET /api/admin/materials/:id/export
    async exportOne(req, res) {
      if (!deps.checkAdmin(req, res)) return;
      try {
        const doc = await exportMaterial(req.params.id, deps);
        if (!doc) return res.status(404).json({ error: 'not_found' });
        return res.json(doc);
      } catch (err) { return sendError(res, err, 'export'); }
    },
    // POST /api/admin/materials/decompose   body: { title, text, mode, owner_user_id? }
    async decompose(req, res) {
      if (!deps.checkAdmin(req, res)) return;
      const b = req.body || {};
      try {
        const jobId = await startDecompose({ title: b.title, text: b.text, mode: b.mode, ownerUserId: ownerOf(b) }, deps);
        return res.status(202).json({ jobId, status: 'decomposing' });
      } catch (err) { return sendError(res, err, 'decompose'); }
    },
    // GET /api/admin/materials/decompose/:id
    async status(req, res) {
      if (!deps.checkAdmin(req, res)) return;
      try {
        const s = await decomposeStatus(req.params.id, deps);
        if (!s) return res.status(404).json({ error: 'not_found' });
        return res.json({ jobId: req.params.id, ...s, ...(s.ready ? { probeLink: probeLinkFor(req, req.params.id) } : {}) });
      } catch (err) { return sendError(res, err, 'status'); }
    },
  };
}

module.exports = {
  validateManualMaterial, publishManualMaterial, exportMaterial, startDecompose, decomposeStatus,
  adminMaterialHandlers, MANUAL_MODES, DOC_KEYS,
};
