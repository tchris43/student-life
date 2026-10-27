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
// writer + tone check, the code checks. What's not: the database (in-memory, like
// tests/unit/challenge-skeleton.test.js) and grading (ring 2), so S4/S6/V1–V3 and the
// judges are CM-20b's.
//
// AUDIT: never run live yet (built 2026-10-27, checked with --fake only). The first live
// run is the first time the writer and personas meet a real model through the gateway.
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
const { codeChecks } = require('../../lib/probe/modes/challenge/checks.js');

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
  return {
    persona: persona.id, label: persona.label, ended: world.phase !== engine.PHASES.ACTIVE, error,
    turns: history, log,
    checks: codeChecks({ personaId: persona.id, log, interviewerText, referenceSolution: PROBLEM.reference_solution }, { STAGES, POLICY }),
  };
}

async function main() {
  const started = Date.now();
  const quiet = console.log; console.log = () => {};   // [jev] timing lines
  const results = [];
  try {
    for (const p of PERSONAS) results.push(await interview(p));   // one at a time: Jev rate limits
  } finally { console.log = quiet; }
  const rows = results.flatMap((r) => r.checks.map((c) => ({ ...c, persona: r.persona })));
  const passed = rows.filter((c) => c.pass).length;
  const out = { at: new Date().toISOString(), fake: FAKE, persona_model: FAKE ? 'fake' : PERSONA_MODEL, seconds: Math.round((Date.now() - started) / 1000),
    usage, pass_rate: rows.length ? passed / rows.length : null, results };
  const dir = path.join(__dirname, 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${FAKE ? 'fake-' : ''}${out.at.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  for (const r of results) {
    console.log(`\n${r.label}: ${r.log.length} turns, ${r.ended ? 'ended' : 'did not end'}${r.error ? `, stopped: ${r.error}` : ''}`);
    for (const c of r.checks) console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.id} ${c.name} — ${c.why}`);
  }
  console.log(`\n${passed}/${rows.length} checks passed · ${usage.calls} model calls · ${usage.inputTokens} in / ${usage.outputTokens} out tokens · ${out.seconds}s\n${path.relative(process.cwd(), file)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
