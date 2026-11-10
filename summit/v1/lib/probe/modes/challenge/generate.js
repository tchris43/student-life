// ==== Challenge problem generator — an original interview problem, verified before anyone sees it ====
// PUBLIC API
//   generateProblem({ difficulty, focus }, { callModelWithTool, verifyProblem, userId }) -> Promise<problem>
//     throws { code: 'unverified' } after 3 tries
//   DIFFICULTY, RANDOM_FOCUS
// USED BY: lib/probe/modes/challenge/material.js
// TO CHANGE: the wording below is PROMPT CONTENT — Taylor approves the exact text first.
// ====
// =====================================================================
// lib/probe/modes/challenge/generate.js — FRESH PROBLEMS (CM-11a, ruling #164 item 7)
// =====================================================================
//
// IN ONE LINE: ask the model for ONE original problem (statement, examples,
// clarifications, three rungs of approaches, hints, reference solution, brute force,
// small-input generator, edge-case tests), then run the reference against the brute
// force in the Python sandbox (CM-11b). A problem that disagrees is retried with the
// failure named, up to 3 tries; nothing unverified is ever returned.
//
// Ported from prototype/interview/template.html `generateProblem` / `genPrompt`
// (:271-330), prompt word for word. The model answers through a forced tool instead of
// free JSON, so a malformed reply is a failed try, not a crash.
//
// AUDIT: unlike the prototype, a sandbox that can't run is NOT a pass — the prototype
// returned an unverified problem when Skulpt didn't load; here that is a failed try.
// AUDIT: generation is one big model call (~a minute in the prototype, U6); the routes
// that call this must not hold a request open past the platform's timeout.
// =====================================================================
'use strict';

const sandbox = require('../../../python-sandbox.js');

const DIFFICULTY = {
  Easy: 'One idea. The tight solution is O(n) or O(n log n) with an array, string or hash map. Brute force is O(n^2).',
  Medium: 'One key insight beyond brute force: two pointers, sliding window, prefix sums, binary search on the answer, BFS/DFS on a grid or graph, a heap, or 1-D DP. Constraints rule out the brute force.',
  Hard: 'Two ideas combined, or 2-D DP, Dijkstra or union-find, or a monotonic stack/deque. Constraints tight enough that only the intended complexity passes.',
};
const RANDOM_FOCUS = ['two pointers', 'sliding window', 'prefix sums', 'hash maps', 'binary search on the answer', 'grid BFS', 'graph traversal', 'intervals', 'a heap / top-k', '1-D dynamic programming', '2-D dynamic programming', 'monotonic stack', 'greedy with sorting', 'union-find'];
const MAX_TRIES = 3;

function genPrompt(diff, focus, avoid) {
  return [
    "Write ONE original technical-interview problem for a practice interview. It must be ORIGINAL: do not copy or closely paraphrase any LeetCode, HackerRank or textbook problem, and don't use their titles or stories. Standard algorithmic ideas are fine.",
    `Difficulty: ${diff}. ${DIFFICULTY[diff]}`,
    `It should test: ${focus}.`, avoid ? `Don't reuse this idea, it failed verification: ${avoid}` : '',
    'Python rules for the code fields: plain Python 3, no type hints, no imports except bisect, collections and math. heapq and functools.lru_cache are available as if imported. No printing.',
    'Reply with ONLY one JSON object:',
    `{"title": short title, "statement": the problem in markdown (2-5 short paragraphs, no examples inside), "function_name": snake_case name, "params": [{"name", "type": e.g. "list[int]", "desc"}], "returns": what it returns,
"constraints": ["1 <= n <= 100000", ...], "examples": [{"input": {param: value}, "output": value, "explanation": one sentence}] (2 examples),
"clarifications": [{"q": a question a candidate might ask (duplicates? negatives? empty input? ties? sorted?), "a": the interviewer's answer}] (5-8),
"approaches": [{"name", "idea": one sentence, "time", "space", "rung": "wrong" | "heavy" | "tight", "why": why it fails or what it costs}] (one common wrong idea, one heavy, one tight),
"key_insight": one sentence, "hints": [three hints from gentle to strong, each pointing at ONE next step (a question or an observation); none names or describes the whole algorithm, states the full solution or gives code],
"edge_cases": [strings], "optimal": {"time", "space"},
"reference_solution": Python defining FUNCTION_NAME using the tight approach,
"brute_force": Python defining brute with the same parameters, slow but obviously correct,
"gen_small": Python defining gen(rnd) that returns a dict of SMALL random parameters (n at most 8) using rnd.randint(a, b), rnd.choice(seq), rnd.random(), rnd.shuffle(list),
"tests": [{"input": {param: value}}] 8 to 12 small inputs covering the edge cases (n at most 10)}`,
  ].filter(Boolean).join('\n\n');
}

const s = { type: 'string' };
const EMIT_PROBLEM_TOOL = {
  name: 'emit_problem',
  description: 'Return the problem as one JSON object.',
  input_schema: {
    type: 'object',
    required: ['title', 'statement', 'function_name', 'params', 'reference_solution', 'brute_force', 'gen_small', 'tests', 'approaches', 'hints', 'key_insight'],
    properties: {
      title: s, statement: s, function_name: s, returns: s, key_insight: s, reference_solution: s, brute_force: s, gen_small: s,
      params: { type: 'array', items: { type: 'object' } }, constraints: { type: 'array', items: s }, examples: { type: 'array', items: { type: 'object' } },
      clarifications: { type: 'array', items: { type: 'object' } }, approaches: { type: 'array', items: { type: 'object' } },
      hints: { type: 'array', items: s }, edge_cases: { type: 'array', items: s }, optimal: { type: 'object' }, tests: { type: 'array', items: { type: 'object' } },
    },
  },
};

