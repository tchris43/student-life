# Gap tracker. Closed = 3 unaided hits in a row.

## TARGET
- Scope: spot what changed that shouldn't have; know what to revert and what to ask about a diff
- Flow model: predict a session's path before tracing; visualize the real flow

## NEXT (in order)
- Big diffs: care about size, sort it into buckets (shared-code lines are what matter)
- Red flags to hunt in an AI diff (edited tests, swallowed errors, fallbacks, copies)
- Split a diff into named changes; decide split vs. treat it as prototype #2
- Mismatches: tell "my model is wrong" from "code is wrong"
- Where to check the map / what to spot-check
- Where bugs hide: which bugs to hunt
- Risk ranking
- Design questions: which question decides a design, and what to leave alone
- Noticing drift live (when to press Esc)

## CLAUDE (Claude does it and names it; promote later)
- Choosing the test level / which suite / cost and setup
- Where characterization tests go; why we write them on main, then run them on the branch
- Failing-test-first mechanics, including tests for intent-checker misses
- Commit discipline: commit/branch before an agent build, commit after each green step (Claude reminds)
- Rebuilding on a clean branch from main, one named change per commit (mechanics)
- Boundary review of new files: exports, imports from shared code, replay fixtures

## CLOSED

## Log
- 2026-10-27 · Scope · partial — bucketed the diff unaided; skipped checking each change against its ticket and the edited existing tests.
