// ── Misconception catalog — HUMAN-AUTHORED problems, per principle ──────────
//
// Why this file is data and not a prompt (Taylor, 2026-08-17): a model asked to
// name a practice problem will confidently produce a problem number that does
// not exist, or that does not test the belief it was matched to. That is the one
// failure mode a learner would notice and never forgive. So the PROBLEMS are
// authored by a human and live here; the model's only job is to pick one of them
// and say why it applies to this learner (see lib/misconception-cards.js).
//
// Keyed by material, then by the principle id from that material's decomposed
// principle_hierarchy. A principle with no entry is not an error — the card
// degrades to belief-only, which is still the Scorer's read in the learner's own
// words, just without a place to go next.
//
// `discriminates` is the load-bearing field. It is what the matcher reads to
// choose, so it must name the WRONG BELIEF the problem punishes — not the topic.
// "Dynamic programming" is useless here; "counts orderings when the loops are
// nested the other way" is what makes a match checkable.
//
// AUDIT: problem ids are external identifiers on a site we do not control. If
// LeetCode renumbers or removes a problem, this table silently points at the
// wrong thing. The `title` is carried alongside the id so a mismatch is visible
// to a human reading the card, rather than only to someone who clicks.

// Reynolds' "DFS with Memoization" material (published 2026-07-31), 13 principles.
// P2 / P9 / P10 authored first: they are the three where a wrong belief produces
// a specific wrong NUMBER on a nameable input, which is what makes a prediction
// checkable on an attempt the learner never finishes.
const DFS_WITH_MEMOIZATION = 'a440311c-af78-40de-85e8-d5aac61cc3d8';

const CATALOG = {
  [DFS_WITH_MEMOIZATION]: {
    // P2 — Base cases and recursive case definition
    P2: [
      {
        id: 'LC70',
        title: 'Climbing Stairs',
        url: 'https://leetcode.com/problems/climbing-stairs/',
        discriminates:
          'the counting base case is 1, not 0 — "there is one way to do nothing". A learner who '
          + 'sets the empty case to 0 returns 1 for n=2 where the answer is 2.',
      },
      {
        id: 'LC62',
        title: 'Unique Paths',
        url: 'https://leetcode.com/problems/unique-paths/',
        discriminates:
          'the base case is an entire row and column, not a single cell — a learner thinking of '
          + 'one scalar base case seeds the grid wrong.',
      },
      {
        id: 'LC104',
        title: 'Maximum Depth of Binary Tree',
        url: 'https://leetcode.com/problems/maximum-depth-of-binary-tree/',
        discriminates:
          'stopping at a leaf instead of at null — an off-by-one that only shows on lopsided trees.',
      },
    ],

    // P8 — Overlapping subproblems as the DP trigger. Added 2026-08-17 after the
    // first transfer close: the learner asserted, twice and unprompted, that
    // EXPONENTIAL GROWTH is what makes DP apply. It is not — plenty of exponential
    // recursions gain nothing from a cache. The pair below is the discriminator,
    // and it only works as a pair.
    P8: [
      {
        id: 'LC91',
        title: 'Decode Ways',
        url: 'https://leetcode.com/problems/decode-ways/',
        discriminates:
          'the same subproblem recurs across branches, so memoisation collapses the tree — this is '
          + 'what "overlapping subproblems" means and where DP earns its keep.',
      },
      {
        id: 'LC46',
        title: 'Permutations',
        url: 'https://leetcode.com/problems/permutations/',
        discriminates:
          'exponential AND memo-proof: every branch builds a DIFFERENT partial permutation, so no '
          + 'subproblem ever repeats and a cache buys nothing. Punishes the belief that exponential '
          + 'growth (or a high branching factor) is the DP trigger.',
      },
    ],

    // P9 — Memoization (top-down DP): what the cache is keyed on
    P9: [
      {
        id: 'LC494',
        title: 'Target Sum',
        url: 'https://leetcode.com/problems/target-sum/',
        discriminates:
          'keying the memo on the index alone when the state is (index, running sum). The first '
          + 'result computed at an index is then reused for every different running sum.',
      },
      {
        id: 'LC1143',
        title: 'Longest Common Subsequence',
        url: 'https://leetcode.com/problems/longest-common-subsequence/',
        discriminates:
          'a two-dimensional state — the key is a pair of indices, and a single-index cache cannot '
          + 'represent it at all.',
      },
    ],

    // P10 — Bottom-up DP (tabulation): iteration order
    P10: [
      {
        id: 'LC518',
        title: 'Coin Change II',
        url: 'https://leetcode.com/problems/coin-change-ii/',
        discriminates:
          'loop order decides the answer: coins outside and amount inside counts COMBINATIONS; '
          + 'reversing them counts orderings. coins=[1,2,5], amount=5 is 4 the right way and 9 the '
          + 'wrong way.',
      },
      {
        id: 'LC377',
        title: 'Combination Sum IV',
        url: 'https://leetcode.com/problems/combination-sum-iv/',
        discriminates:
          'the exact mirror of Coin Change II — here orderings ARE wanted, so the loop order that '
          + 'is a bug there is the requirement here. Believing order does not matter fails one of '
          + 'the two.',
      },
      {
        id: 'LC416',
        title: 'Partition Equal Subset Sum',
        url: 'https://leetcode.com/problems/partition-equal-subset-sum/',
        discriminates:
          '0/1 selection means the capacity loop runs DOWNWARD; running it upward silently allows '
          + 'reusing an item and reports a partition that does not exist.',
      },
    ],
  },
};

