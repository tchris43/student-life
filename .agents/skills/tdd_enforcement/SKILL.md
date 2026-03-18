---
name: TDD & Eval Framework Guidelines
description: "Guidelines for when to use Test-Driven Development and the evaluation suite for estimator.js or scheduler.js."
---

# TDD Guidelines Skill

If the user asks you to modify the assignment estimation logic (`estimator.js`) or the scheduling logic (`scheduler.js`), you SHOULD consider using Test-Driven Development if the change is complex or risky.

You may refer to the `/tdd_estimation_and_scheduling` workflow for guidance, but it is **NOT strictly mandatory** for every small tweak. Use your best judgment.

## Recommended Triggers
- Significant modifications to `extension/estimator.js` (The AI Prompt)
- Significant modifications to `extension/scheduler.js` (The Math Algorithm)

**CRITICAL EXCLUSIONS:** 
- Do NOT run `eval_estimator.js` or `scheduler.test.js` if you are ONLY making UI/Frontend changes (e.g., editing `popup_v3.js`, `background.js`, CSS, or UI rendering logic). Tests are slow and rate-limited. Only run tests when altering the core math or LLM prompt behavior itself.

## Protocol

### For the Estimator (`estimator.js`):
1. **Optional:** If the user provides a new edge case that seems likely to break other things, add it to `experiments/evals/golden_dataset.json` with the exact expected JSON output.
2. **Isolate Specific Tests:** When fixing a single failing evaluation, you can use the `--test [id]` flag to isolate the run (e.g., `node experiments/evals/eval_estimator.js --test history_paper`).
3. **Full Suite for Regressions:** Run the full eval suite (`node experiments/evals/eval_estimator.js`) only if you suspect your prompt change might regress other classes. Don't run this for minor UI or formatting tweaks as it is slow and consumes API quota.

### For the Scheduler (`scheduler.js`):
1. Think carefully before changing the core math.
2. **Optional:** For complex new algorithms, write a unit test in `tests/scheduler.test.js` first.
3. Ensure the test fails, then write the code in `scheduler.js` to fix it.
4. Run `node --test tests/scheduler.test.js`. You may not finalize the task until all tests pass.
