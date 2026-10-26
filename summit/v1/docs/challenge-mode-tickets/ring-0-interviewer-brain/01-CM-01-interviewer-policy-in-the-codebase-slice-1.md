# CM-01 · Interviewer policy in the codebase (slice 1)
Status: **done** (6d895b2, not pushed) · Depends: — · Type: new module
- Why: the interviewer's next move is decided by code the deploy gate tests, not by a prompt.
- Today: [`lib/probe/modes/challenge/policy.js`](../../../lib/probe/modes/challenge/policy.js) (`chooseAction`), 26 table tests in [`tests/unit/challenge-policy.test.js`](../../../tests/unit/challenge-policy.test.js). Nothing in the app calls it yet.
- Rulings: #133–#136, #138, #139.

_Ring 0: interviewer brain, step 1 of 3. Index: docs/challenge-mode-tickets/README.md._
