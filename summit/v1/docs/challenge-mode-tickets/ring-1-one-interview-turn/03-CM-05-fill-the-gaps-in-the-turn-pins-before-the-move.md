# CM-05 · Fill the gaps in the turn pins before the move
Status: **done** (f5b0ca8) · Depends: CM-04 · Type: tests only
- Why: the move in CM-06a can be proven to change nothing a student sees.
- Today: [`tests/contracts/probe-engine-turn.test.js`](../../../tests/contracts/probe-engine-turn.test.js) already pins gates, the answer firewall, mode choice, closing notice, counter, and end signal (8 tests, lines 137–272). **Not pinned there:** the supplied-content retry ([`engine.js`](../../../lib/probe/engine.js) after [`:1116`](../../../lib/probe/engine.js#L1116)) and the empty-turn retry; failed-turn persistence is pinned separately in [`tests/unit/probe-v2-failed-turn.test.js`](../../../tests/unit/probe-v2-failed-turn.test.js).
- Tests: Taylor writes. Suggested: "given a reply that leaks supplied content, then one retry runs and the second reply is sent"; "given an empty reply, then one retry runs; still empty → the failed-turn marker is saved".
- Files (likely): [`tests/contracts/probe-engine-turn.test.js`](../../../tests/contracts/probe-engine-turn.test.js)
- Done when: each new test seen red by re-injecting its counter-example.
- Measure: Stryker on the turn section of [`engine.js`](../../../lib/probe/engine.js), if it runs in reasonable time.

_Ring 1: one interview turn, step 3 of 11. Index: docs/challenge-mode-tickets/README.md._
