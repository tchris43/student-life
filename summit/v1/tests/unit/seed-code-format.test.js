// PILOT_SCOPE blocker #2 — "probe questions don't format well".
//
// THE DEFECT, in one line: a code-bearing seed problem reaches the learner as a
// collapsed paragraph, because nothing in the chain ever hands the Prober fenced
// code.
//
// TWO INDEPENDENT CAUSES, both live, both covered here:
//
//   1. THE SEAL DROPS `code`. sealProberPayload is an ALLOWLIST (probe-v2.js) and
//      `code` was never on it, so the Decomposer's dedicated snippet field has
//      never once reached the Prober. decomposition-view.html has carried a
//      `.seed-code` renderer for it since todo #122 and has been rendering a field
//      the runtime path silently discarded.
//
//   2. NOTHING IS FENCED. probe.html renders assistant turns through
//      marked.parse(), so a snippet without ``` fences is parsed as a paragraph —
//      indentation collapses, line breaks vanish, and a C listing arrives as one
//      run-on sentence. Every code-bearing seed in the live DB (os, malloclab,
//      Concurrency_review) inlines its code into `problem` with `code: ""`, so
//      fixing only cause 1 fixes nothing that is actually stored today.
//
// WHY DETERMINISTIC AND NOT A PROMPT RULE: the same call was already made once, one
// function over, for the seed instruction tail — three measured prompt attempts
// failed (agent_fix_attempts 60/1, 60/2, 60/3) and removing the text was the only
// thing that worked. Fencing is strictly safer than that precedent: it deletes
// nothing. A false positive monospaces a paragraph; the strip's false positive
// deleted part of the question.
//
// Run: node --test tests/unit/seed-code-format.test.js

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { fenceInlineCode, formatSeedForProber, looksLikeCodeLine } = require('../../lib/seed-code-format.js');
const { sealProberPayload } = require('../../lib/probe-v2.js');

// Real text, not invented: the opening seed of the live `Concurrency_review`
// material (probe_materials, published 2026-08-29), trimmed. Inventing a fixture
// here would encode a guess at what the Decomposer emits instead of what it emits.
const CONCURRENCY_SEED = `A system has two threads, T1 and T2, sharing a single integer counter. A developer writes the following lock() routine using a flag variable and normal loads/stores:

void lock(lock_t *mutex) {
    while (mutex->flag == 1)
        ; // spin
    mutex->flag = 1;
}

(a) Describe a specific interleaving of T1 and T2 that causes both threads to enter the critical section simultaneously.`;

// ── cause 1: the seal must forward `code` ────────────────────────────

test('sealProberPayload forwards a seed\'s code snippet', () => {
  const sealed = sealProberPayload({
    principle_hierarchy: [],
    seeds: [{
      problem: 'For the function below, what does f(4) return?',
      code: 'def f(n):\n    return n * 2',
      answer: '8',
      rubric: 'r',
      extensions: [],
    }],
    depth_target: 'd',
  });
  assert.ok(sealed.seeds[0].code, 'the Prober must receive the code snippet');
  assert.ok(sealed.seeds[0].code.includes('def f(n):'), 'the snippet survives intact');
});

test('sealProberPayload still drops the answer while forwarding code', () => {
  const sealed = sealProberPayload({
    principle_hierarchy: [],
    seeds: [{ problem: 'p', code: 'x = 1', answer: 'THE ANSWER', rubric: 'r', extensions: [] }],
    depth_target: 'd',
  });
  assert.equal('answer' in sealed.seeds[0], false, 'the answer seal must not regress');
  assert.equal(JSON.stringify(sealed).includes('THE ANSWER'), false);
});

test('a seed with no code gets no code key (absence, not an empty string)', () => {
  const sealed = sealProberPayload({
    principle_hierarchy: [],
    seeds: [{ problem: 'p', answer: 'a', rubric: 'r', extensions: [] }],
    depth_target: 'd',
  });
  assert.equal('code' in sealed.seeds[0], false);
});

// ── cause 2: fencing ─────────────────────────────────────────────────

test('formatSeedForProber fences a forwarded code field', () => {
  const out = formatSeedForProber({ problem: 'For the function below:', code: 'def f(n):\n    return n' });
  assert.ok(out.code.startsWith('```'), 'code arrives at the Prober already fenced');
  assert.ok(out.code.trimEnd().endsWith('```'));
  assert.ok(out.code.includes('def f(n):'));
});

test('fenceInlineCode fences a code run buried in a problem statement', () => {
  const out = fenceInlineCode(CONCURRENCY_SEED);
  assert.ok(out.includes('```'), 'the C listing must be fenced');
  // The prose on either side survives, unmodified and unfenced.
  assert.ok(out.startsWith('A system has two threads'));
  assert.ok(out.includes('(a) Describe a specific interleaving'));
  assert.equal(out.split('```').length - 1, 2, 'exactly one fence pair');
  // Every original code line survives byte-for-byte, indentation included.
  for (const line of ['void lock(lock_t *mutex) {', '    while (mutex->flag == 1)', '        ; // spin', '}']) {
    assert.ok(out.includes(line), `line preserved: ${line}`);
  }
});

test('fenceInlineCode leaves prose alone', () => {
  const prose = 'Explain why the price elasticity of demand matters.\n\n'
    + 'A firm raises its price by 10 percent and observes that quantity sold falls.\n'
    + 'Walk through what happens to total revenue, and say what it depends on.';
  assert.equal(fenceInlineCode(prose), prose, 'no fence may be introduced into pure prose');
});

