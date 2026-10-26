# CM-02 · Small slips corrected inside the chosen move (slice 2)
Status: **done** (e751b8d, not pushed) · Depends: CM-01 · Type: behavior change
- Why: a candidate who says "O(n)" for O(n log n) hears the fix without losing a turn.
- Today: [`policy.js`](../../../lib/probe/modes/challenge/policy.js) `pick()` adds `correctSlip: true` when `d.slip ≥ 0.7`. Inert: no Jev `slip` score exists until CM-15a. Rulings #137, #140 (the "every move" extension is marked [ASSUMED] on #140).

_Ring 0: interviewer brain, step 2 of 3. Index: docs/challenge-mode-tickets/README.md._
