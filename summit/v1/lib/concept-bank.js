// ── Concept bank — the material-independent key for the catalog ────────────
//
// IN ONE LINE: the closed list of algorithms concepts a carve's principles get
// tagged with, so authored problems can be looked up by WHAT A PRINCIPLE IS
// ABOUT rather than by which PDF it came from.
//
// WHY (Taylor, 2026-08-20). lib/misconception-catalog.js is keyed by materialId
// — the UUID of one specific upload. Reynolds' DFS material has coverage; every
// other upload he makes this semester has none, and its cards degrade to
// belief-only. Authoring per upload does not scale; authoring per CONCEPT does,
// because a course's concept set is finite and knowable in advance while its
// uploads are not.
//
// THE LIST IS CLOSED, AND THAT IS THE POINT. The tagger model CHOOSES from these
// ids and may never invent one — the same posture the catalog already takes with
// problems (see misconception-catalog.js: the model picks, it does not fabricate).
// A principle that matches nothing gets an empty tag list, which is a first-class
// outcome: the card degrades to belief-only, exactly as an untagged carve does
// today. A rising no-match rate is the signal that this list needs a new entry,
// which is how it is meant to grow.
//
// SCOPE: a standard undergraduate algorithms course, reconstructed from the
// public canon (CLRS/Sedgewick chapter structure + the LeetCode topic taxonomy)
// rather than from any one instructor's syllabus. The bank is UNORDERED — it does
// not care which week a concept is taught, only that it is present when a lecture
// on it arrives. That is what makes it usable without a syllabus.
//
// NOT A CURRICULUM. Nothing here is shown to a learner and nothing here drives
// teaching. It is a lookup key. Editing a `name` is cosmetic; editing an `id` is
// a breaking change, because ids are persisted into probe_payload on every carve.
//
// AUDIT: ids are persisted (probe_materials.probe_payload.principle_hierarchy[].concepts).
// Renaming or removing an id silently orphans every carve already tagged with it —
// those principles keep a tag that resolves to nothing and quietly lose coverage.
// Add freely; never rename in place.