test('fenceInlineCode is a no-op on already-fenced text', () => {
  const already = 'Consider:\n\n```\nx = 1\ny = 2\n```\n\nWhat is x + y?';
  assert.equal(fenceInlineCode(already), already);
});

test('fenceInlineCode never fences a single stray line', () => {
  // One line containing a brace is prose far more often than it is a listing;
  // the run threshold is what keeps a sentence about `{}` out of a code block.
  const oneLiner = 'The empty set is written {} and contains nothing.';
  assert.equal(fenceInlineCode(oneLiner), oneLiner);
});

test('fenceInlineCode preserves the full character content of what it fences', () => {
  const out = fenceInlineCode(CONCURRENCY_SEED);
  const stripped = out.split('\n').filter((l) => l.trim() !== '```').join('\n');
  assert.equal(stripped, CONCURRENCY_SEED, 'fencing adds delimiter lines and changes nothing else');
});

test('formatSeedForProber fences code inlined in the problem when no code field exists', () => {
  const out = formatSeedForProber({ problem: CONCURRENCY_SEED });
  assert.ok(out.problem.includes('```'));
  assert.equal('code' in out, false, 'no code field is invented');
});

test('formatSeedForProber does not double-fence when both a code field and a fenced problem exist', () => {
  const out = formatSeedForProber({ problem: 'Given:\n\n```\na = 1\n```\n\nwhat is a?', code: 'b = 2' });
  assert.equal(out.problem.split('```').length - 1, 2, 'the problem keeps its own single fence pair');
  assert.equal(out.code.split('```').length - 1, 2);
});

// ── the predicate, pinned directly ───────────────────────────────────

test('looksLikeCodeLine: positives', () => {
  for (const l of [
    'void lock(lock_t *mutex) {',
    '    while (mutex->flag == 1)',
    'def merge(left, right):',
    '#include <stdio.h>',
    'int x = 0;',
    '    return n * 2',
    '}',
  ]) assert.equal(looksLikeCodeLine(l), true, `should read as code: ${l}`);
});

test('looksLikeCodeLine: negatives', () => {
  for (const l of [
    'Describe a specific interleaving of T1 and T2.',
    'The allocator calls free() on the 32-byte allocated block.',
    '(a) What is the final value of counter after this interleaving?',
    'Explain, in one or two sentences, why your construction is correct.',
    '',
  ]) assert.equal(looksLikeCodeLine(l), false, `should read as prose: ${l}`);
});

// ── cases lifted from the LIVE corpus (probe_materials, 2026-08-31) ──
// Every string below is real stored seed text, not invented. The whole reason a
// heuristic is tolerable here is that it was tuned against what the Decomposer
// actually emits; a fixture I made up would tune it against my guess instead.

test('ASCII maze art is fenced — it collapses in markdown exactly like code does', () => {
  // probe_materials 'Mazes' / 'maze' / 'Maze' — three separate CS111 materials
  // all pose a maze this way. Joined into a paragraph the trace is unanswerable.
  const seed = 'Trace the recursive backtracking solver on the maze below.\n\n'
    + '#####\n#S  #\n### #\n#E  #\n#####\n\n(a) List every cell the solver visits.';
  const out = fenceInlineCode(seed);
  assert.equal(out.split('```').length - 1, 2);
  assert.ok(out.includes('```\n#####\n#S  #'), 'the grid opens the fence');
  assert.ok(out.includes('(a) List every cell the solver visits.'), 'the prose stays out of it');
});

test('a numbered PROSE list is not mistaken for a code run', () => {
  // probe_materials 'os'. Indented, parenthesised, and enumerated — it trips every
  // code signal except the one that matters, which is that it is English.
  const seed = 'Consider the following sequence of events:\n\n'
    + '  1. P_parent calls fork(), creating P_child.\n'
    + '  2. P_child calls fork(), creating P_grandchild.\n'
    + '  3. P_child calls exit() immediately after the second fork(), without calling wait().\n\n'
    + '(a) What is the state of P_grandchild after step 3?';
  assert.equal(fenceInlineCode(seed), seed);
});

test('an indented register-trace IS fenced', () => {
  // probe_materials 'os', the lost-update interleaving. Column alignment is the
  // whole point of the table; markdown would throw it away.
  const seed = 'The following interleaving occurs:\n\n'
    + '  T1: Producer executes  reg1 = counter          (reg1 = 4)\n'
    + '  T2: Producer executes  reg1 = reg1 + 1         (reg1 = 5)\n'
    + '  T3: Consumer executes  reg2 = counter          (reg2 = 4)\n\n'
    + '(a) What is the final value of counter?';
  const out = fenceInlineCode(seed);
  assert.equal(out.split('```').length - 1, 2);
  assert.ok(out.includes('  T1: Producer executes  reg1 = counter          (reg1 = 4)'),
    'inner spacing is preserved byte-for-byte');
});

test('a markdown table is left for markdown to render', () => {
  // probe_materials 'automata'. marked renders tables natively; fencing one would
  // turn a readable transition table into a monospace blob.
  const seed = 'Below is a transition table.\n\n'
    + '| State | 0  | 1  |\n|-------|----|----|\n| *q0   | q1 | q0 |\n| q1    | q2 | q0 |\n\nTrace 001.';
  assert.equal(fenceInlineCode(seed), seed);
});
