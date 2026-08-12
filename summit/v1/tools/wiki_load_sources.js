#!/usr/bin/env node
/**
 * Bulk-load raw source CONTENT into the LLM wiki (shared-todos Supabase project).
 *
 * Why a script instead of Claude pasting the text into SQL: these files are the
 * immutable source layer, and several contain verbatim respondent quotes. Retyping
 * ~190KB through a model risks silent transcription drift in exactly the text that
 * must stay word-for-word. fs.readFileSync cannot paraphrase.
 *
 * Rows must already exist in wiki_sources (registered with a `uri`). This fills
 * `content` where it is currently NULL. The DB trigger allows that transition
 * exactly once — re-running is safe and will skip anything already loaded.
 *
 * Usage:
 *   SUPABASE_TODOS_URL=https://nxolktahsuodbeyzkjbq.supabase.co \
 *   SUPABASE_TODOS_SERVICE_KEY=... \
 *   node summit/v1/tools/wiki_load_sources.js [--dry-run]
 */

const fs = require('fs');
const path = require('path');

const URL = process.env.SUPABASE_TODOS_URL;
const KEY = process.env.SUPABASE_TODOS_SERVICE_KEY;
const DRY = process.argv.includes('--dry-run');

if (!DRY && (!URL || !KEY)) {
  console.error('Set SUPABASE_TODOS_URL and SUPABASE_TODOS_SERVICE_KEY (service_role key).');
  process.exit(1);
}

// Repo root = two levels up from summit/v1/tools
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

async function api(pathname, opts = {}) {
  const res = await fetch(`${URL}/rest/v1/${pathname}`, {
    ...opts,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

(async () => {
  const rows = DRY ? [] : await api('wiki_sources?select=slug,uri,content&order=captured_at');

  let loaded = 0, skipped = 0, missing = 0;

  for (const row of rows) {
    if (row.content !== null) { skipped++; continue; }
    if (!row.uri) { console.warn(`no uri, skipping: ${row.slug}`); missing++; continue; }

    const file = path.join(REPO_ROOT, row.uri);
    if (!fs.existsSync(file)) { console.warn(`file not found: ${row.uri}`); missing++; continue; }

    const content = fs.readFileSync(file, 'utf8');
    await api(`wiki_sources?slug=eq.${encodeURIComponent(row.slug)}`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    });
    console.log(`loaded ${row.slug}  (${content.length.toLocaleString()} chars)`);
    loaded++;
  }

  console.log(`\ndone — ${loaded} loaded, ${skipped} already had content, ${missing} unresolved`);
})().catch((err) => { console.error(err.message); process.exit(1); });