// `blurb` is written FOR THE TAGGER MODEL, not for a human reader: it is the only
// thing distinguishing two adjacent concepts at match time, so it should name what
// the principle would have to be ABOUT, not restate the title.
const CONCEPTS = [
  // ── Complexity & analysis ────────────────────────────────────────────────
  { id: 'asymptotic-notation', name: 'Asymptotic notation', area: 'complexity', blurb: 'Big-O / Theta / Omega as bounds; what growth rate means and what it hides.' },
  { id: 'recurrence-solving', name: 'Recurrence solving', area: 'complexity', blurb: 'Deriving the cost of a recursive call tree; recursion-tree and substitution methods.' },
  { id: 'amortized-analysis', name: 'Amortized analysis', area: 'complexity', blurb: 'Averaging cost across a sequence of operations rather than per operation.' },
  { id: 'time-space-tradeoff', name: 'Time-space tradeoff', area: 'complexity', blurb: 'Spending memory to save time or the reverse; when extra storage buys a better bound.' },

  // ── Recursion & dynamic programming ──────────────────────────────────────
  { id: 'base-cases', name: 'Base case definition', area: 'dp', blurb: 'What the recursion returns at the smallest input, and what that value must be for the count or optimum to come out right.' },
  // NARROWED 2026-08-20 after the first live tagging run on Reynolds' DFS carve:
  // the original blurb ("expressing a problem in terms of smaller instances of
  // itself") matched 5 of 13 principles as a second tag, because in a recursion
  // lecture nearly everything is arguably about recursion. A concept that broad is
  // a junk drawer — it drags every recurrence problem into the candidate set for
  // principles that are really about caching, ordering, or space, and a wide pool
  // is where near-misses start outnumbering real ones. The exclusion clause is
  // load-bearing, not decoration.
  { id: 'recurrence-relation', name: 'Writing the recurrence relation', area: 'dp', blurb: 'Deriving or stating the recurrence EQUATION itself — f(n) in terms of f(n-1), f(n-2), and so on. Tag this ONLY when producing that relation is what the principle is about. Do NOT tag it for a principle that merely involves recursion, or that is really about caching, iteration order, space, or runtime.' },
  { id: 'overlapping-subproblems', name: 'Overlapping subproblems', area: 'dp', blurb: 'The same subproblem recurring across branches — the actual trigger for DP, as opposed to mere exponential growth.' },
  { id: 'optimal-substructure', name: 'Optimal substructure', area: 'dp', blurb: 'An optimal solution containing optimal solutions to its subproblems, and when that fails.' },
  { id: 'memo-key-state', name: 'Memo key is the full state', area: 'dp', blurb: 'What the cache is keyed on; a key that omits part of the state returns a stale answer.' },
  { id: 'tabulation-order', name: 'Tabulation and iteration order', area: 'dp', blurb: 'Bottom-up DP; which loop is outer, which direction a loop runs, and what the answer counts as a result.' },
  { id: 'state-dimensionality', name: 'State-space dimensionality', area: 'dp', blurb: 'How many variables the state needs; adding or dropping a dimension.' },
  { id: 'rolling-array', name: 'Rolling-array space reduction', area: 'dp', blurb: 'Keeping only the last row or two of the table instead of all of it.' },
  { id: 'solution-reconstruction', name: 'Reconstructing the solution', area: 'dp', blurb: 'Recovering the actual choices, not just the optimal value.' },
  { id: 'bounded-vs-unbounded', name: '0/1 vs unbounded selection', area: 'dp', blurb: 'Whether an item may be reused; the difference shows up as loop direction or ordering.' },
  { id: 'combinations-vs-permutations', name: 'Combinations vs permutations', area: 'dp', blurb: 'Whether order of choices counts as a distinct solution.' },

  // ── Graphs ───────────────────────────────────────────────────────────────
  { id: 'graph-representation', name: 'Graph representation', area: 'graphs', blurb: 'Adjacency list vs matrix and what each costs.' },
  { id: 'bfs-shortest-path', name: 'BFS and unweighted shortest path', area: 'graphs', blurb: 'Layer-by-layer traversal; why BFS gives shortest paths only when edges are unweighted.' },
  { id: 'dfs-traversal', name: 'DFS, visited set, recursion stack', area: 'graphs', blurb: 'Depth-first traversal and the difference between "visited" and "on the current path".' },
  { id: 'cycle-detection', name: 'Cycle detection', area: 'graphs', blurb: 'Finding cycles, and why the directed and undirected tests differ.' },
  { id: 'topological-sort', name: 'Topological sort', area: 'graphs', blurb: 'Ordering a DAG so every edge points forward; dependency resolution.' },
  { id: 'union-find', name: 'Connected components and union-find', area: 'graphs', blurb: 'Grouping nodes into components; disjoint-set union with path compression.' },
  { id: 'dijkstra', name: 'Dijkstra and non-negative weights', area: 'graphs', blurb: 'Greedy shortest path with a priority queue, and why a negative edge breaks it.' },
  { id: 'bellman-ford', name: 'Bellman-Ford and negative cycles', area: 'graphs', blurb: 'Relaxation over all edges; detecting a negative cycle.' },
  { id: 'minimum-spanning-tree', name: 'Minimum spanning tree', area: 'graphs', blurb: 'Kruskal and Prim; the cut property that makes the greedy choice safe.' },
  { id: 'implicit-grid-graph', name: 'Grid as an implicit graph', area: 'graphs', blurb: 'Treating cells as nodes and moves as edges without building a graph structure.' },

  // ── Greedy ───────────────────────────────────────────────────────────────
  { id: 'exchange-argument', name: 'Exchange argument', area: 'greedy', blurb: 'Proving a greedy choice is safe by transforming any optimal solution into it.' },
  { id: 'interval-scheduling', name: 'Interval scheduling and sort key', area: 'greedy', blurb: 'Choosing what to sort by; the wrong key gives a plausible but suboptimal schedule.' },
  { id: 'greedy-vs-dp', name: 'The greedy-vs-DP boundary', area: 'greedy', blurb: 'When a locally optimal choice is provably global, and when it is not.' },

  // ── Divide & conquer / search / sort ─────────────────────────────────────
  { id: 'master-theorem', name: 'Master theorem', area: 'divide', blurb: 'Closed-form cost for divide-and-conquer recurrences.' },
  { id: 'partition-merge-invariants', name: 'Partition and merge invariants', area: 'divide', blurb: 'What quicksort partitioning and mergesort merging must maintain to be correct.' },
  { id: 'binary-search-invariant', name: 'Binary search invariant', area: 'divide', blurb: 'Which half provably holds the answer; the loop bounds and termination that follow.' },
  { id: 'binary-search-on-answer', name: 'Binary search on the answer', area: 'divide', blurb: 'Searching a value range under a monotone feasibility predicate rather than an array.' },
  { id: 'sort-stability-comparators', name: 'Sort stability and comparators', area: 'divide', blurb: 'Whether equal elements keep their order; what makes a comparator well-defined.' },

  // ── Data structures ──────────────────────────────────────────────────────
  { id: 'hash-map', name: 'Hash maps', area: 'structures', blurb: 'Average-case lookup, collision handling, and the absence of any ordering guarantee.' },
  { id: 'heap-priority-queue', name: 'Heap / priority queue', area: 'structures', blurb: 'The heap invariant and what it does and does not order.' },
  { id: 'bst-invariant', name: 'BST invariant and balance', area: 'structures', blurb: 'The ordering property, and why an unbalanced tree loses its bound.' },
  { id: 'two-pointer-window', name: 'Two pointers / sliding window', area: 'structures', blurb: 'Maintaining a window invariant while both ends advance monotonically.' },
  { id: 'prefix-sums', name: 'Prefix sums and difference arrays', area: 'structures', blurb: 'Precomputing cumulative totals for constant-time range queries.' },
  { id: 'monotonic-stack', name: 'Monotonic stack', area: 'structures', blurb: 'Keeping a stack sorted to answer next-greater / previous-smaller in one pass.' },

  // ── Other ────────────────────────────────────────────────────────────────
  { id: 'backtracking-pruning', name: 'Backtracking and pruning', area: 'other', blurb: 'Systematic search with undo, and cutting branches that cannot succeed.' },
  { id: 'bit-manipulation', name: 'Bit manipulation and subset enumeration', area: 'other', blurb: 'Using bits as a set; iterating subsets via integer masks.' },
  { id: 'string-matching', name: 'String matching', area: 'other', blurb: 'Substring search and the preprocessing that beats the naive scan.' },
];

const CONCEPT_IDS = CONCEPTS.map((c) => c.id);
const BY_ID = new Map(CONCEPTS.map((c) => [c.id, c]));

// True when the id is in the closed list. The tagger uses this to DISCARD an
// invented id rather than persist it — a fabricated tag would look identical to a
// real one at lookup time and silently mis-route a learner.
function isConceptId(id) {
  return BY_ID.has(id);
}

function getConcept(id) {
  return BY_ID.get(id) || null;
}

// The list as the tagger sees it: one line per concept, id first so the model is
// copying a token rather than composing one.
function conceptListForPrompt() {
  return CONCEPTS.map((c) => `${c.id} — ${c.name}: ${c.blurb}`).join('\n');
}

module.exports = {
  CONCEPTS, CONCEPT_IDS, isConceptId, getConcept, conceptListForPrompt,
};
