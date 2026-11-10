#!/usr/bin/env node
// material-cli — write, check and publish probe materials from the terminal.
//
//   node tools/material-cli.js validate <file.json>                 check only, offline, publishes nothing
//   node tools/material-cli.js manual   <file.json> [--owner <user id>] [--replace <material id>]
//   node tools/material-cli.js export   <material id> [out.json]   stored material → document format
//   node tools/material-cli.js decompose <file.txt> --title "<t>" [--mode pretest|gapfinder] [--owner <user id>]
//   node tools/material-cli.js status   <job id>                    decompose progress; the link when ready
//
// Talks to MATERIAL_API_BASE (default: staging) with X-Admin-Password = ADMIN_PASSWORD,
// read from the environment or summit/v1/.env. The document format and the rules are
// lib/admin-materials.js; materials/README.md says how to write one.
//
// AUDIT: a deployed server's ADMIN_PASSWORD may differ from the local .env one. A 401
// means exactly that — set ADMIN_PASSWORD for this command to the deployed value.
'use strict';

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { validateManualMaterial } = require('../lib/admin-materials.js');

const BASE = (process.env.MATERIAL_API_BASE || 'https://summit-staging-qgb7.onrender.com').replace(/\/$/, '');
const [cmd, arg, ...rest] = process.argv.slice(2);
const flag = (name) => { const i = rest.indexOf(`--${name}`); return i === -1 ? undefined : rest[i + 1]; };

function die(msg, code = 1) { console.error(msg); process.exit(code); }
function readJson(file) {
  if (!file) die('which file?');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { die(`${file}: not readable JSON (${e.message})`); }
}
function printCheck(check) {
  for (const e of check.errors) console.log(`  ✗ ${e}`);
  for (const w of check.warnings) console.log(`  ! ${w}`);
}

async function api(method, route, body) {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) die('ADMIN_PASSWORD is not set (environment or summit/v1/.env)');
  const res = await fetch(BASE + route, {
    method, headers: { 'Content-Type': 'application/json', 'x-admin-password': pw },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (json.errors) { console.log(`${res.status} ${json.error}`); printCheck({ errors: json.errors, warnings: [] }); process.exit(1); }
    die(`${res.status} ${json.error || res.statusText}${res.status === 401 ? ' — the deployed ADMIN_PASSWORD differs from the one this command sent' : ''}`);
  }
  return json;
}

(async () => {
  switch (cmd) {
    case 'validate': {
      const check = validateManualMaterial(readJson(arg));
      printCheck(check);
      if (!check.valid) die(`${arg}: NOT valid (${check.errors.length} error${check.errors.length === 1 ? '' : 's'})`);
      console.log(`${arg}: valid${check.warnings.length ? ` (${check.warnings.length} warning${check.warnings.length === 1 ? '' : 's'})` : ''}`);
      return;
    }
    case 'manual': {
      const doc = readJson(arg);
      const check = validateManualMaterial(doc);   // fail here, before the network
      printCheck(check);
      if (!check.valid) die(`${arg}: NOT valid — nothing was sent`);
      const body = { ...doc, ...(flag('replace') ? { material_id: flag('replace') } : {}), ...(flag('owner') ? { owner_user_id: flag('owner') } : {}) };
      const out = await api('POST', '/api/admin/materials/manual', body);
      console.log(`${out.replaced ? 'replaced' : 'published'} ${out.materialId}\n${out.probeLink}`);
      return;
    }
    case 'export': {
      if (!arg) die('which material id?');
      const doc = await api('GET', `/api/admin/materials/${encodeURIComponent(arg)}/export`);
      const text = JSON.stringify(doc, null, 2) + '\n';
      if (rest[0] && !rest[0].startsWith('--')) { fs.writeFileSync(rest[0], text); console.log(`wrote ${rest[0]}`); } else process.stdout.write(text);
      return;
    }
    case 'decompose': {
      if (!arg) die('which text file?');
      const text = fs.readFileSync(arg, 'utf8');
      const title = flag('title') || path.basename(arg, path.extname(arg));
      const out = await api('POST', '/api/admin/materials/decompose', { title, text, mode: flag('mode') || 'pretest', ...(flag('owner') ? { owner_user_id: flag('owner') } : {}) });
      console.log(`decomposing — job ${out.jobId}\ncheck with: node tools/material-cli.js status ${out.jobId}`);
      return;
    }
    case 'status': {
      if (!arg) die('which job id?');
      const s = await api('GET', `/api/admin/materials/decompose/${encodeURIComponent(arg)}`);
      console.log(s.ready ? `ready\n${s.probeLink}` : s.status);
      return;
    }
    default:
      die('usage: material-cli.js validate|manual|export|decompose|status … (see the header of tools/material-cli.js)', 2);
  }
})().catch((e) => die(String((e && e.message) || e)));
