// Repeats the misconception-card build over ONE recorded session N times and
// reports how often each principle comes back as a misconception.
//
// The card matcher is an LLM judgment, so a single green run proves nothing —
// the P9 defect this sweep exists to measure showed up in 1 run out of 4.
// Usage: node experiments/misconception/sweep_cards.js [runs]
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const Anthropic = require('@anthropic-ai/sdk');
const { createClient } = require('@supabase/supabase-js');
const { buildMisconceptionCards } = require('../../lib/misconception-cards');

const SID = 'probe-v2-49667e77-1654-4044-9f33-5812a1881d2f';
const SCAN_ENDS_AT = 17332; // the scan that produced the shipped report
const RUNS = Number(process.argv[2] || 8);

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const callModelWithTool = async (system, messages, tool, opts = {}) =>
  anthropic.messages.create({
    model: opts.model || 'claude-sonnet-4-6',
    max_tokens: opts.max_tokens || 800,
    system: [{ type: 'text', text: system }],
    messages,
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
  });

(async () => {
  const { data: s } = await sb.from('sessions')
    .select('probe_principle_gaps,material_id').eq('session_id', SID).single();
  const { data: msgs } = await sb.from('messages')
    .select('id,role,content').eq('session_id', SID).order('id');
  const transcript = msgs.filter((m) => m.id <= SCAN_ENDS_AT);

  const runs = await Promise.all(Array.from({ length: RUNS }, () =>
    buildMisconceptionCards({
      gaps: s.probe_principle_gaps,
      materialId: s.material_id,
      callModelWithTool,
      sessionId: 'sweep',
      transcript,
    })));

  const fired = {};
  const dupes = [];
  runs.forEach((cards, i) => {
    const misc = cards.filter((c) => c.kind === 'misconception');
    misc.forEach((c) => { fired[c.principle_id] = (fired[c.principle_id] || 0) + 1; });
    const byTurn = {};
    misc.forEach((c) => { if (c.quote_turn) (byTurn[c.quote_turn] ||= []).push(c.principle_id); });
    Object.entries(byTurn).filter(([, v]) => v.length > 1)
      .forEach(([t, v]) => dupes.push(`run ${i + 1}: turn ${t} -> ${v.join('+')}`));
    console.log(`run ${String(i + 1).padStart(2)}: ${misc.length} card(s)  [${misc.map((c) => c.principle_id).join(' ') || '-'}]`);
  });

  console.log(`\nprinciple | fired / ${RUNS} runs`);
  for (const [p, n] of Object.entries(fired).sort()) {
    console.log(`  ${p.padEnd(7)} | ${n}/${RUNS}${p === 'P8' ? '   (genuine — expected to fire)' : '   <<< WATCHED'}`);
  }
  console.log('\nduplicate quote turns:', dupes.length ? dupes.join('; ') : 'none');
})();
