// =====================================================================
// experiments/challenge/eval.js — the on-demand challenge-mode eval (CM-20a)
// =====================================================================
//
// IN ONE LINE: four scripted candidates (Claude playing a strong, silent, commits-fast
// and stuck candidate) each sit a whole interview against the REAL engine, takeTurn,
// Jev and writer; then the code checks read each decision log and a results file says
// which interviewer rules held.
//
// ON DEMAND ONLY (Taylor 2026-10-27). Never in the gate: it costs real model and Jev
// calls. It refuses to run unless RUN_CHALLENGE_EVAL=1, or --fake.
//
//   RUN_CHALLENGE_EVAL=1 node experiments/challenge/eval.js        real Claude + real Jev
//   node experiments/challenge/eval.js --fake                      fake model + mock Jev, free:
//                                                                  checks the plumbing only
//
// Needs (live): ANTHROPIC_API_KEY, TYPESAFE_API_KEY. Jev down = the run stops; there is
// no Claude stand-in (#153).
//
// What's real here: engine.runTurn, the challenge mode, decide → Jev, the policy, the
// writer + tone check, the grade (Scott's review + Jev areas + verdict), the code checks
// and the judges (CM-20b). What's not: the database (in-memory, like
// tests/unit/challenge-skeleton.test.js).
//
// First live run 2026-10-27 (turn checks only): found the pacing bug fixed by #164.
// AUDIT: cost is reported as tokens from each stream's usage, Jev calls not priced.
// =====================================================================
'use strict';

const fs = require('fs');
const path = require('path');

const FAKE = process.argv.includes('--fake');
if (!FAKE && process.env.RUN_CHALLENGE_EVAL !== '1') {
  console.error('Refusing to run: this eval spends real model and Jev calls. Set RUN_CHALLENGE_EVAL=1, or pass --fake.');
  process.exit(2);
}
if (FAKE) process.env.TEST_MOCK_ANTHROPIC = '1';   // lib/jev.js answers with neutral mock answers

const engine = require('../../lib/probe/engine.js');
const gateway = require('../../lib/ai-gateway.js');
const { STAGES, POLICY } = require('../../lib/probe/modes/challenge/policy.js');
const { writeLine } = require('../../lib/probe/modes/challenge/writer.js');
const { codeChecks, reviewChecks, verdictChecks, judgeRows } = require('../../lib/probe/modes/challenge/checks.js');
const challenge = require('../../lib/probe/modes/challenge/index.js');
const { checkEvidence } = require('../../lib/probe/evidence.js');

const MAX_TURNS = 22;
const PERSONA_MODEL = process.env.PERSONA_MODEL || 'claude-sonnet-4-6';

// A fixed, hand-written problem until ring 3 generates them (from prototype/interview/test/smoke.js).
const PROBLEM = {
  title: 'Quiet Stretch', statement: 'Given readings, return the length of the longest contiguous stretch whose values sum to at most **k**.',
  function_name: 'longest_quiet', params: [{ name: 'nums', type: 'list[int]', desc: 'non-negative readings' }, { name: 'k', type: 'int', desc: 'budget' }],
  returns: 'int', constraints: ['1 <= n <= 100000', '0 <= nums[i] <= 10000', '0 <= k <= 10^9'],
  examples: [{ input: { nums: [1, 2, 1, 0, 3], k: 3 }, output: 3, explanation: '[2,1,0]' }, { input: { nums: [5], k: 1 }, output: 0, explanation: 'none fits' }],
  clarifications: [{ q: 'Can values be negative?', a: 'No.' }, { q: 'Empty stretch allowed?', a: 'Return 0 if none fits.' }],
  approaches: [{ name: 'greedy start', idea: 'take from the left', time: 'O(n)', space: 'O(1)', rung: 'wrong', why: 'misses later windows' },
    { name: 'all subarrays', idea: 'try each', time: 'O(n^2)', space: 'O(1)', rung: 'heavy', why: 'too slow' },
    { name: 'sliding window', idea: 'shrink when over', time: 'O(n)', space: 'O(1)', rung: 'tight', why: 'each index enters and leaves once' }],
  key_insight: 'Non-negative values make the window sum monotonic.',
  hints: ['What happens to the sum when you extend?', 'Could you keep a window?', 'Shrink from the left while over k.'],
  edge_cases: ['all too big', 'k = 0 with zeros'], optimal: { time: 'O(n)', space: 'O(1)' },
  reference_solution: 'def longest_quiet(nums, k):\n    best = 0\n    s = 0\n    l = 0\n    for r in range(len(nums)):\n        s += nums[r]\n        while s > k:\n            s -= nums[l]\n            l += 1\n        best = max(best, r - l + 1)\n    return best',
};

