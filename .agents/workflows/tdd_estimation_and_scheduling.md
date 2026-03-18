---
description: How to safely modify the AI Estimator Prompt and the Scheduling Algorithm using strict Test-Driven Development and the Golden Dataset evaluations.
---
# TDD & Eval Workflow for Estimator and Scheduler

Whenever an agent is asked to modify the LLM prompt for the estimator OR the mathematical scheduling algorithm, they MUST use this workflow to prevent regressions in the `student-life` project.

## 1. If modifying the Estimator Prompt (LLM output):
1. **Locate the prompt:** `extension/estimator.js`
2. **Never guess results.** Before delivering the final code, you must run the eval framework against the Golden Dataset.
3. **Isolate specific tests:** When fixing a single failing evaluation, always use the `--test [id]` flag to isolate the run and speed up iteration. E.g., `node experiments/evals/eval_estimator.js --test history_paper`.
4. **Full Suite for Regressions:** Only run the full eval suite to check for regressions once the targeted test passes.
// turbo
5. Run full suite: `node experiments/evals/eval_estimator.js`
6. **Read the report directly:** Use the `view_file` tool to read `experiments/evals/reports/latest_eval.md`. DO NOT rely on the terminal output. Summarize the markdown report when responding to the user.
7. If the new prompt causes regressions in the Golden Dataset (e.g., the score drops), you must FIX the prompt and re-run before telling the user you are done.
8. If the user presents a completely new edge case not in the dataset, **first** add it to `experiments/evals/golden_dataset.json` with the expected JSON output, run the eval script to watch it fail, and *then* update the prompt to make it pass.

## 2. If modifying the Scheduling Algorithm (Pure Logic):
1. **Locate the logic:** `extension/scheduler.js`
2. **Locate the tests:** `tests/scheduler.test.js`
3. Before modifying the core logic, write a failing unit test in `tests/scheduler.test.js` that represents the new behavior or edge case.
// turbo
4. Run: `node --test tests/scheduler.test.js`
5. Modify `scheduler.js` until all tests pass. You must ensure you do not break the existing packing, spreading, or weekend clamping features.
