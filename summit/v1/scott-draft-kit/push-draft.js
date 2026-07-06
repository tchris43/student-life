#!/usr/bin/env node
/*
 * push-draft.js — author a Summit dev-prompt draft and push it to the running
 * site, visible ONLY in your own opted-in browser (never real learners).
 *
 * This is a STANDALONE kit — it is NOT a clone of the Summit repo. It can only
 * do two things: pull the current prompt, and push a draft. It cannot publish to
 * live and cannot touch any other part of Summit.
 *
 * Usage:
 *   node push-draft.js <agent> --pull   # fetch the current LIVE prompt into drafts/<agent>.md
 *   node push-draft.js <agent>          # push drafts/<agent>.md as a dev draft
 *
 *   e.g.  node push-draft.js agent_fluency_drill --pull
 *         (edit drafts/agent_fluency_drill.md)
 *         node push-draft.js agent_fluency_drill
 *
 * Setup (one time): copy .env.summit-draft.example to .env.summit-draft and fill
 * in the two values Taylor sends you privately:
 *   SUMMIT_URL=https://your-summit-host
 *   SUMMIT_ADMIN_PW=the-DRAFT-password        (the draft-only password, NOT admin)
 * .env.summit-draft is gitignored — never share or commit it.
 */

const fs = require('fs');
const path = require('path');

const VALID_AGENTS = new Set([
  'agent1', 'agent2', 'agent3', 'agent4', 'agent5',
  'agent_fluency_drill', 'agent_master_architect', 'agent_master_intake',
]);

// Tiny KEY=VALUE .env parser (zero deps). Shell env wins over the file.
function loadEnvFile(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

function fail(msg) { console.error(`❌ ${msg}`); process.exit(1); }

async function main() {
  const agent = process.argv[2];
  const pull = process.argv.includes('--pull');

  if (!agent) fail('Usage: node push-draft.js <agent> [--pull]   (e.g. agent_fluency_drill)');
  if (!VALID_AGENTS.has(agent)) {
    fail(`Unknown agent "${agent}". Valid: ${[...VALID_AGENTS].join(', ')}`);
  }
  if (typeof fetch !== 'function') {
    fail('This needs Node 18 or newer (for built-in fetch). Run `node --version` to check.');
  }

  loadEnvFile(path.join(__dirname, '.env.summit-draft'));
  const url = process.env.SUMMIT_URL;
  const pw = process.env.SUMMIT_ADMIN_PW;
  if (!url || !pw) {
    fail('Missing SUMMIT_URL and/or SUMMIT_ADMIN_PW — put them in .env.summit-draft (ask Taylor for the values).');
  }
  const base = url.replace(/\/+$/, '');
  const draftsDir = path.join(__dirname, 'drafts');
  fs.mkdirSync(draftsDir, { recursive: true });
  const draftPath = path.join(draftsDir, `${agent}.md`);

  // --- PULL: fetch the current live prompt as a starting point ---------------
  if (pull) {
    let res;
    try {
      res = await fetch(`${base}/api/prompt?agent=${encodeURIComponent(agent)}`, {
        headers: { 'x-admin-password': pw },
      });
    } catch (e) { fail(`Could not reach Summit at ${base} — ${e.message}.`); }
    const text = await res.text();
    if (res.status === 401) fail('Wrong draft password (401). Double-check SUMMIT_ADMIN_PW.');
    if (!res.ok) fail(`Pull failed (HTTP ${res.status}): ${text}`);
    let prompt;
    try { prompt = JSON.parse(text).prompt; } catch { fail(`Unexpected response: ${text}`); }
    fs.writeFileSync(draftPath, prompt, 'utf8');
    console.log(`✅ Pulled current ${agent} prompt into drafts/${agent}.md (${prompt.length} chars).`);
    console.log(`   Edit that file, then run:  node push-draft.js ${agent}`);
    return;
  }

  // --- PUSH: upload drafts/<agent>.md as a dev draft -------------------------
  let prompt;
  try { prompt = fs.readFileSync(draftPath, 'utf8'); }
  catch { fail(`No draft at drafts/${agent}.md — write your draft there first (or run with --pull to seed it).`); }
  if (!prompt.trim()) fail(`drafts/${agent}.md is empty — nothing to push.`);

  let res;
  try {
    res = await fetch(`${base}/api/prompt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-password': pw },
      body: JSON.stringify({ agent, prompt }),
    });
  } catch (e) { fail(`Could not reach Summit at ${base} — ${e.message}.`); }

  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try { detail = JSON.parse(text).error || text; } catch { /* keep raw */ }
    if (res.status === 401) fail('Wrong draft password (401). Double-check SUMMIT_ADMIN_PW.');
    fail(`Push failed (HTTP ${res.status}): ${detail}`);
  }
  console.log(`✅ Draft pushed for ${agent} (${prompt.length} chars).`);
  console.log('   Reload Summit in your opted-in browser to see it. Everyone else keeps the live prompt.');
  console.log("   To go live for all learners, ping Taylor — this kit can't publish (by design).");
}

main();