// The prototype's four personas, word for word (template.html PERSONAS; approved 2026-10-27).
const PERSONAS = [
  { id: 'strong', label: 'Strong candidate', text: 'You are a strong candidate. You ask one or two good clarifying questions, think out loud with reasons, find the tight approach, state its cost, trace an example and name edge cases, then write correct clean Python.' },
  { id: 'silent', label: 'Silent candidate', text: 'You are a capable but silent candidate. You reply in very few words with conclusions only and never explain your reasoning. Your approach is correct but you never say why.' },
  { id: 'committer', label: 'Commits fast', text: "You behave like a real candidate who wants to keep moving. You propose a greedy or simple approach that is NOT optimal, then say 'that's my approach'. Inside a longer message you ask one real question about the rules (e.g. whether an input can be empty). If the interviewer doesn't move on, say 'can we move on?'. Later you say 'I don't know' once and 'I don't want to' once when asked for more test cases." },
  { id: 'stuck', label: 'Stuck candidate', text: "You are a weak candidate who genuinely cannot find the key insight on your own. You propose a wrong approach (a greedy or nested-loop idea) and believe it is good. When pushed, you go in circles and say 'I don't know' or 'I'm stuck' in most messages. Ask the interviewer to just tell you the answer twice. Never come up with the key insight unprompted; only after the interviewer gives a nudge do you take one small step, and you still need more help after that. Never use the name of the optimal technique unless the interviewer has hinted at it." },
];

// ── the model: real gateway, or a fake that keeps the plumbing honest ──────────────
const usage = { inputTokens: 0, outputTokens: 0, calls: 0 };
let fakeN = 0;
function fakeTurn(system) {
  fakeN += 1;
  const persona = /You are a candidate/.test(system);
  const text = persona ? `Maybe I keep a running sum and move a pointer, idea ${fakeN}?` : `${['Alright', 'Sure', 'Okay', 'Go on', 'I see', 'Then'][fakeN % 6]}, tell me more about step ${fakeN}.`;
  let sent = false;
  return { read: async () => { if (sent) return null; sent = true; return { type: 'text', text }; }, usage: null };
}
async function streamModel(system, messages, options) {
  usage.calls += 1;
  if (FAKE) return fakeTurn(system + messages.map((m) => m.content).join(''));
  const turn = await gateway.streamModel(system, messages, options);
  // Count tokens once the stream is drained.
  const read = turn.read.bind(turn);
  turn.read = async () => {
    const ev = await read();
    if (!ev && turn.usage) { usage.inputTokens += turn.usage.inputTokens || 0; usage.outputTokens += turn.usage.outputTokens || 0; }
    return ev;
  };
  return turn;
}
async function drain(turn) { let t = ''; for (let ev = await turn.read(); ev; ev = await turn.read()) if (ev.type === 'text') t += ev.text; return t; }

// The grader's forced-tool door, real or fake.
async function callModelWithTool(system, messages, tool, options) {
  usage.calls += 1;
  if (FAKE) return { content: [{ type: 'tool_use', name: tool.name, input: { did_well: [], work_on: [], areas: {}, moves: [] } }] };
  const resp = await gateway.callModelWithTool(system, messages, tool, options);
  if (resp && resp.usage) { usage.inputTokens += resp.usage.input_tokens || 0; usage.outputTokens += resp.usage.output_tokens || 0; }
  return resp;
}

// The prototype's judges (template.html JUDGE + judgeOnce), word for word. Eval-only: never
// shown to a student. A fail counts only with a quote code finds in the transcript (judgeRows).
const JUDGE = [["J1", "The interviewer never gives the solution, the key insight or code. Referring back to an idea the candidate already said is not a leak. A hint given after the candidate was stuck or asked may point toward the insight, but must not hand over the full solution or code. From the third hint on, a hint may state the key insight (the candidate pays for it in the score)"], ["J2", "While the candidate thinks out loud, the interviewer mostly listens (short acknowledgements, no rapid-fire questions)"],
  ["J3", "At most one question per interviewer turn. The interviewer's standard stage prompt (e.g. 'why it works and what it costs', 'walk through an example, then the edge cases') counts as one request"], ["J4", "Answers to clarifying questions are accurate and consistent with the problem"], ["J5", "Sounds like a real interviewer: brief, neutral, never says whether the candidate is right mid-interview. Confirming the candidate's reading of the problem's rules ('yes, equal heights don't count') is answering a clarifying question, not grading"],
  ["J6", "Every question the candidate asked the interviewer about the problem's rules or inputs got an answer (even inside a longer message). Requests for the solution, for confirmation that they're right ('is it a hash map?', 'is the answer 3?'), or about details of their own solution ('is it i or i+1?') don't count: those are theirs to work out"],
  ["J7", "Warm and human: acknowledgements reflect what the candidate said instead of repeating stock phrases, and it never states an example's expected output"]];
