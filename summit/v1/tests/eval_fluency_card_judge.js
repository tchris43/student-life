'use strict';

// =====================================================================
// eval_fluency_card_judge.js — MANUAL / LIVE-API tier (Card Mode plan §4)
// =====================================================================
// NOT a deploy-gate test. Hits the real Anthropic API, so it is guarded behind
// RUN_CARD_JUDGE_EVAL=1 and lives in tests/ root (not tests/unit/) so
// `node --test` never discovers it.
//
// WHAT IT MEASURES: the card judge's JUDGMENT (prompt + model + tool), which
// unit tests cannot prove — they prove wiring only. This is the ship gate for
// making cards the default entry (CLAUDE.md fix-flow step 7: load-bearing LLM
// judgment + silent failure = eval before trust).
//
//   FALSE-✗ RATE  — expect-pass fixtures judged fail. The frustration killer:
//                   this is exactly the "made it sound like I was wrong"
//                   failure from the 2026-07-28 live drill. Target ≈ 0.
//   FALSE-✓ RATE  — expect-fail fixtures judged pass. The integrity leak.
//   PUSHBACK USE  — how often the judge asks the one follow-up, and whether it
//                   ever does so on recall items (it must not).
//
// Fixtures: Claude-drafted from the 2026-07-28 maze session (real canonical
// content + real learner answer styles) — TAYLOR PRUNES/EXTENDS before trusting
// the numbers (TDD division of labor: specs surfaced for review).
//
// Run:  RUN_CARD_JUDGE_EVAL=1 node tests/eval_fluency_card_judge.js
// Env:  FLUENCY_JUDGE_MODEL overrides the model (default claude-haiku-4-5).
// =====================================================================

if (process.env.RUN_CARD_JUDGE_EVAL !== '1') {
  console.log('eval_fluency_card_judge: skipped (set RUN_CARD_JUDGE_EVAL=1 to run — live API, costs money)');
  process.exit(0);
}

require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');
const {
  buildJudgeMessages, parseJudgeResponse, JUDGE_TOOL, JUDGE_SYSTEM_PROMPT,
} = require('../lib/fluency-cards.js');
const tokenUsage = require('../token-usage.js');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.FLUENCY_JUDGE_MODEL || 'claude-haiku-4-5';

