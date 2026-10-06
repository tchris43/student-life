#!/usr/bin/env node
/*
 * Snapshots the PROFESSOR-side class gap map for one material into
 * public/demo/<slug>-map.json, so the /demo walkthrough can show both halves of
 * the loop — what one student experienced, and what the class map made of it —
 * without a login or a live database.
 *
 *   node scripts/build-demo-gapmap.js <material_id> <owner_user_id> <slug>
 *
 * It runs the SAME pure shaper the live endpoint runs
 * (GET /api/probe/v2/material/:id/reports -> probeV2.shapeProfReport), so the
 * snapshot cannot drift from what a professor actually sees.
 *
 * PRIVACY — the two things this script does that the endpoint does not:
 *   1. The roster and the per-student named-gap rows are DROPPED. Only the
 *      aggregate per-concept means are written. A professor is authorised to see
 *      who is behind which concept; a public web page is not, and no consent a
 *      student gave covers publication. Named rows must never reach this file.
 *   2. Misconceptions are requested with includeMisconceptions:false. The live
 *      cohort gate would withhold them anyway below MIN_MISCONCEPTION_CLASS_SIZE,
 *      but this file should not depend on a gate to stay safe.
 *
 * AUDIT: still only ever point this at a walkthrough material. The aggregate is
 * a mean over real learners; on a one-student material the "class mean" IS that
 * student's score, which is exactly why (1) and (2) above are not optional.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('../db');
const probeV2 = require('../lib/probe-v2');

(async () => {
  const materialId = process.argv[2];
  const ownerUserId = process.argv[3];
  const slug = (process.argv[4] || '').replace(/[^a-z0-9_-]/gi, '');
  if (!materialId || !ownerUserId || !slug) {
    console.error('usage: build-demo-gapmap.js <material_id> <owner_user_id> <slug>');
    process.exit(1);
  }

  // Owner-scoped exactly like the endpoint: a wrong owner id returns null rather
  // than quietly publishing someone else's class.
  const data = await db.getProbeReportsForMaterial(materialId, ownerUserId);
  if (!data) throw new Error('material not found for that owner: ' + materialId);

  const shaped = probeV2.shapeProfReport({ ...data, includeMisconceptions: false });
  if (shaped.reportsDisabled) throw new Error('reports are disabled for this material');

  const aggregate = (shaped.aggregate || []).map(a => ({
    label: a.label,
    meanScore: a.meanScore,
    n: a.n,
    completerCount: a.completerCount,
  }));
  // Ruling #81: the class chart is WITHHELD below 5 completers (shapeProfReport sets
  // aggregateWithheld). Say that, rather than blaming the data.
  if (shaped.aggregateWithheld && shaped.aggregateWithheld.reason === 'cohort_too_small') {
    const w = shaped.aggregateWithheld;
    throw new Error(`the class map is withheld below ${w.need} completers (ruling #81) — this material has ${w.have}; nothing to publish until ${w.need} have finished`);
  }
  if (!aggregate.length) throw new Error('no aggregate rows — nothing to publish');

  const out = {
    material: process.env.DEMO_MAP_TITLE || null,
    mode: shaped.mode,
    completerCount: aggregate[0].completerCount,
    // Deliberately absent: roster, students. See the PRIVACY note above.
    concepts: aggregate,
  };

  const dest = path.join(__dirname, '..', 'public', 'demo', `${slug}-map.json`);
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log(`wrote ${dest} — ${out.concepts.length} concepts, ${out.completerCount} completer(s)`);
})().catch(e => { console.error(e.message || e); process.exit(1); });
