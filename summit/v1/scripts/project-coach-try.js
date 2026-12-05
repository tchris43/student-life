#!/usr/bin/env node
// Project coach timing run (#397): one MADE-UP project chat through the watch coach with
// REAL Jev. No database, no student data — rows are printed, not written.
//
//   node scripts/project-coach-try.js            dry: shows the plan, calls nothing
//   node scripts/project-coach-try.js --yes-paid  real Jev calls (needs TYPESAFE_API_KEY in .env)
//
// Prints, per learner turn: the move code picked, the gate result, and each Jev call's time.
'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { jevAsk } = require('../lib/jev.js');
const { observeTurn } = require('../lib/coach/project-coach-watch.js');

// Made-up principle (Scott's closing-the-books example, #380) and a made-up learner.
const unit = {
  unit_id: 'u1',
  canonical_branch: { reasoning: 'Closing carries this year into next: net income closes into retained earnings, ending retained earnings becomes next year\'s opening balance, and ending cash lands on the balance sheet.' },
  scoring_path: [
    { kind: 'derivable', step_key: 's1', element: 'net income at year end', canonical: 'Net income closes into retained earnings.' },
    { kind: 'derivable', step_key: 's2', element: "this year's ending retained earnings", canonical: "Ending retained earnings is next year's opening retained earnings." },
    { kind: 'derivable', step_key: 's3', element: 'ending cash', canonical: 'Ending cash lands on the balance sheet.' },
  ],
};
const master = { curriculum: [{ session_index: 1, units: ['u1'] }], decomposition: [unit] };
const chat = [
  ['⟦1/1⟧ The shop closes its books on Dec 31. What happens to the year\'s net income?', 'I think the profit just goes into retained earnings when they close.'],
  ['⟦1/1⟧ You said "the profit just goes into retained earnings". Now look at this year\'s ending retained earnings. How does that relate to what you\'ve built?', 'um it stays there? not sure'],
  ['⟦1/1⟧ Right, and the books open again on Jan 1. Where does that number go?', 'Oh, the ending retained earnings becomes the opening retained earnings next year, because the profit was closed into it.'],
  ['⟦1/1⟧ Good. Now ending cash. How does that fit with income closing into retained earnings and carrying into next year?', 'Ending cash goes on the balance sheet too, so the balance sheet carries both the retained earnings and the cash into the new year.'],
];

async function main() {
  const paid = process.argv.includes('--yes-paid');
  if (!paid) {
    console.log(`DRY RUN: ${chat.length} learner turns, about 3 Jev calls each. Add --yes-paid to call Jev.`);
    return;
  }
  const rows = [];
  const db = {
    getLatestProjectCoachTurn: async () => [...rows].reverse().find((r) => r.state) || null,
    insertProjectCoachTurn: async (r) => { rows.push(r); return true; },
  };
  const messages = [];
  for (let i = 0; i < chat.length; i++) {
    const [tutor, learner] = chat[i];
    messages.push({ role: 'assistant', content: tutor }, { role: 'user', content: learner });
    const reply = (chat[i + 1] && chat[i + 1][0]) || '⟦1/1⟧ Put it all together: how do those three fit into one story of closing the year?';
    const r = await observeTurn({ sessionId: 'try', messages: [...messages], reply, master, sessionIndex: 1 }, { jevAsk, db });
    console.log(`\nTURN ${i + 1}  total ${r.latency_ms} ms${r.error ? '  ERROR ' + r.error : ''}`);
    for (const c of r.jev_calls || []) console.log(`  jev ${c.request.padEnd(6)} ${c.questions} questions  ${c.latency_ms} ms  model ${c.model_reported || c.model}`);
    if (r.move) console.log(`  move ${r.move.kind} ${r.move.step_key || ''}  linked ${r.move.counts.linked}/${r.move.counts.n}`);
    if (r.reads) console.log(`  reads ${JSON.stringify(r.reads.reader)}`);
    if (r.gate) console.log(`  gate ${JSON.stringify(r.gate.answers)} failures=${JSON.stringify(r.gate.failures)}`);
  }
}

main().catch((e) => { console.error(e && (e.reason || e.message)); process.exit(1); });