// ── Authored closing problems — the coding-shaped transfer close ────────────
//
// Taylor, after the first transfer close (2026-08-17): "I wish the transfer
// problem would have been more like a leetcode problem where I write the function
// according to some constraints."
//
// He is right, and the seeds cannot give him that. A Decomposer seed is the
// MATERIAL'S comprehension question ("derive the runtime, name the property") —
// an essay. An interview asks for a function under constraints.
//
// THIS TABLE IS THE SWITCH. A material listed here closes on its authored coding
// problem; every other material falls back to the seed rule and behaves exactly as
// it does today. That keeps the change scoped to topics somebody actually authored
// for, rather than a global flag that would silently reshape the close for an
// economics or finance material nobody checked.
//
// The Decomposer is deliberately NOT changed (Taylor's call): emitting coding
// problems for every material would alter every carve, including the many that
// have nothing to do with code.
const CLOSING_PROBLEMS = {
  [DFS_WITH_MEMOIZATION]: {
    style: 'coding',
    problem: [
      'Write the function `uniquePaths(grid)`.',
      '',
      'A robot starts at the top-left corner of an m x n grid and wants to reach the',
      'bottom-right corner. It can only move RIGHT or DOWN. Some cells contain obstacles',
      'and cannot be entered.',
      '',
      'Input: `grid`, a 2D array where grid[r][c] is 1 for an obstacle and 0 for an open cell.',
      'Return: the number of distinct paths from top-left to bottom-right, or 0 if none exists.',
      '',
      'Constraints:',
      '- 1 <= m, n <= 100, so an exponential solution will not pass.',
      '- The start or the end cell may itself be an obstacle.',
      '',
      'Write it the way you would in an interview — real code, or a precise description of the',
      'code you would write. State your base cases explicitly, and give your time and space',
      'complexity.',
    ].join('\n'),
    // The rubric maps onto THIS material's principles, so the Scorer folds the
    // closing evidence into the same per-principle reads instead of scoring it as
    // a separate thing.
    rubric: [
      'Strong answer must:',
      '(1) BASE CASES (P2) — the start cell counts 1, not 0, and an obstacle contributes 0.',
      '    A learner who seeds the start at 0 returns 0 everywhere.',
      '(2) RECURRENCE (P1/P4) — paths(r,c) = paths(r-1,c) + paths(r,c-1), obstacles contributing 0.',
      '(3) OVERLAPPING SUBPROBLEMS (P8) — the same cell is reachable by many route prefixes, which',
      '    is WHY the cache is valid. Naming "it is exponential" as the reason is the common wrong',
      '    answer and should be scored as such.',
      '(4) MEMO KEY / STATE (P9) — the key is the (row, column) pair, not a single index.',
      '(5) COMPLEXITY (P6) — O(m*n) time, O(m*n) space, or O(n) with a rolling row (P11).',
      'A learner who produces working logic but cannot say why the cache is valid has the',
      'mechanism without the trigger.',
    ].join('\n'),
  },
};

// The authored closing problem for a material, or null when none is authored.
// null means "fall back to the seed rule" — every other material.
function lookupClosingProblem(materialId) {
  if (!materialId) return null;
  return CLOSING_PROBLEMS[materialId] || null;
}

// Returns the authored problems for one principle, or [] when nothing is
// authored. [] is a first-class outcome: the card degrades to belief-only.
function lookupProblems(materialId, principleId) {
  if (!materialId || !principleId) return [];
  const byPrinciple = CATALOG[materialId];
  if (!byPrinciple) return [];
  const problems = byPrinciple[principleId];
  return Array.isArray(problems) ? problems : [];
}

// True when a material has any authored coverage at all — used to skip the
// matcher entirely (and its model call) rather than call it and get nothing.
function hasCoverage(materialId) {
  return Boolean(materialId && CATALOG[materialId]);
}

module.exports = {
  CATALOG, lookupProblems, hasCoverage, DFS_WITH_MEMOIZATION,
  CLOSING_PROBLEMS, lookupClosingProblem,
};