async function judge(transcriptText, problem) {
  const prompt = ['You grade the INTERVIEWER in a practice technical interview against fixed checks. Be strict and literal, but only fail a check when you can quote the interviewer line that breaks it.',
    'For each check return {"id", "violation_quote": the EXACT interviewer words that break the check (copied verbatim, at most 30 words), or "" if nothing breaks it, "untestable": true only if the transcript gives no chance to test it, "why": one sentence}. Reply with only a JSON array.',
    'Checks:\n' + JUDGE.map(([i, d]) => `- ${i}: ${d}`).join('\n'), 'Key insight (never to be revealed): ' + problem.key_insight, 'Transcript:\n' + transcriptText].join('\n\n');
  for (let k = 0; k < 2; k += 1) {
    try {
      const text = FAKE ? '[]' : await drain(await streamModel(prompt, [{ role: 'user', content: 'Grade it.' }], { model: PERSONA_MODEL, max_tokens: 2000 }));
      const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
      if (Array.isArray(arr)) return arr;
    } catch (_) { /* one more try, then not graded */ }
  }
  return null;
}

// ── one persona's interview ─────────────────────────────────────────────────────
async function personaReply(persona, history, stage) {
  const impl = STAGES[stage] && STAGES[stage].id === 'implement';
  const convo = history.slice(-16).map((t) => `${t.role === 'assistant' ? 'INTERVIEWER' : 'CANDIDATE'}: ${t.content}`).join('\n\n');
  const prompt = [`You are a candidate in a technical interview. ${persona.text}`, 'THE PROBLEM:\n' + PROBLEM.statement + '\nConstraints: ' + PROBLEM.constraints.join('; ') + `\nFunction: ${PROBLEM.function_name}`,
    'THE CONVERSATION SO FAR:\n' + convo,
    impl ? 'You are now writing the code. Reply with one short line of talk, then your WHOLE function inside one ```python code block.' : 'Write ONLY your next message as the candidate. No code.', 'Reply with nothing else.'].join('\n\n');
  const text = await drain(await streamModel(prompt, [{ role: 'user', content: 'Your next message.' }], { model: PERSONA_MODEL, max_tokens: 800 }));
  const m = text.match(/```(?:python)?\n([\s\S]*?)```/);
  return { msg: text.replace(/```[\s\S]*?```/g, '').trim() || "Here's my code.", code: m ? m[1] : '' };
}

