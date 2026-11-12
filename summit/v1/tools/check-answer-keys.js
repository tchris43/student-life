#!/usr/bin/env node
// check-answer-keys — run a probe material's code and flag every answer key whose
// stated output the code does not produce. Manual command (Taylor 2026-11-13);
// running it automatically after every decompose is a separate decision.
//
//   node tools/check-answer-keys.js <material_id> [--env staging|prod] [--programs file.json]
//   node tools/check-answer-keys.js --file materials/example.json [--programs file.json]
//
// READ-ONLY: it never writes the material. Fix keys with tools/material-cli.js.
// Exit 0 = nothing flagged, 1 = at least one mismatch, 2 = could not run.
//
// The programs file holds the code for items that describe their change in words; see
// lib/answer-key-check.js for its shape. Without it those items print as UNCHECKED.
// AUDIT: needs CPython on PATH (or PYTHON=...). Default env is staging, on purpose.

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { checkPayload } = require('../lib/answer-key-check');

const V1 = path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const die = (msg) => { console.error(msg); process.exit(2); };

async function loadPayload() {
  const file = flag('--file');
  if (file) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { label: file, payload: doc.material || doc.probe_payload || doc };
  }
  const id = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--env' && args[args.indexOf(a) - 1] !== '--programs');
  if (!id) die('usage: check-answer-keys.js <material_id> [--env staging|prod] [--programs f.json] | --file f.json');
  const env = flag('--env') || 'staging';
  const { createClient } = require('@supabase/supabase-js');
  let url; let key;
  if (env === 'prod') {
    const e = dotenv.parse(fs.readFileSync(path.join(V1, '.env')));
    url = e.SUPABASE_URL; key = e.SUPABASE_SERVICE_KEY;
  } else if (env === 'staging') {
    const e = dotenv.parse(fs.readFileSync(path.join(V1, '.env.pilot')));
    url = e.PILOT_DB_URL; key = e.PILOT_DB_SERVICE_KEY;
  } else die(`unknown --env ${env}`);
  if (!url || !key) die(`no database credentials for ${env}`);
  const { data, error } = await createClient(url, key).from('probe_materials')
    .select('title, probe_payload').eq('material_id', id).maybeSingle();
  if (error) die(error.message);
  if (!data) die(`no material ${id} on ${env}`);
  return { label: `${data.title} (${id}, ${env})`, payload: data.probe_payload };
}

(async () => {
  const { label, payload } = await loadPayload();
  const programsFile = flag('--programs');
  const programs = programsFile ? JSON.parse(fs.readFileSync(programsFile, 'utf8')) : {};
  const rows = checkPayload(payload, { programs });
  const count = (v) => rows.filter((r) => r.verdict === v).length;
  const flagged = rows.filter((r) => r.flags && r.flags.length);
  console.log(`${label}\n${rows.length} items: ${count('ok')} match, ${count('mismatch')} WRONG, ${flagged.length} flagged, ${count('unchecked')} NOT CHECKED\n`);
  for (const r of rows.filter((x) => x.verdict === 'mismatch' || (x.flags && x.flags.length))) {
    const head = r.verdict === 'mismatch' ? 'WRONG ' : 'FLAG  ';
    console.log(`${head} ${r.where}  (${r.unit})${r.source === 'programs file' ? '  [programs file]' : ''}`);
    if (r.verdict === 'mismatch') {
      console.log(`  key says:   ${r.claimed}`);
      console.log(`  code gives: ${r.actual}`);
      if (r.reason) console.log(`  ${r.reason}`);
    }
    for (const f of r.flags || []) console.log(`  ! ${f}`);
    console.log(`  key text:   ${r.key}`);
  }
  if (args.includes('--all')) {
    for (const r of rows.filter((x) => x.verdict !== 'mismatch')) console.log(`${r.verdict.toUpperCase().padEnd(9)} ${r.where}  ${r.reason || ''}`);
  }
  console.log(`\nNOT CHECKED: ${count('unchecked')} of ${rows.length}${count('unchecked') && !args.includes('--all') ? ' (add --all to list them and why)' : ''}`);
  process.exit(count('mismatch') || flagged.length ? 1 : 0);
})().catch((e) => die(e.message));
