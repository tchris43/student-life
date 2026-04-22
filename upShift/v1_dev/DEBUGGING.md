# upShift Debugging Guide

Read this FIRST when diagnosing a bug. Each section maps symptoms to likely causes.

## Preprocessor (extension/preprocessor.js)

- If assignments are missing from estimates: check `autoSkipped` array — preprocessor may have matched a skip rule (Tier 1-2). Look at points, category, and title keywords.
- If series assignments all have the same estimate: that's intentional — `expandSeriesResults` clones the representative's result. Check if the representative was estimated correctly.
- If a quiz/interview is missing: check Tier 3b sibling-skip logic — it may have been bundled into a homework assignment with the same numbered prefix.

## Momentum Worker (worker/src/index.js)

- If extension errors say `Momentum Worker 403`: client token mismatch. Check `MOMENTUM_CLIENT_TOKEN` in `extension/estimator.js` matches the secret set via `wrangler secret put MOMENTUM_CLIENT_TOKEN`.
- If extension errors say `Momentum Worker 5xx`: Gemini upstream failure OR Worker exception. Run `wrangler tail` from `worker/` to stream live logs and see the actual cause.
- If extension errors say `Failed to fetch` or CORS-related: check `manifest.json` host_permissions includes the Worker URL, AND confirm the Worker is actually deployed (`wrangler deployments list`).
- If estimates start failing after a Gemini key rotation: the Worker's `GEMINI_API_KEY` secret is stale. Re-run `wrangler secret put GEMINI_API_KEY` with the new key.
- If responses come back but look truncated or malformed: the Worker forwards Gemini's response verbatim — the issue is on Gemini's side, not the Worker. Check with a direct Gemini call using the same body.

## Estimator (extension/estimator.js)

- If estimates are way too high for assignments with impressive names (e.g., "Capstone Project" at 6h when it should be 2h): the LLM is anchoring on the assignment name/grade weight instead of the actual deliverables in the description. Prompt Step 1 has guidance against this, and `CALIBRATION_BY_ARCHETYPE` provides per-archetype examples. **Future fix: follow external links in descriptions to give the LLM full instructions (multi-agent with link-follower tool).**
- If calibration overcorrects (estimates too low after adding feedback examples): the calibration examples in `CALIBRATION_BY_ARCHETYPE` may be too specific. Check if the LLM is over-applying a narrow example (e.g., "Capstone = 2h" being applied to all capstone-like assignments). Broaden or qualify the example.
- If estimates are too high for exams: check if the prompt's exam cap (4-5h) is being respected. Look at the `type` — if it's `completion` instead of `study`, the cap won't apply.
- If estimates drift between runs (same input, different output): LLM non-determinism at temperature 0.1. Thumbs-up tolerance is 0.5h — if drift exceeds this, either widen tolerance or pin temperature to 0.
- If time blocks don't sum to estimatedHours: this is a structural constraint violation. The LLM occasionally breaks this — `checkAssignment` in run_regression.js catches it.
- If calibration data is out of sync between estimator.js and run_regression.js: `CALIBRATION_BY_ARCHETYPE` is duplicated in both files. Update both when adding new calibration examples.

## Feedback Ingest (evals/ingest_feedback.js)

- If too many positive assertions appear: check that the blueprint filter is working — only assignments in the `blueprint` from the export should get `rating: 'up'`. Assignments not shown to the user during that week should be excluded.
- If a course has 0 annotated results but has feedback: check that the `estimationResults` in the export contain entries for that course. The extension's `buildExportBundle` only exports results for assignments in the current blueprint.

## Regression Tests (evals/run_regression.js)

- If tests fail with "Not found in results": the assignment title in the annotated JSON doesn't match the pipeline output. Check for whitespace/casing differences.
- If thumbs-up tests fail on type mismatch: this is expected — thumbs-up only asserts hours, not type. If type assertions are showing, check that `checkAssignment` was updated correctly.
- If the same assignment fails twice: there may be duplicate annotated JSONs from multiple exports covering the same course/week. Check `evals/annotated_jsons/` for overlapping files.

## Scheduler (extension/scheduler.js)

- If task cards show parenthetical content (e.g., "(Proctored)") instead of the assignment title: check `scheduler.js:87-90` — `originalTitle` should fall back to `assignmentTitle`, NOT `realWork`. The `realWork` field is an LLM-generated action description that can be a parenthetical fragment.
- If manually moved/edited tasks revert after sync: manual edits (drag-drop, title edits, added tasks) are stored in `cachedBlueprint` and `chrome.storage.local`, but a re-sync from `background.js` regenerates the blueprint and overwrites them.
- If the "+" button adds a task but the color doesn't match: manually added tasks use course `"Manual"` which gets a hash-based color. The color won't match any real course.

## Week View UI (extension/popup_v3.js)

- If drag-and-drop doesn't move the task: check the task id format parsing in `handleTaskDrop` — it splits on `-` and expects `{assignmentId}-{YYYY}-{MM}-{DD}-{blockIndex}`. If the assignment id itself contains hyphens, the split logic may extract the wrong parts.
- If double-click editing doesn't activate: the click handler on `.task-title-inline` returns early to prevent modal opening — if this `return` is removed, clicks will open the modal and block the double-click from starting the edit.
- If inline title edits don't persist: check that `updateTaskTitleInBlueprint` finds the task in `cachedBlueprint[dateStr]` — the id parsing must match the format used in `transformBlueprint`.

## Export (extension/background.js — buildExportBundle)

- If export contains results for assignments not shown this week: check that `blueprintAssignments` set is being built correctly from `storage.blueprint`. The export should only include estimation results for assignments in the current blueprint.
