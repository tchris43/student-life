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

module.exports = { CATALOG, lookupProblems, hasCoverage, DFS_WITH_MEMOIZATION };
