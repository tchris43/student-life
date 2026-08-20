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
      // REMOVED 2026-08-20 — LC104 "Maximum Depth of Binary Tree", which claimed to
      // discriminate "stopping at a leaf instead of at null". The verifier
      // (lib/misconception-catalog-checks.js) could not reproduce it: a
      // leaf-stopping implementation and a null-stopping one return the SAME depth,
      // including on lopsided trees, because the leaf case is just the null case
      // unrolled one level. A learner routed there would get the right answer while
      // still holding the wrong belief — the silent failure this catalog exists to
      // prevent. Taylor ruled "drop it" over "park it": cheap to restore if Scott
      // finds a problem that actually punishes the belief. Do NOT re-add without a
      // passing check.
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

// ── The concept-keyed view — how the catalog is meant to be read ───────────
//
// IN ONE LINE: the same authored problems above, reachable by CONCEPT instead of
// by which upload they were authored against.
//
// WHY (Taylor, 2026-08-20). CATALOG is keyed by materialId — one specific PDF — so
// every other upload a professor makes gets zero coverage no matter how well the
// catalog grows. Problems do not discriminate a *material*, they discriminate a
// *wrong belief*, and wrong beliefs are topic-level and finite. Keying on concept
// is what lets a lecture nobody has seen yet already have coverage.
//
// NOTHING IS DUPLICATED HERE. These are REFERENCES into the arrays above, not
// copies: authoring still happens in one place, and the two views cannot drift.
//
// ONE CONCEPT PER PROBLEM SET, DELIBERATELY. Several of these belong under a
// second concept if you squint — LC518/LC377 are the combinations-vs-permutations
// discriminator as much as the loop-order one, LC416 is also 0/1-vs-unbounded. They
// are listed once anyway. Cross-listing widens the candidate pool the matcher
// chooses from, and a wide pool is where near-misses start outnumbering real
// matches — the label-fishing failure logged against the Gap-Finder. Narrow
// candidate sets are what make a match checkable.
//
// AUTHORED DIRECTLY AGAINST CONCEPTS, 2026-08-20. The eight below were never tied
// to a material — they were chosen because the FIRST LIVE TAGGING RUN on Reynolds'
// DFS carve tagged its 13 principles with exactly these concepts and found nothing
// authored. That is the whole reason to key on concepts: the gap was visible before
// a learner hit it. Every one carries a runnable check in
// lib/misconception-catalog-checks.js — the gate rejects an entry without one.
const CONCEPT_PROBLEMS = {
  'optimal-substructure': [
    {
      id: 'LC322',
      title: 'Coin Change',
      url: 'https://leetcode.com/problems/coin-change/',
      discriminates:
        'taking the largest coin first is locally optimal and globally wrong. coins=[1,3,4], '
        + 'amount=6 is 2 the right way (3+3) and 3 greedily (4+1+1) — the greedy prefix is not '
        + 'part of any optimal solution, which is what "optimal substructure" is asserting.',
    },
  ],

  'recurrence-relation': [
    {
      id: 'LC746',
      title: 'Min Cost Climbing Stairs',
      url: 'https://leetcode.com/problems/min-cost-climbing-stairs/',
      discriminates:
        'the recurrence takes the MINIMUM of the two predecessors, not their sum. A learner who '
        + 'carries over f(n)=f(n-1)+f(n-2) from the counting version returns 60 on cost=[10,15,20] '
        + 'where the answer is 15 — the shape of the recurrence is what the problem is asking for.',
    },
  ],

  'recurrence-solving': [
    {
      id: 'LC509',
      title: 'Fibonacci Number',
      url: 'https://leetcode.com/problems/fibonacci-number/',
      discriminates:
        'counting the DEPTH of the recursion tree instead of its NODES. A learner who reads n '
        + 'levels as n calls predicts 25 calls at n=25; the naive recursion actually makes 242,785. '
        + 'The gap between those two numbers is the entire reason memoisation matters here.',
    },
  ],

  'asymptotic-notation': [
    {
      id: 'LC1',
      title: 'Two Sum',
      url: 'https://leetcode.com/problems/two-sum/',
      discriminates:
        'that constants and "n is small anyway" rescue a quadratic scan. On n=2000 with no pair '
        + 'present, the hash pass does 2,000 comparisons and the nested loop does 1,999,000 — a '
        + 'factor of a thousand at an n that still looks small.',
    },
  ],

  'partition-merge-invariants': [
    {
      id: 'LC912',
      title: 'Sort an Array',
      url: 'https://leetcode.com/problems/sort-an-array/',
      discriminates:
        'the merge step must consume exactly one element per step. A learner who advances BOTH '
        + 'pointers on a tie silently DROPS elements — on [5,2,5,1,2,5,3] the output comes back '
        + 'with 4 of the 7 values. The result still looks sorted, which is why it survives a glance.',
    },
  ],

  'binary-search-invariant': [
    {
      id: 'LC704',
      title: 'Binary Search',
      url: 'https://leetcode.com/problems/binary-search/',
      discriminates:
        'looping on `lo < hi` instead of `lo <= hi` never examines the final single candidate. '
        + 'On [-1,0,3,5,9,12] it finds 3, 9 and -1 correctly and returns -1 for 12 — the bug is '
        + 'invisible on most inputs and only appears when the answer is the last one standing.',
    },
  ],

  'rolling-array': [
    {
      id: 'LC198',
      title: 'House Robber',
      url: 'https://leetcode.com/problems/house-robber/',
      discriminates:
        'collapsing to ONE rolling variable when the recurrence reaches back two steps. Keeping '
        + 'only the running best drops the skip constraint and returns 22 on [2,7,9,3,1] — the sum '
        + 'of adjacent houses, which the problem forbids — where the answer is 12.',
    },
  ],

  'time-space-tradeoff': [
    {
      id: 'LC303',
      title: 'Range Sum Query — Immutable',
      url: 'https://leetcode.com/problems/range-sum-query-immutable/',
      discriminates:
        'that precomputing is not worth the memory. Over 1,000 queries on 1,000 elements, the '
        + 'prefix table costs 2,000 operations total and re-summing each query costs 1,000,000. '
        + 'The space is bought once; the time is paid per query.',
    },
  ],

  // ── The remaining 30, authored 2026-08-20 ────────────────────────────────
  // Authored AHEAD of the material rather than in response to it — the point of a
  // concept bank is that a week-9 lecture already has coverage when it arrives.
  // Every entry's claim runs in the deploy gate; several were reworded or had their
  // input changed because the first version did not actually discriminate.

  'amortized-analysis': [{
    id: 'LC1046', title: 'Last Stone Weight', url: 'https://leetcode.com/problems/last-stone-weight/',
    discriminates:
      'that an O(n) resize inside a loop of n pushes makes the whole thing quadratic. A thousand '
      + 'pushes into a doubling array copy 1,023 elements in total, not 1,000,000 — the resizes get '
      + 'rarer exactly as fast as they get more expensive.',
  }],
  'state-dimensionality': [{
    id: 'LC309', title: 'Best Time to Buy and Sell Stock with Cooldown', url: 'https://leetcode.com/problems/best-time-to-buy-and-sell-stock-with-cooldown/',
    discriminates:
      'keying the state on the day alone when it also needs whether you are holding and whether '
      + 'you are cooling down. The one-dimensional read returns 4 on prices=[1,2,3,0,2] by taking '
      + 'every rise; the cooldown makes the real answer 3.',
  }],
  'solution-reconstruction': [{
    id: 'LC300', title: 'Longest Increasing Subsequence', url: 'https://leetcode.com/problems/longest-increasing-subsequence/',
    discriminates:
      'that the dp table holds the answer sequence. Walking it forward collecting the first cell '
      + 'with length 1, then 2, then 3 produces a set of values that is not increasing at all — '
      + 'the length is in the table, the sequence needs a back-pointer walk.',
  }],
  'bounded-vs-unbounded': [{
    id: 'LC39', title: 'Combination Sum', url: 'https://leetcode.com/problems/combination-sum/',
    discriminates:
      'whether an item may be reused, which shows up only as the direction of the capacity loop. '
      + 'candidates=[2,3,6,7], target=7 has 2 answers with reuse ([2,2,3] and [7]) and 1 without.',
  }],
  'combinations-vs-permutations': [{
    id: 'LC77', title: 'Combinations', url: 'https://leetcode.com/problems/combinations/',
    discriminates:
      'whether the order of the chosen items makes a distinct answer. Choosing 2 from 4 is 6 ways '
      + 'as a combination and 12 as a permutation — a factor of k! that grows fast.',
  }],
  'exchange-argument': [{
    id: 'LC1029', title: 'Two City Scheduling', url: 'https://leetcode.com/problems/two-city-scheduling/',
    discriminates:
      'that the given order is as good as any. Summed completion time on durations [5,1,3] is 14 '
      + 'shortest-first and 20 as given — swapping any adjacent out-of-order pair improves it, '
      + 'which is the exchange argument in one line.',
  }],
  'interval-scheduling': [{
    id: 'LC435', title: 'Non-overlapping Intervals', url: 'https://leetcode.com/problems/non-overlapping-intervals/',
    discriminates:
      'sorting by start time instead of end time. On [[0,10],[1,2],[3,4],[5,6]] the end-sort keeps '
      + '3 intervals and the start-sort keeps 1, because one early-starting hog eats the schedule.',
  }],
  'greedy-vs-dp': [{
    id: 'LC416B', title: '0/1 Knapsack (Partition Equal Subset Sum family)', url: 'https://leetcode.com/problems/partition-equal-subset-sum/',
    discriminates:
      'that best-value-per-weight-first is optimal when items cannot be split. Items (60,10) '
      + '(100,20) (120,30) at capacity 50 are worth 220 optimally and 160 greedily — the ratio '
      + 'rule is provably right for the fractional version and provably wrong for this one.',
  }],
  'master-theorem': [{
    id: 'LC23', title: 'Merge k Sorted Lists', url: 'https://leetcode.com/problems/merge-k-sorted-lists/',
    discriminates:
      'reading "two recursive calls" as exponential. T(n)=2T(n/2)+n does 10,240 units of work at '
      + 'n=1024, not 1,048,576 — the subproblems shrink, so the branching factor alone tells you '
      + 'nothing.',
  }],
  'binary-search-on-answer': [{
    id: 'LC410', title: 'Split Array Largest Sum', url: 'https://leetcode.com/problems/split-array-largest-sum/',
    discriminates:
      'that the answer is the average load. On [7,2,5,10,8] split in 2 the average says 16 and the '
      + '真 answer is 18 — you are searching a value range under a monotone feasibility test, not '
      + 'computing a mean.',
  }],
  'sort-stability-comparators': [{
    id: 'LC148', title: 'Sort List', url: 'https://leetcode.com/problems/sort-list/',
    discriminates:
      'returning a boolean from a comparator instead of a negative/zero/positive number. On 12 '
      + 'elements it leaves 6 adjacent pairs out of order; on 3 elements it looks fine, which is '
      + 'why it survives a quick check.',
  }],
  'hash-map': [{
    id: 'LC128', title: 'Longest Consecutive Sequence', url: 'https://leetcode.com/problems/longest-consecutive-sequence/',
    discriminates:
      'that a plain object preserves insertion order. Inserting the keys "10", "2", "1" reads back '
      + 'as 1, 2, 10 — integer-like keys are reordered, and a Map is what preserves order.',
  }],
  'heap-priority-queue': [{
    id: 'LC215', title: 'Kth Largest Element in an Array', url: 'https://leetcode.com/problems/kth-largest-element-in-an-array/',
    discriminates:
      'that the heap array is sorted. After pushing 5,3,8,1,9,2 the second smallest is 2 and '
      + 'index 1 of the array holds 3 — the invariant orders each parent against its children '
      + 'and nothing else.',
  }],
  'bst-invariant': [{
    id: 'LC98', title: 'Validate Binary Search Tree', url: 'https://leetcode.com/problems/validate-binary-search-tree/',
    discriminates:
      'checking each node only against its own children. [5,1,6,null,null,3,7] passes every local '
      + 'check and is still invalid, because 3 sits inside 5\'s right subtree — the property is a '
      + 'range constraint inherited from every ancestor.',
  }],
  'two-pointer-window': [{
    id: 'LC209', title: 'Minimum Size Subarray Sum', url: 'https://leetcode.com/problems/minimum-size-subarray-sum/',
    discriminates:
      'shrinking the window with `if` instead of `while`, so it contracts one step per expansion '
      + 'and never finds the tightest window. [2,3,1,2,4,3] with target 7 gives 4 instead of 2.',
  }],
  'prefix-sums': [{
    id: 'LC303B', title: 'Range Sum Query — Immutable (indexing)', url: 'https://leetcode.com/problems/range-sum-query-immutable/',
    discriminates:
      'the off-by-one in the range formula: sum(i..j) is P[j+1]-P[i], not P[j]-P[i]. On [1,2,3,4,5] '
      + 'indices 1..3 that is 9 the right way and 5 the wrong way — it silently drops the last term.',
  }],
  'monotonic-stack': [{
    id: 'LC739', title: 'Daily Temperatures', url: 'https://leetcode.com/problems/daily-temperatures/',
    discriminates:
      'popping on >= instead of >, which merges equal neighbours. [73,74,74,76] should answer '
      + '1,2,1,0 and the loose comparison answers 1,1,1,0 — duplicates are the only input that '
      + 'exposes it.',
  }],
  'backtracking-pruning': [{
    id: 'LC51', title: 'N-Queens', url: 'https://leetcode.com/problems/n-queens/',
    discriminates:
      'that pruning is a constant-factor tidy-up. Six queens explores 153 nodes with the conflict '
      + 'check and 55,987 without — cutting a branch early removes its whole subtree, not one node.',
  }],
  'bit-manipulation': [{
    id: 'LC191', title: 'Number of 1 Bits', url: 'https://leetcode.com/problems/number-of-1-bits/',
    discriminates:
      'that a `>>` loop terminates. On a negative number the sign bit shifts back in forever; the '
      + 'unsigned version counts 31 bits for -3 and the signed loop never finishes.',
  }],
  'string-matching': [{
    id: 'LC28', title: 'Find the Index of the First Occurrence in a String', url: 'https://leetcode.com/problems/find-the-index-of-the-first-occurrence-in-a-string/',
    discriminates:
      'that a naive scan is fine because mismatches usually happen on the first character. On a '
      + 'run of a thousand a\'s searching for ten a\'s and a b, the naive scan makes 10,901 '
      + 'comparisons and KMP makes 2,000.',
  }],

  // ── Graphs ───────────────────────────────────────────────────────────────
  dijkstra: [{
    id: 'LC743', title: 'Network Delay Time', url: 'https://leetcode.com/problems/network-delay-time/',
    discriminates:
      'that a settled node never needs revisiting. With a negative edge that assumption breaks: '
      + 'the greedy pass returns 2 where the true distance is -2, and it does so silently.',
  }],
  'bellman-ford': [{
    id: 'LC787', title: 'Cheapest Flights Within K Stops', url: 'https://leetcode.com/problems/cheapest-flights-within-k-stops/',
    discriminates:
      'that one relaxation round is enough. With the edges supplied in reverse order, one round '
      + 'leaves the far node unreachable and n-1 rounds finds it at cost 4 — the round count is '
      + 'what makes the order not matter.',
  }],
  'bfs-shortest-path': [{
    id: 'LC1091', title: 'Shortest Path in Binary Matrix', url: 'https://leetcode.com/problems/shortest-path-in-binary-matrix/',
    discriminates:
      'that BFS gives the shortest path on a weighted graph. It minimises HOPS: the one-hop route '
      + 'costs 10 and the three-hop route costs 3, and BFS confidently takes the expensive one.',
  }],
  'dfs-traversal': [{
    id: 'LC802', title: 'Find Eventual Safe States', url: 'https://leetcode.com/problems/find-eventual-safe-states/',
    discriminates:
      'treating "already visited" as "on the current path". A diamond DAG revisits a node without '
      + 'any cycle existing; the belief reports a cycle where there is none.',
  }],
  'cycle-detection': [{
    id: 'LC684', title: 'Redundant Connection', url: 'https://leetcode.com/problems/redundant-connection/',
    discriminates:
      'reusing the directed test on an undirected graph. Without the parent skip, the path 0-1-2 '
      + 'reports a cycle immediately — every undirected edge looks like one from the far end.',
  }],
  'topological-sort': [{
    id: 'LC210', title: 'Course Schedule II', url: 'https://leetcode.com/problems/course-schedule-ii/',
    discriminates:
      'emitting a node on DISCOVERY rather than on finish. On 0->1, 0->2, 1->3, 2->3 the discovery '
      + 'order leaves an edge pointing backwards; the finish order (reversed) leaves none.',
  }],
  'union-find': [{
    id: 'LC547', title: 'Number of Provinces', url: 'https://leetcode.com/problems/number-of-provinces/',
    discriminates:
      'unioning the NODES instead of their ROOTS, which silently overwrites an earlier merge. '
      + 'Edges (0,1) (2,3) (0,2) (4,5) are 2 components and the node-union reports 3.',
  }],
  'minimum-spanning-tree': [{
    id: 'LC1584', title: 'Min Cost to Connect All Points', url: 'https://leetcode.com/problems/min-cost-to-connect-all-points/',
    discriminates:
      'taking the cheapest edges without the cycle check. Three weight-1 edges among three nodes '
      + 'total 3 and leave the fourth node unconnected; the real spanning tree costs 7.',
  }],
  'graph-representation': [{
    id: 'LC997', title: 'Find the Town Judge', url: 'https://leetcode.com/problems/find-the-town-judge/',
    discriminates:
      'that the representation is a style choice. Scanning a 500-node sparse graph costs 499 steps '
      + 'as a list and 250,000 as a matrix — the matrix pays for edges that do not exist.',
  }],
  'implicit-grid-graph': [{
    id: 'LC64', title: 'Minimum Path Sum', url: 'https://leetcode.com/problems/minimum-path-sum/',
    discriminates:
      'walking toward the target greedily instead of searching. On a grid whose direct route is '
      + 'walled off, the greedy walk dead-ends and never arrives; the search routes around it in 4.',
  }],
};