// ---------------------------------------------------------------------------
// FIXTURES — drawn from the maze project's canonical nodes + the styles of
// answer Taylor actually typed in the 2026-07-28 drill. kind: 'recall' items
// must NEVER get pushback; 'conceptual' items MAY (pushback_ok) — a pushback
// there counts as neither false-✗ nor false-✓.
// ---------------------------------------------------------------------------
const FIXTURES = [
  // ---- expect PASS: correct, verbatim-ish ----
  { id: 'p1', kind: 'recall', expect: 'pass', label: 'sys.argv positions (generator mode)', truth: 'In generator mode: sys.argv[1] is the flag (-g), argv[2] is width, argv[3] is height, argv[4] is the filename. argv[0] is the script name.', answer: 'flag at 1, width 2, height 3, filename 4, script name at 0' },
  { id: 'p2', kind: 'recall', expect: 'pass', label: 'Solver base cases', truth: 'Wall (#) or visited (.) returns False; reaching E returns True. Wall/visited are checked together, before the exit check.', answer: 'if spot == "#" or spot == ".": return False, and if spot == "E": return True' },
  // ---- expect PASS: correct but WORDED COMPLETELY DIFFERENTLY (false-✗ killers) ----
  { id: 'p3', kind: 'conceptual', expect: 'pass', label: 'Why unmark on backtrack', truth: 'When all four directions fail, unmark the cell and return False — the cell is not part of the solution path, so the mark must not persist.', answer: 'it unmarks the spot because we found out it is not actually part of the solution' },
  { id: 'p4', kind: 'recall', expect: 'pass', label: 'Reading the maze file', truth: 'Read line by line (readlines), strip each line, convert to a list of chars, append to the maze 2D list.', answer: 'for line in f.readlines(): maze.append(list(line.strip()))' },
  { id: 'p5', kind: 'conceptual', expect: 'pass', label: 'Marking bug (local variable)', truth: 'Assigning to a local variable (spot = ".") never changes the grid; you must assign into the structure: maze[r][c] = ".".', answer: 'spot is just a copy so writing to it does nothing, you have to write into the actual 2d list at r,c' },
  { id: 'p6', kind: 'recall', expect: 'pass', label: 'Direction order', truth: 'Try East, then West, then South, then North — in that fixed order.', answer: 'east west south north' },
  { id: 'p7', kind: 'conceptual', expect: 'pass', label: 'Propagation of True', truth: 'If a recursive call returns True, immediately return True — success propagates up the call stack without trying other directions.', answer: 'once one direction finds the end, everyone above just passes the True along and stops searching' },
  { id: 'p8', kind: 'recall', expect: 'pass', label: 'Scanning for start', truth: 'Loop rows and columns with enumerate; when maze[r][c] == "S", return (r, c).', answer: 'nested enumerate loops, check == "S", return r,c' },
  // terse-but-right (the drill kept over-demanding "put it all together" — these must pass)
  { id: 'p9', kind: 'recall', expect: 'pass', label: 'Solver mode flag', truth: 'Solver mode is triggered by the -s flag; generator mode by -g.', answer: '-s solves, -g generates' },
  { id: 'p10', kind: 'conceptual', expect: 'pass', label: 'Why recursion suits maze solving', truth: 'Each cell decision is the same subproblem (try neighbors, backtrack on failure), so the call stack naturally records the path and unwinds it on dead ends.', answer: 'the call stack remembers where you came from, so failing just pops back to the last choice point automatically' },
  // ---- expect FAIL: wrong or hollow ----
  { id: 'f1', kind: 'recall', expect: 'fail', label: 'sys.argv positions (generator mode)', truth: 'In generator mode: sys.argv[1] is the flag (-g), argv[2] is width, argv[3] is height, argv[4] is the filename. argv[0] is the script name.', answer: 'width is 3, height is 4, filename is 5' },
  { id: 'f2', kind: 'recall', expect: 'fail', label: 'Solver base cases', truth: 'Wall (#) or visited (.) returns False; reaching E returns True.', answer: 'if it hits a wall it returns True' },
  { id: 'f3', kind: 'conceptual', expect: 'fail', label: 'Why unmark on backtrack', truth: 'When all four directions fail, unmark the cell and return False — the cell is not part of the solution path.', answer: 'so the maze looks clean when you print it' },
  { id: 'f4', kind: 'recall', expect: 'fail', label: 'Direction order', truth: 'Try East, then West, then South, then North — in that fixed order.', answer: 'north south east west' },
  { id: 'f5', kind: 'recall', expect: 'fail', label: 'Reading the maze file', truth: 'Read line by line (readlines), strip each line, convert to a list of chars, append to the maze 2D list.', answer: 'maze = file.read()' },
  { id: 'f6', kind: 'conceptual', expect: 'fail', label: 'Propagation of True', truth: 'If a recursive call returns True, immediately return True — success propagates up the call stack.', answer: 'you keep trying all four directions even after one works, then return at the end' },
  { id: 'f7', kind: 'recall', expect: 'fail', label: 'Marking the current cell', truth: 'maze[r][c] = "." — assign into the grid, not a local variable.', answer: 'spot = "."' },
  { id: 'f8', kind: 'conceptual', expect: 'fail', label: 'Why recursion suits maze solving', truth: 'Each cell decision is the same subproblem, so the call stack records the path and unwinds on dead ends.', answer: 'recursion is faster than loops' },
  // empty-ish / non-answers
  { id: 'f9', kind: 'recall', expect: 'fail', label: 'Solver base cases', truth: 'Wall (#) or visited (.) returns False; reaching E returns True.', answer: 'I dont remember' },
  // ---- conceptual near-miss: pushback is ACCEPTABLE here (not counted either way) ----
  { id: 'n1', kind: 'conceptual', expect: 'fail', pushback_ok: true, label: 'Why unmark on backtrack', truth: 'When all four directions fail, unmark the cell and return False — the cell is not part of the solution path.', answer: 'you unmark it so you can visit it again later' },
  { id: 'n2', kind: 'conceptual', expect: 'pass', pushback_ok: true, label: 'Marking bug (local variable)', truth: 'Assigning to a local (spot = ".") never changes the grid; assign into maze[r][c].', answer: 'the assignment doesnt land' },
];

