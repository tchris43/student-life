# Student-Life Improvement Plans

Goal: define two implementation plans that generalize across courses while covering the observed issues in CS202, CS240, CS260, and CS301R.

---

## Plan A — UI Reliability + Density Fixes

### Scope
Fix planner readability and interaction stability in popup UI:
1. Long block titles should not force vertical scrolling for normal weekly views.
2. Week nav arrows must move exactly one week each click (no random date jumps).
3. Hover state must be stable (no shaking/jitter).

### Implementation Steps
1. **Short display titles at render-time (not destructive):**
	- Keep full block title in tooltip/details.
	- Add compact display transformation in popup renderer:
	  - remove course prefix (`COURSE: ...`) from inline title.
	  - collapse known verbose suffixes (`Part X of Y`, repeated assignment name).
	  - enforce max character length with ellipsis.
	- Keep `timeBlocks.title` unchanged in data model for scheduling/debug fidelity.

2. **Deterministic week navigation:**
	- Centralize date anchor: `baseMonday + weekOffset * 7`.
	- Ensure both arrows only mutate `weekOffset` by ±1.
	- Remove any recomputation paths that reset from `new Date()` mid-navigation.

3. **Hover stability:**
	- Avoid transform/layout feedback loops on hover.
	- Remove or reduce scale/position transitions that affect surrounding flow.
	- Keep hover effects to color/border/shadow only on the hovered card.

4. **UI regression checks:**
	- Add a targeted manual/visual checklist in `experiments/` notes.
	- Verify no scroll requirement for typical week with long-title synthetic data.

### Tests / Fixtures to Add
Add **UI-focused golden fixtures** (data shape can still live in estimator eval dataset for now):
1. `ui_long_title_compaction` — synthetic long titles that should render compactly.
2. `ui_week_nav_sequence` — deterministic expected Monday dates over repeated next/prev clicks.
3. `ui_hover_stability_fixture` — dense same-day blocks to verify no jitter.

---

## Plan B — Estimation & Filtering Policy Fixes

### Scope
Generalize estimation policy behavior while preserving course-specific outcomes:
1. CS202-like quizzes: avoid scheduling trivial quiz/admin noise.
2. CS301R-like homework rule: exactly one 3h homework block per lecture section when syllabus specifies fixed hours.
3. Preserve good behavior in CS240/CS260 (multi-block realistic decomposition where explicit fixed-hour rule is absent).

### Implementation Steps
1. **Prompt policy hardening:**
	- Keep explicit-hours override language:
	  - if syllabus states fixed duration for assignment pattern, create a **single** block with exact hours.
	- Keep large-project cap language to reduce runaway estimates.

2. **Course profile extraction hardening:**
	- Improve `ruleOverrides` extraction guidance:
	  - emit `forceHours` for fixed-hour homework patterns.
	  - emit `forceSkipFromUI` for attendance/log/reporting/quiz-admin buckets.

3. **Post-processing precedence rules:**
	- `forceSkipFromUI` and `forceHours` should deterministically override model free-form output.
	- For `forceHours`, normalize to one block.

4. **Eval scoring policy:**
	- Keep strict block-count validation **opt-in** (`strictBlockCount: true`) for explicit-hours cases.
	- Keep hours and skip checks for all cases.

5. **Regression loop:**
	- Run isolated tests for new/changed cases, then full eval and scheduler smoke.

### Golden Test Cases to Add/Update
1. `cs202_quiz_skip`:
	- expected: `skipFromUI: true`, `timeBlocks: []`, minimal hours.
2. `cs301r_homework_single_3h` (already represented by current 3d-style case):
	- expected: `estimatedHours: 3`, one block only, `strictBlockCount: true`.
3. `cs260_project_balanced_blocks`:
	- expected: realistic multi-block split, non-skip.
4. `cs240_passoff_compact_work`:
	- expected: short practical completion block(s), non-skip.

---

## Cloud Execution Note (Laptop Off)

To run implementation/regression in the cloud after laptop shutdown:
1. Push branch to GitHub.
2. Trigger GitHub Actions workflow to run:
	- estimator eval suite (`node experiments/evals/eval_estimator.js`)
	- scheduler smoke (`node --test tests/scheduler.test.js`)
3. Review workflow artifacts/logs for pass/fail.

This file defines the two plans and required fixtures so execution can be automated in CI.