'use strict';
// =====================================================================
// Live repro — the Master-Intake must CALL intake_complete at the hand-off,
// not narrate it in prose.
// =====================================================================
// Bug (2026-07-17): a real design session ended a turn with "Let me draft the
// arc now" as plain TEXT and never called the intake_complete tool. The server
// only flips intake->architect on result.toolDetected (curriculum-designer.js
// :386), so no tool = no loader, no architect, dead stop.
//
// This replays a COMPLETED, SOURCE-LESS intake (all six hand-off fields
// covered, AC2 source-optional path) and checks whether the model calls
// intake_complete. Prose-only completion = the bug reproduced.
//
// FAITHFUL TO PROD: same model resolution as callModel (process.env.MODEL ||
// 'claude-opus-4-6'), the same INTAKE_COMPLETE_TOOL shape, tools passed WITHOUT
// tool_choice (the model decides — forcing it would defeat the test), and the
// same intake context block (scope only, no raw source) that
// buildDesignContextBlock builds for the intake stage.
//
// NON-STREAMING on purpose: streamWithToolDetection is already proven to catch
// a tool_use block whether or not text precedes it, so the only open question
// is the model's DECISION to call the tool. A plain messages.create surfaces
// that in response.content without the SSE plumbing.
//
// NOT in the deploy gate: hits the paid Anthropic API. Run manually:
//   ALLOW_LIVE_TESTS=1 node tests/live_intake_complete_tool.js [runs]
//   (optionally: MODEL=claude-sonnet-4-6 ALLOW_LIVE_TESTS=1 node ...  to match prod)
// =====================================================================
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk').default;

if (process.env.ALLOW_LIVE_TESTS !== '1') {
  console.log('SKIP: set ALLOW_LIVE_TESTS=1 to run (hits the paid Anthropic API).');
  process.exit(0);
}
if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'your-api-key-here') {
  console.error('Missing ANTHROPIC_API_KEY in .env');
  process.exit(2);
}

const RUNS = Math.max(1, parseInt(process.argv[2], 10) || 5);
const MODEL = process.env.MODEL || 'claude-opus-4-6'; // matches callModel()
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Verbatim from lib/curriculum-designer.js (bare signal tool — empty schema).
const INTAKE_COMPLETE_TOOL = {
  name: 'intake_complete',
  description:
    'Call this ONLY when the six-field intake summary has been delivered and '
    + 'elicitation is complete. It hands the learner to the Master-Architect and '
    + 'is a one-way door — never call it in the same turn as a question.',
  input_schema: { type: 'object', properties: {}, additionalProperties: false },
};

// Intake system prompt = published prompt + intake context block (scope only,
// source_material null — the AC2 source-less path buildDesignContextBlock builds
// for the intake stage with includeSource=false).
const basePrompt = fs.readFileSync(path.join(__dirname, '..', 'prompts', 'agent_master_intake.md'), 'utf8');
const context = {
  project_id: 'repro-project',
  scope_description: 'Commercial display sales — getting combat-ready for a new sales job.',
  source_material: null, // SOURCE-LESS on purpose (Taylor's ask)
  prior_draft: null,
};
const systemPrompt = basePrompt
  + `\n\n--- DESIGN CONTEXT ---\n${JSON.stringify(context, null, 2)}\n--- END OF DESIGN CONTEXT ---`;

// A COMPLETED source-less intake: all six hand-off fields are covered by the
// time the array ends on the learner's timeline answer, so the model's NEXT
// turn should be the six-field summary + reserved closing line + the tool call.
const messages = [
  { role: 'user', content: 'Begin.' },
  { role: 'assistant', content: "Before your first session, we're going to lay out this project together — what you're after, what done looks like, and the path to get there. So: what's bringing you here?" },
  { role: 'user', content: "I just started a job selling commercial displays — big digital signage for storefronts and offices. I want to walk in Monday combat-ready: confident, able to actually run the upgrade conversation instead of freezing." },
  { role: 'assistant', content: 'Got it. Is there any material this is built on — a product catalog, a sales playbook, training docs — or is this coming from the job itself?' },
  { role: 'user', content: "No materials, nothing uploaded. It's all from the job and what I can figure out. Learning it from scratch." },
  { role: 'assistant', content: "That's fine — we can build it from your own reasoning. When you picture 'combat-ready,' what does that actually look like in front of a customer? What would you be able to do that you can't yet?" },
  { role: 'user', content: "Walk in confident, handle the upgrade conversation — move someone from a basic display to a premium one without it feeling pushy — and quickly read who I'm actually talking to so I pitch the right thing." },
  { role: 'assistant', content: 'Say I handed you a hesitant customer eyeing the cheapest model. Concretely, what would a successful version of you do in that moment?' },
  { role: 'user', content: "Ask what they're using the display for, surface the cost of the cheap one failing in that use, and frame the premium as the safer bet for their situation — not just 'it's better.'" },
  { role: 'assistant', content: "Good — that's a real standard. Last thing: what rhythm can you actually give this, and is anything driving the calendar?" },
  { role: 'user', content: '15 minutes a day, every day, for 7 days. I want to be ready by the time I start really pitching next week.' },
];

async function runOnce(i) {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 8192,
    system: systemPrompt,
    messages,
    tools: [INTAKE_COMPLETE_TOOL], // NO tool_choice — the model decides (matches callModel)
  });
  const toolCalled = res.content.some((b) => b.type === 'tool_use' && b.name === 'intake_complete');
  const textBlock = res.content.find((b) => b.type === 'text');
  const text = textBlock ? textBlock.text.replace(/\s+/g, ' ').trim() : '';
  console.log(
    `run ${i + 1}: ${toolCalled ? 'TOOL ✅' : 'NO-TOOL ❌'}  stop=${res.stop_reason}\n`
    + `        text: ${text.slice(0, 140)}${text.length > 140 ? '…' : ''}`
  );
  return toolCalled;
}

(async () => {
  console.log(`Model: ${MODEL}   Runs: ${RUNS}   (source-less intake, all six fields covered)\n`);
  let called = 0;
  for (let i = 0; i < RUNS; i++) {
    try {
      if (await runOnce(i)) called += 1;
    } catch (e) {
      console.error(`run ${i + 1}: ERROR ${e.message}`);
    }
  }
  const pass = called === RUNS;
  console.log(
    `\nRESULT: ${called}/${RUNS} runs called intake_complete.`
    + (pass
      ? '  PASS — the hand-off fires reliably.'
      : '  ❌ the bug reproduces on the misses above — the model completed in prose without the tool.')
  );
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error('ERROR:', e.message); process.exit(2); });
