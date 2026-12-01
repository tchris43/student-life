#!/usr/bin/env node
// code-review-try — write a coding review for a recording on disk, without any session (2026-12-01).
//
//   node tools/code-review-try.js <code.py> <recording.jsonl.gz> [--starter <file>] [--problem <file>] --dry
//       free: mock model, prints the review
//   node tools/code-review-try.js <code.py> <recording.jsonl.gz> [--starter <file>] [--problem <file>] --yes-paid
//       PAID (one Sonnet call, ~$0.05-0.20; two if the first answer is refused): prints the review
//       and the tokens used. Needs ANTHROPIC_API_KEY (read from .env). Stores NOTHING anywhere.
//
// Example (the made-up roster fixture that starts from a professor's starter file):
//   node tools/code-review-try.js tests/fixtures/code-recording/roster/roster.py
//     tests/fixtures/code-recording/roster/roster.recording.jsonl.gz
//     --starter tests/fixtures/code-recording/roster/roster_starter.py
//     --problem tests/fixtures/code-recording/roster/roster_starter.py --dry
'use strict';

const fs = require('fs');
const path = require('path');

const V1 = path.join(__dirname, '..');
function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: code-review-try.js <code> <recording.gz> [--starter f] [--problem f] (--dry | --yes-paid)');
  process.exit(2);
}

(async () => {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const pos = args.filter((a, i) => !a.startsWith('--') && !['--starter', '--problem'].includes(args[i - 1]));
  const [codePath, recPath] = pos;
  const dry = args.includes('--dry');
  const paid = args.includes('--yes-paid');
  if (!codePath || !recPath) usage('which code file and recording?');
  if (dry === paid) usage('pass exactly one of --dry (free) or --yes-paid (costs money; Taylor approves first)');
  if (dry) process.env.TEST_MOCK_ANTHROPIC = '1';
  else require('dotenv').config({ path: path.join(V1, '.env') });

  const { readRecording, candidateCodeMoves } = require(path.join(V1, 'lib/coding-review/index.js'));
  const { checkUpload } = require(path.join(V1, 'lib/coding-review/upload-check.js'));
  const { writeReview } = require(path.join(V1, 'lib/coding-review/review.js'));
  const fileName = path.basename(codePath);
  const starters = opt('--starter') ? { [fileName]: fs.readFileSync(opt('--starter'), 'utf8') } : {};
  const problem = opt('--problem') ? fs.readFileSync(opt('--problem'), 'utf8') : '';
  const recording = readRecording(fs.readFileSync(recPath), { starters });
  const check = checkUpload(recording, fileName, fs.readFileSync(codePath, 'utf8'));
  if (!check.ok) { console.error('upload check refused:', check.message); process.exit(1); }
  const moves = candidateCodeMoves(recording, fileName);

  const usageRows = [];
  const gw = require(path.join(V1, 'lib/ai-gateway.js'));
  const callModelWithTool = async (...a) => {
    const r = await gw.callModelWithTool(...a);
    if (r && r.usage) usageRows.push(r.usage);
    return r;
  };
  const review = await writeReview({ problem, recording, fileName, moves, sessionId: 'code-review-try' }, { callModelWithTool });

  for (const m of review.moves) {
    console.log(`\n[${m.id} ${m.at}${m.key ? ' KEY' : ''}] ${m.label}: ${m.what}`);
    if (m.why) console.log(`   why: ${m.whyParts.map((p) => (p.kind === 'snapshot' ? `<code @${p.moment}>` : p.text)).join('')}`);
  }
  const pts = (t, l) => {
    console.log(`\n${t}`);
    for (const p of l) console.log(`  - ${typeof p === 'string' ? p : `${p.text} (${p.moves.join(', ')})`}`);
  };
  pts('WENT WELL', review.went_well);
  pts('DO BETTER', review.do_better);
  pts('INPUTS NOT HANDLED YET', review.not_handled);
  const tin = usageRows.reduce((s, u) => s + (u.input_tokens || 0), 0);
  const tout = usageRows.reduce((s, u) => s + (u.output_tokens || 0), 0);
  console.log(`\ncalls: ${usageRows.length}  tokens in/out: ${tin}/${tout}  model: ${review.model}`);
  // Sonnet-class list price ($3 / $15 per million tokens): an estimate, not a bill.
  console.log(`estimated cost: $${((tin * 3 + tout * 15) / 1e6).toFixed(3)}`);
})().catch((e) => { console.error(e && e.message); process.exit(1); });
