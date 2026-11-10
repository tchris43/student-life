# Trusted tests

A test lives in `tests/trusted/` only if Taylor named it (given / when / then), it was
seen failing for the right reason before the fix, and it runs in the pre-push gate
(its own TRUSTED tier, every push) on mock AI with no paid calls. One line per test.

| Test | Date | How it was seen to fail | Made green by |
|---|---|---|---|
| `scoring-keeps-failing.spec.js` — given scoring keeps failing, when the student finishes the scan, then they see the two-stage message instead of waiting forever | 2026-11-09 | On today's code: at ~90s it showed "Don't refresh, it's still going…", not the leave-page line. With the line fixed: both recoveries fired, then the leave-page line polled 33 more times and "We couldn't finish scoring" never came. | 07eb52d |
| `project-creation-locked.test.js` — given any student, when they request project creation, then nothing is created | 2026-11-09 | Red on today's code: all three students (none, subscribed, comped) got projects from `POST /api/projects`; subscribed and comped got them from seed-from-probe too; the unsubscribed one got a 402 with no "coming soon". | 4b0ac9d |
| `feedback-saved-with-session.test.js` — given a student submits feedback, then the row is saved with their session id | 2026-11-09 | Red on today's code: the saved row had no session id (undefined). | 94290ac |

## Parked, not in the gate

Seen red 2026-11-09, then parked when scope moved to the friendly-tester build. Files in `tests/parked/trusted-batch-2026-11-09/`. They move back into `tests/trusted/` when their fix is made.

| Test | Date | How it was seen to fail | Made green by |
|---|---|---|---|
| `project-seeded-with-gaps.test.js` — given a subscribed student whose report found gaps X and Y and strength Z, when they create a project, then the project is seeded with X and Y and not Z | 2026-11-09 | Red on today's code: the saved project memory carries the whole report, strength Z ("Call stack tracing") included. | parked |
| `other-students-data-refused.test.js` — given student B is logged in, when they request A's report, session or probe session by id, then 403 and no data | 2026-11-09 | Red on today's code: `/api/session-files/:id` answers 200 with A's filenames (no owner check); result, my-sessions, transcript and spine answer 404, not 403, with no data. | parked |
| `unsubscribed-cannot-make-paid-project.test.js` — given an unsubscribed student, when they request a paid project, then refused, nothing created, no charge | 2026-11-09 | Red on today's code: `POST /api/projects` answers 200 and creates a project. The seed-from-probe half passes; with its gate disabled it went red (200, seedProjectFromProbe written), then restored. | parked |
| `same-request-twice.test.js` — given an answer or a project-create request sent twice with the same id, when both arrive, then one row and one model call | 2026-11-09 | Red on today's code: `POST /api/projects` sent twice with one id makes 2 projects. The answer half passes; with the turnId claim disabled it went red (answer saved twice), then restored. | parked |
