require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const Anthropic = require('@anthropic-ai/sdk');
const { createClient } = require('@supabase/supabase-js');
const { buildMisconceptionCards } = require('../../lib/misconception-cards');
const SID = 'probe-v2-49667e77-1654-4044-9f33-5812a1881d2f';
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const callModelWithTool = async (system, messages, tool, opts = {}) =>
  anthropic.messages.create({
    model: opts.model || 'claude-sonnet-4-6',
    max_tokens: opts.max_tokens || 800,
    system: [{ type: 'text', text: system }],
    messages, tools: [tool], tool_choice: { type: 'tool', name: tool.name },
  });

(async () => {
  const { data: s } = await sb.from('sessions')
    .select('probe_principle_gaps,material_id').eq('session_id', SID).single();
  const { data: msgs } = await sb.from('messages')
    .select('id,role,content').eq('session_id', SID).order('id');
  // The scan that produced the report ended at turn 17332.
  const transcript = msgs.filter((m) => m.id <= 17332);
  const cards = await buildMisconceptionCards({
    gaps: s.probe_principle_gaps, materialId: s.material_id,
    callModelWithTool, sessionId: 'replay', transcript,
  });
  const WATCH = new Set(['P4', 'P7', 'P9']);
  console.log('principle | kind          | label');
  console.log('----------|---------------|------------------------------');
  for (const c of cards) {
    const flag = WATCH.has(c.principle_id) ? ' <<<' : '';
    console.log(`${(c.principle_id||'').padEnd(9)} | ${(c.kind||'').padEnd(13)} | ${c.label || '(none)'}${flag}`);
  }
  const misc = cards.filter((c) => c.kind === 'misconception');
  console.log(`\nmisconception cards: ${misc.length} (was 5)`);
  const byTurn = {};
  for (const c of misc) if (c.quote_turn) (byTurn[c.quote_turn] ||= []).push(c.principle_id);
  console.log('duplicate quote turns:', JSON.stringify(
    Object.fromEntries(Object.entries(byTurn).filter(([, v]) => v.length > 1))));
  for (const c of misc) if (WATCH.has(c.principle_id)) {
    console.log(`\n!! ${c.principle_id} STILL A MISCONCEPTION: ${c.label}\n   ${c.explanation}`);
  }
})();
