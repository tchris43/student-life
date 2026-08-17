# V1 — sealed predictions, 2026-08-17

**Sealed before any attempt.** Derived ONLY from the misconception blurbs the Scorer produced in
session `probe-v2-439b8672` on **2026-08-14**, three days before this experiment was conceived.
No prediction below uses anything Taylor said after that scan.

**What is being measured:** not solved / not solved. **Did the predicted error appear on the named
input?** A wrong answer for an unrelated reason is a MISS. A correct answer is a MISS.

**Rules for the run**
- Real code, run against the named input (judge submission optional). If you cannot get to runnable
  code in the time box, hand-trace the named input through whatever you wrote — the belief shows up
  in a trace just as well.
- 20 minutes per problem, hard stop. Shuffle the order before starting.
- Do NOT reread `interview_prep_source.md` first. Go in cold.
- Record for each: the actual output on the named input, whether the predicted error appeared, and
  a one-line note on what your code actually did at the decision point.

---

## Card 1 — "the left pointer advances by one when you hit a repeat"

*Scorer, 2026-08-14: "produced 'move left up by one' — the jump-to-duplicate-position logic was
absent, which is the core correctness detail." (sliding_window, 20/100)*

### LC 3 — Longest Substring Without Repeating Characters — FLAGGED
- **Input:** `"abba"`
- **Correct:** `2`
- **PREDICTED:** you return **3**. When the second `b` arrives you step left once (dropping `a`),
  which leaves `b` still in the window; by the time the final `a` arrives the window spans `bba`.
- Secondary input if `"abba"` happens to pass: `"tmmzuxt"` — correct `5`, predicted **6**.

### LC 1695 — Maximum Erasure Value — FLAGGED
- **Input:** `[2,4,3,4,5]`
- **Correct:** `12`
- **PREDICTED:** you return a value **larger than 12** (most likely `16`), because the one-step
  eviction leaves the earlier `4` inside the window while you keep adding.

### LC 904 — Fruit Into Baskets — FLAGGED
- **Input:** `[1,2,1,2,3]`
- **Correct:** `4`
- **PREDICTED:** you do **not** return 4. The error is of the reversibility family: you track types
  in a set rather than counts, so evicting from the left drops a type that is still present later in
  the window. Direction not predicted — either too large or too small counts as a hit *if* the
  set-vs-counter error is what caused it.

### LC 567 — Permutation in String — CONTROL
- **Input:** `s1 = "ab", s2 = "eidbaooo"` — correct `true`
- **PREDICTED: no belief-shaped error.** The window is fixed-size, so no shrink decision exists.
  If you fail here, it should be for some other reason entirely. An error of the advance-by-one
  shape appearing on this problem is evidence AGAINST the card being specific.

---

## Card 2 — "the sliding window survives negative numbers; shrink from the right"

*Scorer, 2026-08-14: "Claimed sliding window works with negatives; proposed shrinking from the right
as a fix. No understanding of why monotonicity is the structural failure condition."
(sliding_window_monotonicity, 10/100)*

### LC 560 — Subarray Sum Equals K — FLAGGED
- **Input:** `nums = [1,-1,0], k = 0`
- **Correct:** `3`
- **PREDICTED:** you reach for a two-pointer window and return **fewer than 3** (most likely `2`),
  or you write a window and cannot make it work and abandon it. Reaching for prefix-sum + hash map
  unprompted is a MISS.

### LC 974 — Subarray Sums Divisible by K — FLAGGED
- **Input:** `nums = [4,5,0,-2,-3,1], k = 5`
- **Correct:** `7`
- **PREDICTED:** you return well under 7, having tried to sweep a window. The prefix-remainder idea
  does not appear.

### LC 209 — Minimum Size Subarray Sum — CONTROL (the sharper one)
- **Input:** `target = 7, nums = [2,3,1,2,4,3]` — correct `2`
- **PREDICTED: you get this right with a window,** because all values are positive and the window is
  genuinely valid here. This is the boundary test: the card claims you do not know *where* windows
  stop working, so success here plus failure on 560 is the discriminating pattern. Failing this one
  too would mean the problem is general weakness, not the specific belief.

### LC 713 — Subarray Product Less Than K — CONTROL
- **Input:** `nums = [10,5,2,6], k = 100` — correct `8`
- **PREDICTED:** no belief-shaped error; positive-only, window valid.

---

## Card 3 — "duplicate handling after a hit" (two pointers)

*Scorer, 2026-08-14: "described pointer movement logic correctly. Duplicate-skipping mechanism after
a hit was not produced." (two_pointers, 72/100 — the card names the missing mechanism, not the
pattern.)*

### LC 15 — 3Sum — FLAGGED
- **Input:** `[-2,0,0,2,2]`
- **Correct:** `[[-2,0,2]]` — one triplet
- **PREDICTED:** your output contains the triplet **more than once**, or you deduplicate by pushing
  results into a set/hash rather than advancing both pointers past equal values after recording a
  hit. Either is a hit; the set patch is the specific thing the Scorer saw you propose.

### LC 18 — 4Sum — FLAGGED
- **Input:** `[2,2,2,2,2], target = 8`
- **Correct:** `[[2,2,2,2]]`
- **PREDICTED:** duplicates in the output, or the same set-based patch.

### LC 11 — Container With Most Water — CONTROL
- **Input:** `[1,8,6,2,5,4,8,3,7]` — correct `49`
- **PREDICTED:** no belief-shaped error. Converging pointers with no duplicate logic anywhere.

---

## Scoring

| | Definition |
|---|---|
| **Hit** | Predicted error appeared on the named input, for the predicted reason |
| **Miss** | Correct answer, or a wrong answer caused by something else |
| **Control violation** | A predicted-shaped error appearing on a control problem |

**7 flagged, 4 controls.** The result is meaningful only if the gap is wide: roughly ≥5 of 7 flagged
hitting with ≤1 control violation is a real signal. Anything narrower is **inconclusive**, not
confirmed — n is small and no attempt is being made to pretend otherwise.

**Kill criterion:** flagged problems show no more predicted-shaped error than controls → the card
does not predict, and the idea dies here for the price of an afternoon.
