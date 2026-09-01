// Pull Scott's prompt files out of shared_files into prompts/ (#344).
//
// WHY A SCRIPT AND NOT A COPY-PASTE: these are 64k characters of Scott's pedagogy.
// Round-tripping them through a model's context to retype them is how a prompt
// acquires a silent one-token difference that nobody can find later -- and this repo
// has already measured a one-token rename swinging a sweep from 0 to 10 of 28
// (feedback_prompt_edits_measure_even_inert_changes). A byte-for-byte copy, with the
// sha256 printed so the transfer is checkable, is the only honest way to move them.
//
// Usage: node tools/pull_shared_prompts.js
'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const MAP = [
  ['summit/v1/prompts/2026-09-01/Probe_Decomposer_2026-09-01.md', 'agent_probe_decomposer.md'],
  ['summit/v1/prompts/2026-09-01/Probe_Intake_2026-09-01.md', 'agent_probe_intake.md'],
  ['summit/v1/prompts/2026-09-01/Probe_Architect_2026-09-01.md', 'agent_probe_architect.md'],
];

(async () => {
  const url = process.env.SUPABASE_TODOS_URL;
  const key = process.env.SUPABASE_TODOS_SERVICE_KEY;
  if (!url || !key) { console.error('SUPABASE_TODOS_URL / _SERVICE_KEY missing from .env'); process.exit(1); }
  const client = createClient(url, key);
  for (const [remote, local] of MAP) {
    const { data, error } = await client.from('shared_files').select('content, updated_at').eq('name', remote).maybeSingle();
    if (error) { console.error(`${remote}: ${error.message}`); process.exit(1); }
    if (!data) { console.error(`${remote}: NOT FOUND in shared_files`); process.exit(1); }
    const dest = path.join(__dirname, '..', 'prompts', local);
    fs.writeFileSync(dest, data.content, 'utf8');
    const sha = crypto.createHash('sha256').update(data.content, 'utf8').digest('hex');
    console.log(`${local}  ${data.content.length} chars  sha256=${sha.slice(0, 16)}  (updated ${data.updated_at})`);
  }
})();
