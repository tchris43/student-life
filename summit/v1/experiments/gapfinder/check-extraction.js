#!/usr/bin/env node
/**
 * check-extraction.js — read-only quality check on the `established` extraction.
 *
 * The re-asking fix feeds the Gap-Finder a list of what the learner already
 * established, built by the post-turn Haiku classifier. If that list is wrong,
 * everything downstream is theatre: a MISSED claim leaves the re-ask unblocked,
 * and a HALLUCINATED claim is worse — it suppresses a legitimate question and
 * the learner is marked as having produced something they never said.
 *
 * This replays the classifier over turns already recorded from real scans. It
 * calls Anthropic (Haiku) but touches nothing else: no session is created, no
 * prompt is published, nothing is written back to the database.
 *
 * Usage: node experiments/gapfinder/check-extraction.js <sessionId> [maxTurns]
 */
require('dotenv').config();
const db = require('../../db');
const { PROBE_META_TOOL } = require('../../lib/probe-v2');

const EOL = String.fromCharCode(10);

// Mirrors CLASSIFY_PROMPT in lib/probe-v2.js. AUDIT: if that prompt changes and
// this copy does not, this check silently measures a classifier that is not the
// one running in production.
const { CLASSIFY_PROMPT } = (() => {
  const src = require('fs').readFileSync(require.resolve('../../lib/probe-v2'), 'utf8');
  const m = src.match(/const CLASSIFY_PROMPT = `([\s\S]*?)`;/);
  if (!m) throw new Error('could not lift CLASSIFY_PROMPT out of lib/probe-v2.js');
  return { CLASSIFY_PROMPT: m[1] };
})();

async function main() {
  const sessionId = process.argv[2];
  const maxTurns = Number(process.argv[3] || 40);
  if (!sessionId) { console.error('usage: check-extraction.js <sessionId> [maxTurns]'); process.exit(1); }

  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const session = await db.getSession(sessionId);
  if (!session) throw new Error(`session ${sessionId} not found`);
  const msgs = session.messages || [];
  const materialId = session.meta && session.meta.materialId;
  let payload = null;
  if (materialId) payload = await db.getProbePayload(materialId).then((r) => r && r.payload).catch(() => null);
  const principleList = payload && Array.isArray(payload.principle_hierarchy)
    ? payload.principle_hierarchy.map((p) => `${p.id}: ${p.label || p.name || p.principle || ''}`).join(EOL)
    : '(principle list unavailable — extraction is judged on the learner text alone)';

  // Pair each assistant turn with the learner message immediately before it.
  const pairs = [];
  for (let i = 1; i < msgs.length; i++) {
    if (msgs[i].role === 'assistant' && msgs[i - 1].role === 'user') {
      const learner = String(msgs[i - 1].content || '').trim();
      const agent = String(msgs[i].content || '').trim();
      if (learner && agent) pairs.push({ learner, agent });
    }
  }

  console.log(`session ${sessionId} — ${pairs.length} learner/agent pairs, checking ${Math.min(pairs.length, maxTurns)}`);
  console.log('='.repeat(78));

  let totalIn = 0, totalOut = 0, empties = 0;
  for (const [i, p] of pairs.slice(0, maxTurns).entries()) {
    const res = await client.messages.create({
      model: process.env.PROBE_CLASSIFIER_MODEL || 'claude-haiku-4-5',
      max_tokens: 400,
      system: CLASSIFY_PROMPT,
      tools: [PROBE_META_TOOL],
      tool_choice: { type: 'tool', name: PROBE_META_TOOL.name },
      messages: [{ role: 'user', content: `<principles>${principleList}</principles>

<learner>${p.learner}</learner>

<scanner_reply>${p.agent}</scanner_reply>` }],
    });
    totalIn += res.usage.input_tokens; totalOut += res.usage.output_tokens;
    const out = (res.content.find((b) => b.type === 'tool_use') || {}).input || {};
    const claims = Array.isArray(out.established) ? out.established : [];
    if (!claims.length) empties++;

    console.log(`${EOL}[${i + 1}] ${out.principle_id || '?'} · ${out.probe_type || '?'}`);
    console.log(`  LEARNER SAID: ${p.learner.replace(/\s+/g, ' ').slice(0, 300)}`);
    console.log(`  EXTRACTED:${claims.length ? EOL + claims.map((c) => `    - ${c}`).join(EOL) : ' (nothing)'}`);
  }

  // Haiku 4.5 list pricing: $1/Mtok in, $5/Mtok out.
  const cost = (totalIn / 1e6) * 1 + (totalOut / 1e6) * 5;
  console.log(`${EOL}${'='.repeat(78)}`);
  console.log(`turns with NO claims extracted: ${empties}/${Math.min(pairs.length, maxTurns)}`);
  console.log(`tokens in=${totalIn} out=${totalOut} — approx $${cost.toFixed(4)}`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
