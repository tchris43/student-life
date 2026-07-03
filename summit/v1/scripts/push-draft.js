#!/usr/bin/env node
/*
 * push-draft.js — push a dev-draft prompt to the running Summit server.
 *
 * For Scott's (or Taylor's) prompt-iteration loop: write a draft into
 * prompts/<agent>.dev.md, then run this to upload it as a DEV DRAFT. The draft
 * is served ONLY to a browser that has opted in (the summit_draft_optin cookie);
 * everyone else keeps getting the live prompts/<agent>.md. This does NOT publish.
 *
 * Usage:
 *   node summit/v1/scripts/push-draft.js <agent>
 *   e.g. node summit/v1/scripts/push-draft.js agent4
 *
 * Setup (one time): create summit/v1/.env.summit-draft with the two values
 * Taylor sends you (this file is gitignored — never commit it):
 *   SUMMIT_URL=https://your-summit-host
 *   SUMMIT_ADMIN_PW=the-admin-password
 *
 * Env vars already set in the shell override the file, so CI / Taylor can run it
 * without the file too.
 */

const fs = require('fs');
const path = require('path');

// AUDIT: Tiny .env parser — intentionally not pulling in dotenv to keep this a
// zero-dependency helper. Handles KEY=VALUE lines, ignores blanks and # comments,
// strips surrounding quotes. Shell env wins over the file (only fills gaps).
function loadEnvFile(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch { return; } // no file is fine if the vars are already in the shell env
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

function fail(msg) { console.error(`❌ ${msg}`); process.exit(1); }

async function main() {
  const agent = process.argv[2];
  if (!agent) {
    fail('Usage: node summit/v1/scripts/push-draft.js <agent>   (e.g. agent4)');
  }

  // AUDIT: global fetch lands in Node 18. Older Node has no fetch and this would
  // throw an unhelpful ReferenceError mid-request — check up front with a clear msg.
  if (typeof fetch !== 'function') {
    fail('This needs Node 18 or newer (for built-in fetch). Run `node --version` to check.');
  }

  loadEnvFile(path.join(__dirname, '..', '.env.summit-draft'));

  const url = process.env.SUMMIT_URL;
  const pw = process.env.SUMMIT_ADMIN_PW;
  if (!url || !pw) {
    fail('Missing SUMMIT_URL and/or SUMMIT_ADMIN_PW. Put them in summit/v1/.env.summit-draft (ask Taylor for the values).');
  }

  const draftPath = path.join(__dirname, '..', 'prompts', `${agent}.dev.md`);
  let prompt;
  try { prompt = fs.readFileSync(draftPath, 'utf8'); }
  catch { fail(`No draft file at prompts/${agent}.dev.md — write your draft there first.`); }
  if (!prompt.trim()) {
    fail(`prompts/${agent}.dev.md is empty — nothing to push.`);
  }

  const endpoint = `${url.replace(/\/+$/, '')}/api/prompt`;
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-password': pw },
      body: JSON.stringify({ agent, prompt }),
    });
  } catch (e) {
    fail(`Could not reach Summit at ${endpoint} — ${e.message}. Check SUMMIT_URL and your internet.`);
  }

  const bodyText = await res.text();
  if (!res.ok) {
    // The server returns JSON like {"error":"..."} — surface it plainly.
    let detail = bodyText;
    try { detail = JSON.parse(bodyText).error || bodyText; } catch { /* keep raw */ }
    if (res.status === 401) fail(`Wrong admin password (401). Double-check SUMMIT_ADMIN_PW.`);
    fail(`Push failed (HTTP ${res.status}): ${detail}`);
  }

  console.log(`✅ Draft pushed for ${agent} (${prompt.length} chars).`);
  console.log(`   Open Summit with the draft-test cookie set to try it. Everyone else still sees the live prompt.`);
  console.log(`   When it's ready to go live, message Taylor to publish — don't publish it yourself.`);
}

main();