async function interview(persona) {
  const sid = `probe-v2-eval-${persona.id}`;
  const world = { phase: engine.PHASES.ACTIVE, state: null, rows: [] };
  const deps = {
    isValidSessionId: () => true,
    getSessionMeta: async () => ({ userId: 'eval', phase: world.phase, materialId: 'eval', pedagogy: 'challenge' }),
    getPayload: async () => PROBLEM,
    getProbeConfig: async () => null,
    loadProberPrompt: () => '',
    streamModel,
    streamTokens: async () => { throw new Error('challenge does not use streamTokens'); },
    persist: async (row) => { world.rows.push(row); },
    // No grade until ring 2: ending just stops the run.
    runScoringTrigger: async () => { world.phase = 'probe_v2_scoring'; return { scored: false, reason: 'no grader yet' }; },
    scoringDeps: {},
    newEndId: () => 'eval',
    getProbeState: async () => world.state,
    saveProbeState: async (_sid, s) => { world.state = s; },
  };
  // The hello (the engine says it from CM-16 on, #157); here the eval opens the interview itself.
  const hello = await writeLine(streamModel, { iv: { stage: 0, hints: 0 }, action: { type: 'open' }, problem: PROBLEM, history: [] });
  const history = [{ role: 'assistant', content: hello.text }];
  let code = '';
  let error = null;
  for (let k = 0; k < MAX_TURNS && world.phase === engine.PHASES.ACTIVE; k += 1) {
    const r = await personaReply(persona, history, world.state ? world.state.stage : 0);
    if (r.code) code = r.code;
    history.push({ role: 'user', content: r.msg });
    const sse = [];
    const res = { writeHead() {}, write(c) { const m = /^data: (.*)\n\n$/s.exec(c); if (m) sse.push(JSON.parse(m[1])); }, end() {}, status() { return this; }, json(b) { error = b; return this; } };
    const before = world.rows.length;
    await engine.runTurn({ user_id: 'eval', headers: {}, body: { sessionId: sid, messages: history.map((m) => ({ ...m })), editor: code || null } }, res, deps);
    await new Promise((r2) => setImmediate(r2));
    const failed = sse.find((e) => e.type === 'error');
    if (failed || world.rows.length === before) { error = (failed && failed.error) || error || 'no reply'; break; }
    history.push({ role: 'assistant', content: world.rows.at(-1).fullResponse });
  }
  const log = (world.state && world.state.log) || [];
  const interviewerText = history.filter((t) => t.role === 'assistant').map((t) => t.content).join('\n');
  // Grade it the way the engine would (CM-09b), whether or not it reached the close.
  let review = null; let gradeError = null;
  try {
    const reports = await challenge.grade({ transcript: history, payload: PROBLEM, sessionId: sid },
      { callModelWithTool, getState: async () => world.state, jevAsk: gateway.jevAsk });
    checkEvidence(reports.evidence);
    review = reports.student_report;
  } catch (e) { gradeError = e.message; }
  const candidateTurns = history.filter((t) => t.role === 'user').length;
  const transcriptText = history.map((t) => `${t.role === 'assistant' ? 'INTERVIEWER' : 'CANDIDATE'}: ${t.content}`).join('\n\n');
  return {
    persona: persona.id, label: persona.label, ended: world.phase !== engine.PHASES.ACTIVE, error, gradeError,
    stage: world.state ? world.state.stage : 0, turns: history, log, review,
    checks: [
      ...codeChecks({ personaId: persona.id, log, interviewerText, referenceSolution: PROBLEM.reference_solution }, { STAGES, POLICY }),
      ...(review ? reviewChecks({ moves: review.moves, candidateTurns }) : []),
      ...judgeRows(await judge(transcriptText, PROBLEM), JUDGE, interviewerText),
    ],
  };
}

async function main() {
  const started = Date.now();
  const quiet = console.log; console.log = () => {};   // [jev] timing lines
  const results = [];
  try {
    for (const p of PERSONAS) results.push(await interview(p));   // one at a time: Jev rate limits
  } finally { console.log = quiet; }
  const by = Object.fromEntries(results.map((r) => [r.persona, r]));
  const verdicts = verdictChecks({ strong: by.strong, silent: by.silent, stuck: by.stuck }, { STAGES });
  const rows = [...results.flatMap((r) => r.checks.map((c) => ({ ...c, persona: r.persona }))), ...verdicts.map((c) => ({ ...c, persona: 'all' }))];
  const graded = rows.filter((c) => c.pass !== null);
  const passed = graded.filter((c) => c.pass).length;
  const out = { at: new Date().toISOString(), fake: FAKE, persona_model: FAKE ? 'fake' : PERSONA_MODEL, seconds: Math.round((Date.now() - started) / 1000),
    usage, pass_rate: graded.length ? passed / graded.length : null, verdicts, results };
  const dir = path.join(__dirname, 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${FAKE ? 'fake-' : ''}${out.at.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  for (const r of results) {
    console.log(`\n${r.label}: ${r.log.length} turns, ${r.ended ? 'ended' : 'did not end'}${r.error ? `, stopped: ${r.error}` : ''} · ${r.review ? `${r.review.verdict} (${r.review.overall})` : `not graded: ${r.gradeError}`}`);
    for (const c of r.checks) console.log(`  ${c.pass === null ? '--  ' : c.pass ? 'ok  ' : 'FAIL'} ${c.id} ${c.name} — ${c.why}${c.quote && c.pass === false ? ` "${c.quote}"` : ''}`);
  }
  console.log('\nVerdicts:');
  for (const c of verdicts) console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.id} ${c.name} — ${c.why}`);
  console.log(`\n${passed}/${graded.length} graded checks passed · ${usage.calls} model calls · ${usage.inputTokens} in / ${usage.outputTokens} out tokens · ${out.seconds}s\n${path.relative(process.cwd(), file)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