// The shape the rest of challenge mode reads. Anything missing is a failed try.
function shapeProblem(p) {
  const ok = p && typeof p === 'object' && p.title && p.statement && p.function_name && Array.isArray(p.params)
    && p.reference_solution && p.brute_force && p.gen_small && Array.isArray(p.tests) && p.tests.length
    && Array.isArray(p.approaches) && ['wrong', 'heavy', 'tight'].every((r) => p.approaches.some((a) => a && a.rung === r))
    && Array.isArray(p.hints) && p.hints.length;
  return ok ? p : null;
}

// THE EXAMPLES ARE COMPUTED, NOT TYPED (L32, 2026-11-10). verifyProblem checks the
// reference against the brute force on the TESTS; the examples are the model's own
// typing and were shown to the student verbatim. On staging one read
// "output": [16,15,14,10] beside an explanation that said "...wait let me recalculate
// ... [17, 16, 15, 10]". So every example's output is replaced by what the (verified)
// reference returns on its input. Where the model's output disagreed, its explanation
// was written for the wrong answer, so it is dropped rather than shown.
// [ASSUMED] dropped, not rewritten: no model is asked to check its own work.
// An example the reference cannot run on is a failed try, like a failed verification.
// AUDIT: an explanation whose output happened to match is kept as written; scratch
// text inside a matching explanation is not caught here.
async function computeExamples(p, runPython) {
  const examples = Array.isArray(p.examples) ? p.examples.filter((e) => e && e.input && typeof e.input === 'object') : [];
  if (!examples.length) return { ok: true, examples: [] };
  const r = await runPython({ code: sandbox.PY_SHIM + '\n' + sandbox.stripImports(p.reference_solution),
    calls: examples.map((e) => ({ fn: p.function_name, args: e.input })) }, { timeoutMs: sandbox.VERIFY_TIMEOUT_MS });
  const out = [];
  for (let i = 0; i < examples.length; i += 1) {
    const res = r.results && r.results[i];
    if (!res || !res.ok) return { ok: false, why: `example ${i + 1}: the reference solution failed on it (${(res && res.error) || r.error || 'no result'})` };
    const e = examples[i];
    const agreed = JSON.stringify(e.output) === JSON.stringify(res.value);
    const fixed = { input: e.input, output: res.value };
    if (agreed && typeof e.explanation === 'string') fixed.explanation = e.explanation;
    out.push(fixed);
  }
  return { ok: true, examples: out };
}

async function generateProblem({ difficulty = 'Medium', focus } = {}, deps) {
  const { callModelWithTool, verifyProblem, userId } = deps;
  const runPython = deps.runPython || sandbox.runPython;
  const diff = DIFFICULTY[difficulty] ? difficulty : 'Medium';
  const topic = focus && String(focus).trim() ? String(focus).trim().slice(0, 120) : RANDOM_FOCUS[Math.floor(Math.random() * RANDOM_FOCUS.length)];
  let avoid = '';
  let lastWhy = '';
  for (let attempt = 1; attempt <= MAX_TRIES; attempt += 1) {
    let p = null;
    try {
      const resp = await callModelWithTool('You write original practice interview problems.', [{ role: 'user', content: genPrompt(diff, topic, avoid) }], EMIT_PROBLEM_TOOL,
        { model: process.env.CHALLENGE_GENERATOR_MODEL || 'claude-opus-4-6', max_tokens: 8000, endpoint: 'challenge-generate', userId });
      const block = resp && resp.content && resp.content.find((b) => b.type === 'tool_use');
      p = shapeProblem(block && block.input);
    } catch (e) {
      lastWhy = (e && (e.code || e.message)) || 'no reply';
      continue;   // a broken reply is one failed try, not the end
    }
    if (!p) { lastWhy = 'invalid problem'; continue; }
    let v;
    try { v = await verifyProblem(p); } catch (e) { v = { ok: false, why: 'the Python checker failed (' + ((e && e.message) || e) + ')' }; }
    if (v && v.ok) {
      let ex;
      try { ex = await computeExamples(p, runPython); } catch (e) { ex = { ok: false, why: 'the examples could not be run (' + ((e && e.message) || e) + ')' }; }
      if (!ex.ok) { lastWhy = ex.why; avoid = (p.title || '') + ': ' + lastWhy; continue; }
      p.examples = ex.examples;
      p.verified = { checked: v.checked, at: new Date().toISOString() };
      p.tests = p.tests.map((t, i) => ({ ...t, output: v.outs[i] }));
      p.difficulty = diff;
      p.focus = topic;
      return p;
    }
    lastWhy = (v && v.why) || 'unverified';
    avoid = (p.title || '') + ': ' + lastWhy;
  }
  const err = new Error("Couldn't generate a problem whose solution checked out (" + lastWhy + '). Try again.');
  err.code = 'unverified';
  throw err;
}

module.exports = { generateProblem, DIFFICULTY, RANDOM_FOCUS, EMIT_PROBLEM_TOOL, _genPrompt: genPrompt };