const BY_CONCEPT = {
  // Re-keyed from the material-authored table above — references, not copies.
  'base-cases': CATALOG[DFS_WITH_MEMOIZATION].P2,
  'overlapping-subproblems': CATALOG[DFS_WITH_MEMOIZATION].P8,
  'memo-key-state': CATALOG[DFS_WITH_MEMOIZATION].P9,
  'tabulation-order': CATALOG[DFS_WITH_MEMOIZATION].P10,
  ...CONCEPT_PROBLEMS,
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
//
// DUAL LOOKUP (Taylor ruled A, 2026-08-20). The concept path is tried first; the
// material path is the fallback for carves made before the tagger existed —
// including Reynolds' DFS material, the only one with authored coverage on the day
// this shipped. Without the fallback, shipping the concept path would have been a
// straight regression for the one probe that actually works.
//
// The fallback is not permanent. Once tagging has run across the live materials,
// delete the CATALOG branch and this parameter; until then it is three lines that
// guarantee the floor never drops.
//
// `conceptIds` is optional and additive, so every existing two-argument caller
// behaves exactly as it did. Order is deliberate: concept tags are computed from
// what the principle IS, while the material key is an accident of which file it
// arrived in, so the tags are the better evidence when both are present.
function lookupProblems(materialId, principleId, conceptIds) {
  if (Array.isArray(conceptIds) && conceptIds.length > 0) {
    const seen = new Set();
    const out = [];
    for (const conceptId of conceptIds) {
      const problems = BY_CONCEPT[conceptId];
      if (!Array.isArray(problems)) continue;
      for (const p of problems) {
        // A problem authored under two concepts must not appear twice in the
        // candidate set — a duplicate reads to the matcher as corroboration.
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        out.push(p);
      }
    }
    if (out.length > 0) return out;
  }
  if (!materialId || !principleId) return [];
  const byPrinciple = CATALOG[materialId];
  if (!byPrinciple) return [];
  const problems = byPrinciple[principleId];
  return Array.isArray(problems) ? problems : [];
}

// True when a material has any authored coverage at all — used to skip the
// matcher entirely (and its model call) rather than call it and get nothing.
// Concept tags count: a carve with any tagged principle may have coverage even
// though its materialId appears nowhere in CATALOG, which is the whole point.
function hasCoverage(materialId, conceptIds) {
  if (Array.isArray(conceptIds) && conceptIds.some((id) => Array.isArray(BY_CONCEPT[id]))) return true;
  return Boolean(materialId && CATALOG[materialId]);
}

module.exports = {
  CATALOG, BY_CONCEPT, lookupProblems, hasCoverage, DFS_WITH_MEMOIZATION,
  CLOSING_PROBLEMS, lookupClosingProblem,
};
