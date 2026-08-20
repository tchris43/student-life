# Concept bank — standard algorithms course

**Status:** draft authoring target, 2026-08-20. Not wired to anything yet.

## Why this exists

The misconception catalog is keyed by **materialId** — the UUID of one specific
upload ([lib/misconception-catalog.js:31](../lib/misconception-catalog.js)). Reynolds' DFS PDF has
coverage; every other upload he makes this semester gets none, and its cards
degrade to belief-only.

The fix is to author against **concepts** instead of materials, and let each carve
bind itself by tagging its principles with concept ids. Then a week-9 lecture
nobody has seen already has coverage, because the concept was authored in week 0.

We do not have Reynolds' syllabus and we are not algorithms experts. Neither is
required:

- **No syllabus needed.** The bank is unordered — it does not care which week he
  teaches memoization, only that the concept is present when the lecture arrives.
  A CS algorithms course is one of the most standardized syllabi that exists.
- **No expertise needed.** Correctness is gated by
  [lib/misconception-catalog-checks.js](../lib/misconception-catalog-checks.js), which makes every
  entry's claim runnable. See the authoring contract below.
- **Gaps report themselves.** An uncovered concept produces a no-match, which the
  catalog already treats as a first-class outcome and a growth signal
  ([misconception-catalog.js:15-20](../lib/misconception-catalog.js)).

## The authoring contract

Every entry added to the catalog must carry a **falsifiable numeric claim** and a
check that runs it. The pattern the existing good entries already follow:

> "coins=[1,2,5], amount=5 is 4 the right way and 9 the wrong way"

Concretely, per entry:

1. **The wrong belief**, stated as something the learner thinks is TRUE.
2. **A problem** that punishes it.
3. **`discriminates`** — what the belief costs *here*, not what the topic is.
4. **A check** in `misconception-catalog-checks.js`: two miniature implementations
   (correct, and the one a learner holding the belief writes) plus the declared
   numbers they produce. The gate asserts both reproduce **and that they differ**.

An entry whose claim cannot be made runnable is a hypothesis, not an authored
entry. It goes in `UNVERIFIED` with a reason and waits for a human ruling.

**This is stronger than expert review, not weaker** — an expert's sign-off is a
judgment nobody can re-check; a discriminator that runs is re-checked on every
push.

### What the check does NOT prove

It proves the discriminator is real — this belief does change the answer on this
input. It does not prove the problem is well-chosen *pedagogically*, or that the
belief is one learners actually hold. That judgment stays with Scott.

## The concept list (42)

✅ = authored in the catalog today. 4 of 42, ≈10% coverage.
At 2–3 problems each, the full bank is ~100–120 entries.

### Complexity & analysis (4)
1. Asymptotic notation — O / Θ / Ω
2. Recurrence solving / recursion-tree cost
3. Amortized analysis
4. Time–space tradeoff

### Recursion & dynamic programming (11)
5. Base case definition ✅ *(P2)*
6. Recurrence / recursive case
7. Overlapping subproblems — the DP trigger ✅ *(P8)*
8. Optimal substructure
9. Memo key = the full state ✅ *(P9)*
10. Tabulation & iteration order ✅ *(P10)*
11. State-space dimensionality
12. Rolling-array space reduction
13. Reconstructing the solution, not just the value
14. 0/1 vs unbounded selection
15. Combinations vs permutations counting

### Graphs (10)
16. Representation — adjacency list vs matrix
17. BFS & unweighted shortest path
18. DFS, visited set, recursion stack
19. Cycle detection — directed vs undirected
20. Topological sort
21. Connected components / union-find
22. Dijkstra & why non-negative weights
23. Bellman-Ford & negative cycles
24. MST — Kruskal / Prim, the cut property
25. Grid as an implicit graph

### Greedy (3)
26. Exchange argument — when greedy is provably valid
27. Interval scheduling & choice of sort key
28. The greedy-vs-DP boundary

### Divide & conquer / search / sort (5)
29. Master theorem
30. Partition & merge invariants
31. Binary search invariant + boundaries
32. Binary search on the answer — predicate monotonicity
33. Sort stability & comparator correctness

### Data structures (6)
34. Hash map — collisions, no ordering guarantee
35. Heap / priority-queue invariant
36. BST invariant & balance
37. Two pointers / sliding window invariant
38. Prefix sums & difference arrays
39. Monotonic stack

### Other (3)
40. Backtracking & pruning
41. Bit tricks / subset enumeration
42. String matching basics

## Open

- ~~The carve-time binding is not built.~~ **BUILT 2026-08-20.** `lib/concept-tagger.js`
  tags each principle at carve time and the tags persist into
  `probe_payload.principle_hierarchy[].concepts`; `lookupProblems` reads them first and
  falls back to the material key for untagged carves. **Never watched on a real upload** —
  the next carve is the first live run.
- **Only 4 of 42 concepts are authored.** The binding works; the bank is ~10% full, so
  most tagged principles still resolve to nothing and degrade to belief-only. Authoring
  the remaining entries (each with a runnable check) is the next piece.
- **Email Reynolds for the course schedule.** Not a blocker (the bank is
  unordered), but it turns "standard course" into "his course" and reads as
  investment to the buyer.
- **LC104 was dropped, not parked** (Taylor, 2026-08-20) — its discriminator claim did not
  reproduce. The belief ("stop at a leaf, not at null") still has no problem behind it; if
  Scott finds one, it needs a passing check before it goes back in.