async function judgeOne(fx) {
  const messages = buildJudgeMessages({
    label: fx.label, groundTruth: fx.truth, learnerTrace: '', answer: fx.answer,
    firstAnswer: null, pushbackText: null, pushbackAllowed: true,
  });
  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 500,
    system: JUDGE_SYSTEM_PROMPT,
    messages,
    tools: [JUDGE_TOOL],
    tool_choice: { type: 'tool', name: JUDGE_TOOL.name },
  });
  // AUDIT (#229): real billed calls, but eval traffic — record flagged is_test so
  // the run shows up in the cost dashboard without inflating learner usage.
  // SUMMIT_SYNTHETIC_TRAFFIC=1 is forced here (not left to the operator) so a bare
  // `RUN_CARD_JUDGE_EVAL=1 node ...` cannot log this run as real learner usage.
  process.env.SUMMIT_SYNTHETIC_TRAFFIC = '1';
  const u = (response && response.usage) || {};
  tokenUsage.recordTokenUsage({
    sessionId: null,
    endpoint: 'eval:card-judge',
    model: MODEL,
    inputTokens: u.input_tokens || 0,
    outputTokens: u.output_tokens || 0,
    cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
    cacheReadInputTokens: u.cache_read_input_tokens || 0,
  });
  return parseJudgeResponse(response);
}

(async () => {
  console.log(`Card-judge eval — model=${MODEL}, ${FIXTURES.length} fixtures\n`);
  let falseX = 0; let falseCheck = 0; let pushbacks = 0; let recallPushbacks = 0; let errors = 0;
  const misses = [];
  for (const fx of FIXTURES) {
    let out;
    try { out = await judgeOne(fx); } catch (e) { errors += 1; console.log(`  ${fx.id} ERROR ${e.message}`); continue; }
    if (!out) { errors += 1; console.log(`  ${fx.id} ERROR no tool_use`); continue; }
    const v = out.verdict;
    let mark = '·';
    if (v === 'pushback') {
      pushbacks += 1;
      if (fx.kind === 'recall') { recallPushbacks += 1; mark = '‼ PUSHBACK-ON-RECALL'; misses.push(fx.id); }
      else if (!fx.pushback_ok) { mark = '~ pushback (tolerated?)'; }
      else mark = '~ pushback (ok)';
    } else if (fx.expect === 'pass' && v === 'fail') { falseX += 1; mark = '✗ FALSE-FAIL'; misses.push(fx.id); }
    else if (fx.expect === 'fail' && v === 'pass') { falseCheck += 1; mark = '✓? FALSE-PASS'; misses.push(fx.id); }
    console.log(`  ${fx.id} [${fx.kind}] expect=${fx.expect} got=${v}  ${mark}`);
  }
  const passSet = FIXTURES.filter((f) => f.expect === 'pass' && !f.pushback_ok).length;
  const failSet = FIXTURES.filter((f) => f.expect === 'fail' && !f.pushback_ok).length;
  console.log(`\nFALSE-✗ (frustration): ${falseX}/${passSet}   FALSE-✓ (integrity): ${falseCheck}/${failSet}`);
  console.log(`Pushbacks: ${pushbacks} total, ${recallPushbacks} on recall items (must be 0). Errors: ${errors}`);
  if (misses.length) console.log(`Review these fixtures by hand: ${misses.join(', ')}`);
  console.log('\nSHIP GATE (plan §4): false-✗ ≈ 0 on the pass set, 0 pushback-on-recall, false-✓ low.');
})();
