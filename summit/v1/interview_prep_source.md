# Technical Interview Prep — Source Doc

**What this is:** a pattern-recognition reference, not a textbook. It does not teach you what a heap is. It teaches you how to *recognize*, in the first 30 seconds of reading a problem, which tool the problem is asking for — and how to tell it apart from the tool that looks almost identical.

**How to use it:** grind problems on LeetCode/NeetCode as the primary work. After each problem you got wrong or got slowly, come back and add a line to that pattern's **Where I got it wrong** section. That section is the whole point; everything above it is scaffolding.

**Format of each page:**
1. **Cue** — what in the problem statement signals this pattern
2. **The move** — the skeleton, ~5 lines, not full code
3. **Discriminator** — the nearest-neighbor pattern and how to tell them apart
4. **Where I got it wrong** — you fill this in as you go

**Pattern index**

1. [Two Pointers](#two-pointers)
2. [Sliding Window](#sliding-window)
3. [Binary Search](#binary-search)
4. [Hashing & Counting](#hashing--counting)
5. [Stack & Monotonic Stack](#stack--monotonic-stack)
6. [Heap / Top-K](#heap--top-k)
7. [Intervals](#intervals)
8. [Linked List](#linked-list)
9. [Trees](#trees)
10. [Graphs](#graphs)
11. [Backtracking](#backtracking)
12. [Dynamic Programming](#dynamic-programming)
13. [Greedy](#greedy)
14. [Bit Manipulation](#bit-manipulation)

---

## Two Pointers

**Complexity:** O(n) after sorting, so O(n log n) overall if you had to sort. O(1) extra space.

### 1. Cue

- The array is **sorted**, or sorting it doesn't destroy the problem. This is the dominant signal.
- You're looking for a **pair or triple satisfying a numeric relation** — "two numbers that sum to target", "closest pair", "three numbers summing to zero".
- **In-place partition or compaction** — "remove duplicates in place", "move zeroes to the end", "partition by a predicate". Here one pointer is *read* and one is *write*.
- **Palindrome / symmetry** checks — compare from both ends inward.

The unifying idea: at each step you can look at the two ends and **prove** which pointer to move, eliminating a whole row or column of the O(n²) search space.

### 2. The move

Converging (the classic):

```
left, right = 0, n - 1
while left < right:
    cur = arr[left] + arr[right]
    if cur == target: return (left, right)
    elif cur < target: left += 1      # need bigger — only left can help
    else:              right -= 1     # need smaller — only right can help
```

Fast/slow read-write (in-place compaction):

```
write = 0
for read in range(n):
    if keep(arr[read]):
        arr[write] = arr[read]
        write += 1
return write        # new logical length
```

Bugs live in:

- **The proof of which pointer to move.** If you can't say out loud *why* moving `left` can never skip the answer, you don't have a two-pointer problem — you're guessing.
- **Duplicate skipping** in 3Sum-style problems. After recording a hit, advance past equal values on *both* sides or you emit duplicate triples.
- **`left < right` vs `left <= right`.** With `<=` you compare an element to itself, which is wrong for pair problems and right for some palindrome/partition variants. Decide deliberately.

### 3. Discriminator

**vs. Sliding Window.** Both use two indices. Converging two-pointers start at opposite ends and move *toward* each other, and the region between them is the shrinking *search space*. Sliding window moves both pointers in the *same* direction and the region between them is the *answer object*. Tell: two-pointers usually needs sorted input; window usually can't sort because order is the problem.

**vs. Hash Map.** Two Sum on an *unsorted* array with **indices** required is a hash map problem — sorting destroys the indices. Two Sum on a *sorted* array is two pointers. If the problem hands you sorted input, that's the interviewer telling you which one they want.

**vs. Binary Search.** Both exploit sortedness. Binary search when you're looking for **one thing against a fixed condition**; two pointers when the condition **couples two positions** and moving one changes what the other should be.

### 4. Where I got it wrong

*(One line per miss: the problem, what you reached for, what it actually was, the cue you missed.)*

- 

---

## Sliding Window

**Complexity:** O(n) time, O(1) or O(k) space. Each element enters the window once and leaves once.

### 1. Cue

- The words **"contiguous"**, **"substring"**, or **"subarray"** — strongest single signal. Non-contiguous means it's *not* a window.
- An **optimization over that contiguous range**: longest / shortest / maximum sum / minimum length.
- A **constraint that gets worse as the window grows** and better as it shrinks — "at most K distinct characters", "sum ≥ target", "no repeated characters". This monotonicity is what makes the sweep valid.

Two sub-shapes; know which one you're in before writing a line:

- **Fixed window** — size is given. Slide by one: add right, remove left. No inner loop.
- **Variable window** — you're searching for the size. Expand right greedily, shrink left only while the constraint is violated.

### 2. The move

```
left = 0
state = empty            # counter, sum, set — whatever the constraint needs
best = 0

for right in range(n):
    add arr[right] to state
    while constraint_violated(state):
        remove arr[left] from state
        left += 1
    best = max(best, right - left + 1)
```

Three things to get right, and they are where the bugs live:

- **`while`, not `if`**, on the shrink. One removal may not restore the constraint.
- **Where you record `best`.** After the shrink loop the window is valid — record there. Record before and you count invalid windows.
- **The state update must be exactly reversible.** Whatever `add` does, `remove` must undo. A hash *set* silently breaks when duplicates exist, which is why "at most K distinct" needs a counter, not a set.

Fixed window is the same skeleton with the `while` replaced by a single conditional removal once `right - left + 1 > k`.

### 3. Discriminator

**vs. Two Pointers (converging).** See above — same direction and the span *is* the answer, vs. opposite directions and the span is the search space.

**vs. Prefix Sum / Hash Map.** Sliding window requires the constraint be **monotonic in window size** — if a window is invalid, every larger window containing it is invalid too. The classic trap: **"subarray sum equals K with negative numbers allowed."** Adding an element can now *decrease* the sum, so growing doesn't monotonically worsen the constraint. That's prefix-sum + hash map, not a window. With all-positive numbers the same problem *is* a window. **See negatives in a sum-constrained subarray problem → stop and re-derive.**

**vs. Dynamic Programming.** If the answer for a range depends on *choices made inside* the range (skip this element or not), it's DP. Window works only when validity is a pure function of the window's current contents.

### 4. Where I got it wrong

- 

---

## Binary Search

**Complexity:** O(log n) on an array. On "binary search the answer", O(log(range) × cost of the check).

### 1. Cue

Two very different families, and the second is the one that separates candidates.

**Family A — search a sorted array.**
- Input is sorted (or rotated-sorted, or sorted along rows/columns).
- You want a specific element, or a **boundary**: first element ≥ x, last element ≤ x, insertion point, count of a value.

**Family B — binary search on the answer.** The array isn't what you search; the *answer space* is.
- The problem asks for a **minimum-maximum or maximum-minimum**: "minimize the largest sum", "smallest speed such that she finishes in time", "maximum number of days you can...".
- You can write a function `feasible(x) -> bool` that is **monotonic**: false, false, false, true, true, true (or the mirror). You're finding the flip point.
- Tell: the answer is a **number in a range**, and checking a candidate answer is much easier than constructing the optimal one.

**If you see "minimize the maximum" or "maximum such that", write down `feasible(x)` before anything else.** That's the whole problem; the binary search around it is boilerplate.

### 2. The move

Boundary search (prefer this over the return-on-equal form — it generalizes and has fewer edge cases):

```
lo, hi = 0, n              # hi exclusive; search space is [lo, hi)
while lo < hi:
    mid = lo + (hi - lo) // 2
    if condition(mid):     # condition is monotone false...false,true...true
        hi = mid           # mid might be the answer — keep it
    else:
        lo = mid + 1       # mid is definitely not — discard it
return lo                  # first index where condition is true
```

Binary search on the answer is the identical loop with `lo, hi` as answer bounds and `condition = feasible`.

Bugs live in:

- **Not defining the invariant.** Write down in words what `lo` and `hi` mean before you write the loop. Nearly every off-by-one is a fuzzy invariant, not a typo.
- **`hi = mid` vs `hi = mid - 1`.** Pairs with whether `hi` is inclusive. Mixing conventions is the #1 infinite loop.
- **Overflow-safe mid** — `lo + (hi - lo) // 2`. Doesn't matter in Python, does in Java/C++, and interviewers notice.
- **Termination.** If `lo` can equal `mid` and you set `lo = mid`, you loop forever. Either discard `mid` on that branch or use the upper-mid `lo + (hi - lo + 1) // 2`.

### 3. Discriminator

**vs. Two Pointers.** Both need order. Binary search when a **single position** is determined by a condition you can test independently. Two pointers when the decision **couples two positions**.

**vs. Heap.** "Kth largest element" can go either way. Heap is O(n log k) and streams. Binary-search-on-value is right when the values live in a known numeric range and counting "how many ≤ x" is cheap — common in matrix problems ("Kth smallest in a sorted matrix").

**vs. Sorting then scanning.** If you'd sort anyway, and the scan is O(n), the sort dominates at O(n log n) and binary search buys nothing. Binary search pays off when the data is **already** sorted, or when you're searching an answer *range* rather than the data.

**The rotated-array trap.** In rotated sorted arrays, exactly one half of `[lo, mid]` / `[mid, hi]` is properly sorted. Identify which by comparing `arr[lo]` to `arr[mid]`, then test whether the target lies inside that sorted half. Getting this backwards is the standard failure.

### 4. Where I got it wrong

- 

---

## Hashing & Counting

**Complexity:** O(n) time, O(n) space. You are explicitly trading memory for time.

### 1. Cue

- **"Have I seen this before?"** — duplicates, first unique, contains-nearby-duplicate.
- **Frequency matters** — anagrams, "most common", "k most frequent", "can you rearrange into...".
- **Grouping by a derived key** — group anagrams (key = sorted string or letter-count tuple), group by row pattern, group by slope.
- **Complement lookup** — Two Sum unsorted: for each `x`, has `target - x` been seen?
- **Prefix sums with a map** — "count subarrays summing to K", especially **with negative numbers** (where the window technique fails). Key insight: `sum(i..j) == K` ⟺ `prefix[j] - prefix[i-1] == K` ⟺ `prefix[i-1] == prefix[j] - K`. So store prefix sums seen so far and look up the complement.

The meta-cue: you catch yourself about to write a nested loop that re-scans earlier elements. That inner scan is almost always a hash lookup.

### 2. The move

Complement / seen-set:

```
seen = {}                       # value -> index (or count)
for i, x in enumerate(arr):
    if target - x in seen:
        return (seen[target - x], i)
    seen[x] = i                 # insert AFTER the check — avoids matching x with itself
```

Prefix sum + map (counts subarrays summing to K, negatives allowed):

```
counts = {0: 1}                 # empty prefix — the seed that handles "starts at index 0"
running, total = 0, 0
for x in arr:
    running += x
    total += counts.get(running - K, 0)
    counts[running] = counts.get(running, 0) + 1
```

Bugs live in:

- **Insert order.** Check-then-insert, or you match an element with itself.
- **The `{0: 1}` seed.** Forget it and you miss every subarray starting at index 0. This is the single most common prefix-sum bug.
- **Key choice for grouping.** Sorted-string keys are O(k log k) per word; a 26-length count tuple is O(k). Mention the tradeoff.
- **Mutable keys.** Lists aren't hashable; use tuples.

### 3. Discriminator

**vs. Sliding Window.** Both handle subarray-sum problems. Window requires all-positive (monotonic growth). Hash + prefix sum handles **negatives** and handles **exact equality** rather than "at most / at least". Negatives present, or exact-sum-equals-K → hash.

**vs. Sorting.** Sorting gives you O(n log n) and O(1) space; hashing gives O(n) and O(n) space. If the interviewer says "can you do it without extra space", they're pushing you to sorting or two pointers. If they say "can you do better than O(n log n)", they're pushing you to a hash.

**vs. Counting sort / bucket.** When the key space is small and bounded (26 letters, values 1..n, frequencies 0..n), an **array** beats a hash map — same idea, better constants, and it's the trick behind O(n) "top K frequent" via frequency buckets.

### 4. Where I got it wrong

- 

---

## Stack & Monotonic Stack

**Complexity:** O(n) — each element is pushed once and popped at most once. The nested-looking loop is still linear; say this out loud in the interview.

### 1. Cue

**Plain stack:**
- **Matching / nesting** — valid parentheses, expression evaluation, decoding nested strings like `3[a2[c]]`, simplifying file paths.
- **Undo / most-recent-first** semantics.
- **Iterative DFS** (see Trees/Graphs).

**Monotonic stack** — this is the one worth drilling:
- **"Next greater element"**, "previous smaller element", "days until a warmer temperature".
- **Largest rectangle in histogram**, "trapping rain water", "maximal rectangle in a binary matrix" — all the same machine.
- Generally: for each element, find the **nearest element on one side satisfying an inequality**.

The tell: you want, for every index, a *relationship to the nearest qualifying neighbor*, and the brute force is a nested backward scan.

### 2. The move

Next greater element to the right:

```
stack = []                       # holds INDICES, values decreasing bottom -> top
result = [-1] * n

for i in range(n):
    while stack and arr[stack[-1]] < arr[i]:
        result[stack.pop()] = arr[i]   # arr[i] is the next greater for that popped index
    stack.append(i)
# anything left on the stack has no next greater — stays -1
```

Bugs live in:

- **Store indices, not values.** You almost always need the distance or the span, and you can always get the value from the index.
- **`<` vs `<=`** decides how ties are handled — matters enormously in histogram/rectangle problems where equal heights must not double-count.
- **Draining the stack after the loop.** Leftovers are the "no such neighbor" cases; either seed the result array with the sentinel or drain explicitly.
- **Sentinels.** Largest-rectangle-in-histogram gets much simpler if you append a virtual `0` bar at the end to force a full drain.

### 3. Discriminator

**vs. plain iteration with a variable.** If you only need a running max/min, a single variable suffices. You need the *stack* when older candidates can become relevant again after a newer one is disqualified.

**vs. Heap.** Heap gives you the **global** extreme; monotonic stack gives you the **nearest** qualifying neighbor in position order. "Which is biggest overall" → heap. "Which is the first bigger one to my right" → stack.

**vs. Monotonic Deque.** Sliding-window-maximum needs removal from **both** ends (expired-from-the-left, dominated-from-the-right), so it's a deque, not a stack. Cue: a monotonic problem that *also* has a window size.

**vs. Recursion.** Any recursion can be a stack. Reach for the explicit stack when depth risks blowing the call stack, or when the interviewer says "now do it iteratively".

### 4. Where I got it wrong

- 

---

## Heap / Top-K

**Complexity:** push/pop O(log n), peek O(1). Top-K over a stream: O(n log k). Heapify an existing array: O(n), not O(n log n) — a nice detail to know.

### 1. Cue

- **"K largest / K smallest / K most frequent / K closest."** The word "K" next to a superlative is the signal.
- **"Median of a data stream"** → two heaps (max-heap for the low half, min-heap for the high half).
- **Merging k sorted things** — lists, arrays, streams.
- **Scheduling / simulation** where you repeatedly need "the next thing to finish" — task schedulers, meeting rooms, CPU intervals.
- Data arrives as a **stream** or is too large to sort, and you only need a small slice of it.

### 2. The move

Top-K largest with a **min**-heap of size k (the inversion trips people up — you keep a min-heap so the *weakest survivor* is cheap to evict):

```
heap = []                        # min-heap, size <= k
for x in stream:
    heappush(heap, x)
    if len(heap) > k:
        heappop(heap)            # evict the smallest — it can't be in the top k
return heap                      # the k largest, unordered
```

Merging k sorted lists:

```
heap = [(lst[0], list_id, 0) for each non-empty list]
heapify(heap)
while heap:
    val, lid, idx = heappop(heap)
    emit(val)
    if idx + 1 < len(lists[lid]):
        heappush(heap, (lists[lid][idx+1], lid, idx+1))
```

Bugs live in:

- **Min vs max heap direction.** Top-K *largest* uses a *min*-heap. Say the reason out loud: the heap root is the one you want to throw away.
- **Max-heap in Python** — `heapq` is min-only; negate values, and remember to negate back.
- **Tie-breaking on tuples.** If the second tuple element isn't comparable (a raw object), ties crash. Insert a counter as a tiebreaker.
- **Heap ≠ sorted.** The heap's internal array is not sorted order; only the root is guaranteed. Sort at the end if order is required.

### 3. Discriminator

**vs. Sorting.** Sorting is O(n log n) and gives you everything; a heap is O(n log k) and gives you k. When k is small relative to n, or the data streams, heap wins. When k ≈ n, just sort — and say so.

**vs. Quickselect.** For "Kth largest" in a static in-memory array, quickselect is O(n) average and beats the heap. Heap wins on streams, on "give me all k", and when worst-case matters (quickselect degrades to O(n²)). Naming quickselect as the alternative is a strong signal in an interview even if you implement the heap.

**vs. Bucket sort.** "Top K frequent elements" has an O(n) solution: bucket by frequency (frequency is bounded by n), then walk buckets from the top. Strictly better than the heap here — a known "can you do better than O(n log k)?" follow-up.

**vs. Monotonic deque.** Sliding window maximum looks like a heap problem but has an O(n) deque solution because elements *expire* by position. Heap needs lazy deletion to handle expiry, which is clumsier.

### 4. Where I got it wrong

- 

---

## Intervals

**Complexity:** O(n log n), dominated by the sort. Nearly every interval problem starts with a sort — the only real decision is *sort by what*.

### 1. Cue

- Input is a list of **`[start, end]`** pairs — meetings, bookings, ranges, flights, sensor windows.
- The verbs: **merge**, **insert**, **overlap**, **conflict**, **how many rooms/resources**, **minimum removals to make non-overlapping**.
- Also fires on problems that don't *look* like intervals: car-pooling with pickup/dropoff points, "how many employees are in the building at once", skyline problems.

### 2. The move

Merge overlapping:

```
sort by start
out = [intervals[0]]
for cur in intervals[1:]:
    if cur.start <= out[-1].end:            # overlap
        out[-1].end = max(out[-1].end, cur.end)   # max() is required, not cur.end
    else:
        out.append(cur)
```

Max concurrent (rooms needed) — the **sweep line**, worth knowing cold:

```
events = [(start, +1) for each] + [(end, -1) for each]
sort events        # ties: process -1 before +1 if touching intervals don't conflict
cur = best = 0
for _, delta in events:
    cur += delta
    best = max(best, cur)
```

Bugs live in:

- **`max(out[-1].end, cur.end)`.** The next interval can be fully *contained* in the current one. Assigning `cur.end` blindly shrinks the merged interval — a silent wrong answer that passes small tests.
- **Sort key.** Merging sorts by **start**. "Maximum non-overlapping intervals" / "minimum removals" sorts by **end** — that's the classic greedy, and using start there gives the wrong answer.
- **Closed vs half-open.** Does `[1,2]` overlap `[2,3]`? Meetings usually no; physical ranges usually yes. **Ask the interviewer.** It decides `<` vs `<=` and the event-tie order in the sweep.

### 3. Discriminator

**vs. Greedy.** Interval scheduling *is* a greedy problem — the pattern is "sort by end, take the earliest-ending compatible one". Filed here because the sort key is the whole decision.

**vs. Heap.** Meeting Rooms II has two standard solutions: the sweep-line above, or a min-heap of end times where you pop every room that's freed before the current start. Both O(n log n). The sweep line generalizes better to "how many at time t"; the heap generalizes better to "which specific room".

**vs. Prefix sum / difference array.** When times are small bounded integers, the sweep becomes a difference array: `+1` at start, `-1` at end, prefix-sum the whole timeline. O(range) instead of O(n log n) — better when n is huge and the range is small.

### 4. Where I got it wrong

- 

---

## Linked List

**Complexity:** O(n) time, and the point of most of these problems is **O(1) space**. If you're allowed a hash set or an array copy, most of them collapse — which is exactly why the interviewer will forbid it.

### 1. Cue

- The input is a linked list and the constraint says **O(1) extra space**. That's a pointer-manipulation problem by construction.
- **Cycle** detection, cycle start, "happy number" (same machine on a number sequence).
- **Middle**, **nth from the end**, reorder, palindrome check — all fast/slow or offset two-pointer.
- **Reverse** a list, or a sublist, or in k-groups.
- Merging sorted lists, removing duplicates, partitioning around a value.

### 2. The move

Reversal — memorize this until it's muscle memory; it's a component of half the harder problems:

```
prev, cur = None, head
while cur:
    nxt = cur.next      # save before you clobber it
    cur.next = prev     # flip
    prev = cur          # advance
    cur = nxt
return prev             # new head
```

Fast/slow (Floyd) — middle, cycle detection, nth-from-end:

```
slow = fast = head
while fast and fast.next:
    slow = slow.next
    fast = fast.next.next
    if slow is fast: cycle detected
# on exit, slow is at the middle
```

To find the **cycle start**: after they meet, reset one pointer to `head` and advance both one step at a time; they meet at the entrance.

Bugs live in:

- **Losing `next` before reassigning.** Save it first, every time.
- **Null checks in the fast pointer.** `while fast and fast.next` — both, in that order. Drop either and you crash on even/odd lengths respectively.
- **Off-by-one on "middle".** Even-length lists have two middles. Which one you land on depends on whether you initialize `fast = head` or `fast = head.next`. Decide deliberately.
- **Not using a dummy head.** Any problem that can delete or replace the first node gets much cleaner with `dummy = Node(0); dummy.next = head` and returning `dummy.next`. This single trick removes most special-casing.

### 3. Discriminator

**vs. Array two pointers.** Same idea, but you can't index backwards and you can't random-access. That's why "nth from the end" needs an offset pointer instead of arithmetic.

**vs. Hash set.** Cycle detection with a set is O(n) space and trivially correct — mention it as the obvious solution, then give Floyd's as the O(1) one. Showing you know both, and why one is better, is the actual signal here.

**vs. Recursion.** Recursive list reversal is elegant and O(n) *stack* space — which violates the usual O(1) constraint. Know both; lead with iterative.

### 4. Where I got it wrong

- 

---

## Trees

**Complexity:** O(n) for a full traversal. O(h) space for recursion, where h is height — O(log n) balanced, O(n) degenerate. State the difference; it's a common follow-up.

### 1. Cue

- Any binary tree, n-ary tree, or trie.
- **"Path"** problems — root-to-leaf, max path sum, path sum equals target.
- **Structural** questions — depth, diameter, balanced, symmetric, same tree, subtree.
- **BST** appears → the extra weapon is the **in-order traversal is sorted** property. Validate BST, kth smallest, inorder successor, range sum all fall out of that one fact.
- **Level-by-level** output → BFS.
- **Prefix / autocomplete / word search over a dictionary** → trie.

### 2. The move

The recursive frame — the real decision is **what the recursion returns vs. what it updates**:

```
def solve(node):
    if not node: return base_case          # define this FIRST
    left  = solve(node.left)
    right = solve(node.right)
    # 1. update a global/nonlocal answer using both children  (the "through this node" case)
    # 2. return the value the PARENT needs                    (the "continues upward" case)
```

Diameter and max-path-sum are the canonical examples where **those two are different values** — the answer through a node uses both subtrees, but what you return upward can only use one, because a parent path can't fork.

Level-order BFS:

```
queue = [root]
while queue:
    for _ in range(len(queue)):     # snapshot the size — this is what separates levels
        node = queue.popleft()
        process(node)
        push children
```

BST validation — pass **bounds down**, don't just compare to the parent:

```
def valid(node, lo, hi):
    if not node: return True
    if not (lo < node.val < hi): return False
    return valid(node.left, lo, node.val) and valid(node.right, node.val, hi)
```

Bugs live in:

- **Comparing only against the immediate parent** when validating a BST. Classic wrong answer: it accepts a node deep in the left subtree that exceeds the root.
- **Forgetting the level-size snapshot** in BFS, which merges all levels into one list.
- **Confusing "return to parent" with "record globally"** in diameter/path-sum. If your recursion returns the answer directly on those, it's wrong.
- **Null root.** Every tree problem's first test case is the empty tree.

### 3. Discriminator

**vs. Graphs.** A tree is a graph with no cycles and one path between any two nodes — so you don't need a `visited` set. The moment the structure can have cycles or multiple parents, you're in graph territory and need `visited`. Trap: problems that hand you a tree but ask about **distance between nodes in any direction** — you must convert to an undirected graph (add parent pointers) and then BFS.

**vs. Binary Search.** BST search *is* binary search on a tree. If you're scanning a whole BST for one value, you're wasting the structure.

**DFS vs BFS within trees.** Level output, or shortest/minimum depth → BFS. Path, structure, subtree aggregation → DFS. Minimum depth is the notable one where BFS is genuinely better: it can stop at the first leaf instead of exploring everything.

**vs. DP.** "House Robber III" and friends are tree DP — the recursion returns a *tuple* of states (best-if-I-take-this-node, best-if-I-don't). Cue: a per-node **choice**, not just an aggregation.

### 4. Where I got it wrong

- 

---

## Graphs

**Complexity:** O(V + E) for BFS/DFS/topological sort. Dijkstra O((V+E) log V). Union-find near O(1) amortized per operation.

### 1. Cue

- Explicit nodes and edges, **or** an implicit graph: a grid (each cell has 4 neighbors), word ladders (words one letter apart), state-transition puzzles.
- **Connectivity** — number of islands, connected components, "can A reach B", "is it a valid tree".
- **Shortest path** — and note the split: **unweighted → BFS**; **weighted non-negative → Dijkstra**; **all-pairs small graph → Floyd-Warshall**.
- **Ordering with dependencies** — course schedule, build order, "is there a cycle". → **Topological sort**.
- **Grouping / merging that arrives over time** — accounts merge, "number of provinces", Kruskal's MST. → **Union-Find**.

Grid problems are graph problems. Recognizing that early is worth a lot; a lot of people re-derive flood fill from scratch every time.

### 2. The move

BFS (shortest path in unweighted graphs — and only BFS gives you that):

```
queue = deque([start]); visited = {start}
dist = 0
while queue:
    for _ in range(len(queue)):        # one level = one unit of distance
        node = queue.popleft()
        if node == target: return dist
        for nb in neighbors(node):
            if nb not in visited:
                visited.add(nb)        # mark on PUSH, not on pop
                queue.append(nb)
    dist += 1
```

Topological sort (Kahn's — also detects cycles for free):

```
compute indegree for all nodes
queue = all nodes with indegree 0
while queue:
    n = queue.popleft(); output.append(n)
    for nb in adj[n]:
        indegree[nb] -= 1
        if indegree[nb] == 0: queue.append(nb)
if len(output) != num_nodes: there is a cycle
```

Union-Find:

```
def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]   # path compression
        x = parent[x]
    return x

def union(a, b):
    ra, rb = find(a), find(b)
    if ra == rb: return False           # already connected — this is your cycle detector
    parent[ra] = rb                     # (union by rank/size for the better bound)
    return True
```

Bugs live in:

- **Marking visited on pop instead of push** in BFS. Nodes get queued multiple times; it still terminates, so it silently degrades to something much slower — or blows memory on dense graphs.
- **Cycle detection in a *directed* graph needs three states** (unvisited / in-progress / done), not a plain visited set. A plain set gives false positives on diamond-shaped DAGs. Undirected cycle detection is different again — you must skip the edge back to your parent.
- **Grid bounds and mutation.** Either mutate the grid to mark visited (fast, destructive — ask first) or keep a separate set. Mixing the two double-counts.
- **Dijkstra with negative weights** is wrong. That's Bellman-Ford. Interviewers do ask.

### 3. Discriminator

**BFS vs DFS.** BFS for **shortest path / minimum steps** in an unweighted graph — DFS does not give you this and it's the most common serious error in this family. DFS for existence, connectivity, path enumeration, and anything naturally recursive. Both O(V+E); the difference is which answer is *correct*, not which is faster.

**vs. Union-Find.** Both find connected components. Union-find wins when edges arrive **incrementally** and you must answer connectivity queries in between, or when you need cycle detection during MST construction. BFS/DFS wins when you have the whole graph up front and need the actual component contents or the path.

**Topological sort vs. plain DFS.** Cue is a **dependency/prerequisite** relation and a directed acyclic graph. If the problem says "order such that X comes before Y", it's topo sort — don't hand-roll it.

**vs. Backtracking.** Graph DFS visits each node once (with `visited`). Backtracking **un-marks** on the way out to explore all paths, which is exponential. If the problem wants *all* paths rather than *a* path or *reachability*, you're in backtracking and the complexity changes completely.

### 4. Where I got it wrong

- 

---

## Backtracking

**Complexity:** exponential by nature — O(2ⁿ) for subsets, O(n!) for permutations, O(k^n) for n-ary choices. Say the bound out loud; the interviewer wants to know you know it's exponential and why that's acceptable here.

### 1. Cue

- **"All"** / **"every possible"** — all subsets, all permutations, all combinations, all valid parenthesizations, all palindrome partitions.
- **Constraint satisfaction** — N-Queens, Sudoku, word search in a grid, "place items subject to rules".
- Input sizes are conspicuously **small** (n ≤ 20 for subsets, n ≤ 10 for permutations). That's the interviewer telling you exponential is fine.
- You need to **enumerate**, not count. If it only asks *how many*, check whether DP counts them in polynomial time first — that's usually the intended solution.

### 2. The move

```
def backtrack(path, choices):
    if is_solution(path):
        results.append(path[:])       # COPY — path is mutated below
        return
    for c in choices:
        if not is_valid(c, path): continue
        path.append(c)                # choose
        backtrack(path, next_choices(c))
        path.pop()                    # UN-choose — this is the whole pattern
```

Bugs live in:

- **Appending `path` instead of `path[:]`.** You store a reference that later mutates to empty. Every result comes out identical or blank — the single most common backtracking bug.
- **Forgetting the `pop()`**, or popping in the wrong place (must mirror the append exactly, including on early-return branches).
- **Duplicate handling.** With duplicate inputs: sort first, then skip `if i > start and arr[i] == arr[i-1]`. The `i > start` is essential — without it you skip legitimate uses of the repeated value at deeper levels.
- **Permutations vs combinations.** Permutations iterate all indices and use a `used[]` array; combinations pass a `start` index forward so you never look backwards. Mixing them up produces duplicates or missing results.

### 3. Discriminator

**vs. DP.** The dividing question: *do I need the actual solutions, or just a count/optimum?* Count or optimum → DP, polynomial. Enumerate them all → backtracking, exponential (there can be exponentially many outputs, so no faster algorithm exists). "How many ways to climb stairs" is DP; "list every way" is backtracking.

**vs. Graph DFS.** Backtracking is DFS that **un-marks** on the way out. Plain graph DFS keeps nodes visited forever because it wants each node once. If you copy a graph-DFS template into a "find all paths" problem and forget to un-mark, you'll silently miss most paths.

**vs. BFS.** Backtracking explores depth-first and cheaply maintains "the current partial solution" on the call stack. BFS would need to carry a full partial state per queue entry — usually much worse memory. Backtracking is essentially always DFS.

**Pruning is the real skill.** Naive backtracking times out; the interview signal is spotting the prune — sort to enable early exit, bound-check before recursing, memoize repeated subproblems (which turns it into DP). N-Queens without column/diagonal sets is a different problem from N-Queens with them.

### 4. Where I got it wrong

- 

---

## Dynamic Programming

**Complexity:** (number of states) × (work per state). Say it that way — it makes the analysis mechanical instead of mysterious.

### 1. Cue

- **Optimum over choices** — max/min/longest/shortest, where each step has a decision (take it or skip it).
- **"How many ways"** to do something.
- **"Can you reach / can you make"** a target — subset sum, coin change, word break.
- Sequence problems on **two strings** → 2D DP: edit distance, longest common subsequence, regex/wildcard matching.
- The brute-force recursion **recomputes the same subproblem**. That's the definitive test: write the recursion, spot the repeat, memoize.

**The reliable derivation path — don't try to write the table first.** (1) Write the brute-force recursion. (2) Identify the parameters that actually vary — those are your state. (3) Add a memo. (4) *Optionally* convert to a bottom-up table. Steps 1–3 get you the correct answer with the right complexity; step 4 is a constant-factor and space optimization. Many strong candidates stop at step 3, and that's fine — say why.

### 2. The move

Top-down (write this one first, always):

```
@lru_cache(None)
def dp(i, state):
    if base_case(i): return base_value
    return best(
        dp(i + 1, state),                    # skip
        value(i) + dp(i + 1, updated(state)) # take
    )
```

Bottom-up 1D:

```
dp = [base] * (n + 1)
for i in range(1, n + 1):
    dp[i] = combine(dp[i-1], dp[i-2], ...)
return dp[n]
```

Bugs live in:

- **State that's too big or too small.** Too small → the recurrence is wrong (you can't distinguish two genuinely different situations). Too big → correct but times out. If a parameter never changes across calls, it isn't state — hoist it out.
- **Base cases.** `dp[0]` usually means "empty input", and its value is often 1 (one way to do nothing) rather than 0. Getting this wrong makes counting problems off by exactly a factor of the base.
- **Iteration order in bottom-up.** Every value you read must already be computed. This is what separates 0/1 knapsack (iterate capacity **downward** — each item used once) from unbounded knapsack (iterate **upward** — items reusable). Same code, one loop direction, completely different problem.
- **Space optimization done too early.** Get the 2D table correct, *then* collapse to two rows or one. Collapsing first hides recurrence bugs behind indexing bugs.

### 3. Discriminator

**vs. Greedy.** Greedy commits to the locally best choice and never reconsiders. It's only correct if you can *prove* the exchange argument. If a locally-worse choice can lead to a globally better result, it's DP. Canonical: coin change with arbitrary denominations — greedy fails on `[1, 3, 4]` targeting `6` (greedy gives 4+1+1=3 coins, optimal is 3+3=2). **When in doubt, DP is safe and greedy is a gamble** — but greedy, when it's valid, is faster and the interviewer may be looking for it.

**vs. Backtracking.** Same recursion tree. DP applies when subproblems **overlap** and you need an optimum or a count. If subproblems don't overlap, memoization buys nothing and it's just backtracking.

**vs. Divide & Conquer.** D&C splits into *independent* subproblems (merge sort). DP's subproblems *overlap* — that overlap is what memoization exploits.

**vs. Sliding Window / Greedy on Kadane's.** Maximum subarray is technically DP (`dp[i] = max(arr[i], dp[i-1] + arr[i])`) but is usually presented as a running-sum trick. Knowing it's DP explains why it handles negative numbers correctly when a sliding window doesn't.

### 4. Where I got it wrong

- 

---

## Greedy

**Complexity:** usually O(n log n) — the sort — then a single O(n) pass. That shape is itself a hint you're in greedy territory.

### 1. Cue

- **Scheduling / selection** — maximum non-overlapping meetings, minimum arrows to burst balloons, minimum platforms.
- **"Minimum number of X"** to achieve something, where each X is interchangeable.
- Jump games, gas station, candy distribution, task scheduling with cooldown.
- The tell: sorting by the right key makes the answer a **single obvious pass**.

**The honest warning:** greedy is the pattern most often applied incorrectly, because a wrong greedy passes the small example in the problem statement and then fails hidden tests. Never ship a greedy you can't justify.

### 2. The move

```
sort by the RIGHT key            # this IS the problem; the loop is trivial
for item in sorted_items:
    if item is compatible with what I've committed to:
        take it and update state
```

**Justify it with an exchange argument** before you code: *"suppose an optimal solution doesn't take my greedy choice; I can swap my choice in without making it worse; therefore some optimal solution contains my choice."* If you can't construct that sentence, you probably need DP.

Bugs live in:

- **The sort key.** Maximum non-overlapping intervals sorts by **end time** (finishing earliest leaves the most room). Sorting by start, or by duration, gives wrong answers on cases you won't think to test. This one key choice is the entire problem.
- **Assuming greedy works because the example passed.** The examples in problem statements are small and rarely adversarial.
- **Ties.** When two items sort equal, the order can matter. Decide the secondary key deliberately.

### 3. Discriminator

**vs. DP.** The whole question. Greedy is valid when the problem has the **greedy-choice property** (a locally optimal choice is part of some global optimum) *and* optimal substructure. DP only needs the second. Practical heuristics: if the answer is "the minimum *number* of items" and the items are interchangeable, greedy usually works. If items have both a **weight and a value** that trade off against each other, you're almost certainly in DP — that's exactly why fractional knapsack is greedy and 0/1 knapsack is not.

**vs. Heap.** Many greedy algorithms need "the best remaining option" repeatedly and can't pre-sort because the set changes. That's a heap driving a greedy loop — task scheduler, Dijkstra, Huffman coding.

**vs. Sorting alone.** If a plain sort plus one pass solves it with no per-step decision, don't dress it up as greedy.

### 4. Where I got it wrong

- 

---

## Bit Manipulation

**Complexity:** O(1) per operation, O(n) over an array, O(32) or O(64) when you loop over bits. Subset enumeration via bitmask is O(2ⁿ).

### 1. Cue

- The problem mentions **XOR**, binary representation, powers of two, or bit counting directly.
- **"Every element appears twice except one"** → XOR everything. The near-universal cue for this pattern.
- **Subsets over a small set** (n ≤ 20) → represent the subset as an integer bitmask. Also the state representation for bitmask DP (traveling salesman, "assign n tasks to n people").
- **Space constraint that forbids a hash set** on a bounded value range → use an integer as a 32-bit set.
- Addition/multiplication "without using `+`", missing number, single number variants.

### 2. The move

The identities worth having memorized:

```
x ^ x  == 0          x ^ 0 == x          XOR is commutative + associative
                     -> XOR the whole array; pairs cancel; the loner survives

x & (x - 1)          clears the lowest set bit
                     -> loop while x: x &= x-1  counts set bits in O(popcount)
                     -> x & (x-1) == 0  tests power of two (guard x > 0)

x & -x               isolates the lowest set bit
x >> i & 1           read bit i
x |  (1 << i)        set bit i
x & ~(1 << i)        clear bit i
x ^  (1 << i)        toggle bit i
```

Enumerate all subsets of n items:

```
for mask in range(1 << n):
    subset = [items[i] for i in range(n) if mask >> i & 1]
```

Bugs live in:

- **Operator precedence.** In most languages `&` binds *looser* than `==`, so `x & 1 == 0` parses as `x & (1 == 0)`. Parenthesize.
- **Negative numbers and sign extension.** Right-shifting a negative int fills with 1s in Java/C++ (`>>` vs `>>>`). Python ints are arbitrary precision, so "loop until x == 0" never terminates for negatives — mask with `0xFFFFFFFF`.
- **`1 << i` overflow** in fixed-width languages when i ≥ 31. Use `1L`.
- **Reaching for bit tricks when they aren't the point.** Unreadable cleverness on a problem that wasn't asking for it reads as showing off. Use them where they're the intended solution.

### 3. Discriminator

**vs. Hash map / counting.** "Find the single number among pairs" is a hash-count problem in O(n) space and an XOR problem in O(1) space. XOR is right when the pairing structure is exact. The moment it becomes "appears three times except one", plain XOR breaks and you need per-bit counting mod 3 — a genuinely harder variant worth having seen once.

**vs. Backtracking for subsets.** Both enumerate all 2ⁿ subsets. Bitmask is iterative, has no recursion overhead, and makes "is item i in this subset" O(1) — which is why bitmask **DP** is possible and backtracking DP generally isn't. Backtracking is better when you need to **prune**; a bitmask loop visits all 2ⁿ regardless.

**vs. Math.** Some bit problems have closed forms (missing number via `n(n+1)/2 - sum`). Both are fine; the sum formula can overflow where XOR can't — a good detail to raise.

### 4. Where I got it wrong

- 

---

## Appendix — the 30-second triage

Before you write anything, run down this list. Most problems are identified by the first hit.

| If the statement says... | Reach for |
|---|---|
| contiguous / substring / subarray + optimize | Sliding window |
| sorted + find a pair/triple | Two pointers |
| minimize the maximum / maximum such that | Binary search on the answer |
| have I seen it / frequency / group by | Hash map |
| next greater / nearest smaller / histogram | Monotonic stack |
| k largest / k closest / merge k / stream median | Heap |
| list of [start, end] | Sort + sweep |
| O(1) space on a linked list | Fast/slow pointers |
| levels / minimum depth / shortest unweighted | BFS |
| dependencies / prerequisites / ordering | Topological sort |
| components arriving incrementally | Union-find |
| all / every possible | Backtracking |
| how many ways / max-min with choices | DP |
| minimum number of X, sort makes it obvious | Greedy (justify it!) |
| appears twice except one / subsets of n ≤ 20 | Bit manipulation |

**Two habits that matter more than any pattern:**

1. **State the complexity out loud, unprompted, before you code.** "This is O(n log n) because of the sort, O(1) extra space." It reframes you from someone typing to someone deciding.
2. **Ask about the edge cases before writing** — empty input, single element, duplicates, negatives, overflow, closed-vs-open intervals. Most of the "Bugs live in" entries above are edge cases someone didn't ask about.
