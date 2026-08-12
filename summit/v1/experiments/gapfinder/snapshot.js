#!/usr/bin/env node
// snapshot.js — pull one real probe session into a local fixture so replays are
// offline, reproducible, and independent of live DB state.
//
// READ-ONLY. Touches nothing but SELECTs. Writes only to fixtures/.
//
//   node experiments/gapfinder/snapshot.js <session_id>
//
// Produces fixtures/<session_id>.json:
//   { sessionId, materialId, probeConfig, payload, messages: [{id, role, content, timestamp}] }
//
// The payload is stored RAW (with the answer key). replay.js seals it through
// the production sealProberPayload() before it can reach a model — same
// chokepoint the server uses. Never hand the raw payload to a model.
// AUDIT: fixture files therefore contain the answer key. They are gitignored.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const SESSION_ID = process.argv[2] || 'probe-v2-d82ba0fd-6fc3-4af1-bcdf-8a166b0ed2ce';
const OUT_DIR = path.join(__dirname, 'fixtures');

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_KEY required in .env');
  const sb = createClient(url, key);

  const { data: session, error: sErr } = await sb
    .from('sessions')
    .select('session_id, material_id, phase, probe_completion, created_at')
    .eq('session_id', SESSION_ID)
    .single();
  if (sErr) throw new Error(`session fetch failed: ${sErr.message}`);

  const { data: rows, error: mErr } = await sb
    .from('messages')
    .select('id, role, content, timestamp, agent, system_prompt_chars')
    .eq('session_id', SESSION_ID)
    .order('id', { ascending: true });
  if (mErr) throw new Error(`messages fetch failed: ${mErr.message}`);

  const { data: material, error: pErr } = await sb
    .from('probe_materials')
    .select('material_id, title, probe_payload, probe_config, report_mode')
    .eq('material_id', session.material_id)
    .single();
  if (pErr) throw new Error(`material fetch failed: ${pErr.message}`);

  const snapshot = {
    capturedAt: new Date().toISOString(),
    sessionId: session.session_id,
    materialId: session.material_id,
    materialTitle: material.title,
    reportMode: material.report_mode,
    probeConfig: material.probe_config,
    payload: material.probe_payload,
    systemPromptChars: rows.find((r) => r.system_prompt_chars)?.system_prompt_chars ?? null,
    messages: rows.map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      timestamp: r.timestamp,
    })),
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = path.join(OUT_DIR, `${SESSION_ID}.json`);
  fs.writeFileSync(out, JSON.stringify(snapshot, null, 2));
  console.log(`snapshot → ${out}`);
  console.log(`  messages: ${snapshot.messages.length}`);
  console.log(`  material: ${snapshot.materialTitle} (${snapshot.materialId})`);
  console.log(`  logged system_prompt_chars: ${snapshot.systemPromptChars}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
