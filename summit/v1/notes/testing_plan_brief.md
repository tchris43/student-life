# Brief: draft Summit's testing plan and Scott's role in it (2026-09-28)

Paste into a new conversation: "Do the task in summit/v1/notes/testing_plan_brief.md."

Draft an overall testing plan for Summit (repo: C:\Users\taych\projects\student-life, app
in summit/v1) that makes room for Scott (Taylor's co-founder, pedagogy lead,
non-engineer, uses Claude Code for prompt editing) to help before the fall pilot. Taylor
asked: should Scott help write E2E / scenario tests and do the manual testing, or only do
the manual testing, and what has to be in place first?

## Already decided (rulings ledger 55–65, shared-todos project nxolktahsuodbeyzkjbq)

- **Testing shape.** Behavior scenarios in plain Given/When/Then are the WHAT. AI writes
  the executable tests and all unit tests. The first scenario file is
  `summit/v1/tests/behavior/probe_station.scenarios.md` (PB1–PB12), written from the
  pilot walk script in `summit/v1/notes/pilot_hub.md`.
- **Scenarios become Playwright tests.** Playwright is already the browser tier
  (`tests/browser/`). Each test is named by its scenario ID, so the Playwright HTML report
  shows which scenarios pass.
- **Split agreed with Taylor.** Scott drafts scenarios. Taylor reviews only the ones that
  decide how the product behaves. Scott runs manual passes on STAGING against `main`,
  never on a mid-refactor branch. The scenario ID links scenario → test → manual result →
  bug report.
- **Borders.** Outside services get contract tests in `summit/v1/tests/contracts/`,
  checked against real recorded responses, plus opt-in live tests.
- **Staging.** A staging environment is an OPEN item in `pilot_hub.md` under "BEFORE
  STUDENTS TOUCH IT". It is not built. Manual testing on production would pollute real
  data and the pilot's metrics.
- **Bug reports.** An in-product "report a bug or idea" flow exists (commit 4463bf5).

## Deliver

Write `summit/v1/notes/testing_plan.md`, then hand Taylor the file. Don't rehearse it in
chat. It should cover:

- the test layers, and who owns each one
- Scott's workflow, concretely: where he writes scenarios, how Claude picks them up, and
  how he reports manual results
- the ordered prerequisites (staging first, then per-station scenario files, then a
  manual-run checklist)
- the ONE decision Taylor must make first

Follow the output rules in `C:\Users\taych\projects\CLAUDE.md` and `student-life/CLAUDE.md`:
terse, one ask, manager-report shape. Messages to Scott use the third-person relay rule.
Don't change any code.
