# Summit testing plan — and Scott's part in it (2026-09-28)

Companion to `notes/testing_system_setup.md` (the step-by-step build). This file is the
*shape*: who owns what, how Scott works, what has to exist first.

---

## The first decision — RULED 2026-09-29 (rulings #66): staging gates production

Staging deploys `main` on every push; production deploys from a `production` branch
that only moves after a staging smoke test passes. Nothing on Scott's side starts until
staging exists — manual testing on production would put fake students into the pilot's
real numbers.

Why this one: it is the only shape that catches a production-settings-only bug (the
2026-09-22 streaming outage) before a learner does, and it makes Scott's commits safe —
a scenario file landing on `main` no longer ships anything to users by itself.

---

## Taylor's question, answered

**Should Scott write E2E tests and test manually, or only test manually?**
Neither exactly. Scott writes **scenarios** — plain Given/When/Then, the same form as
PB1–PB12 — and runs the **manual passes**. He does not write executable tests; Claude
turns his scenarios into Playwright. That is already ruled (Given/When/Then is the WHAT,
AI writes the code), and it puts Scott where he is strongest: deciding what a learner
should see.

---

## The test layers and who owns each

| Layer | What it proves | Where | Writes it | Reviews it |
|---|---|---|---|---|
| Scenarios | What a user should see, in words | `tests/behavior/<station>.scenarios.md` | Scott (Taylor for PB) | Taylor, only the product-deciding ones |
| Browser tests | Each scenario, run in a real browser | `tests/browser/`, named by scenario ID | Claude | Gate (red/green) |
| Unit + verify tests | Code-level logic; one file per reported bug | `tests/unit/`, `tests/verify/` | Claude | Gate |
| Border contract tests | Outside services (Anthropic, Stripe, Supabase, Resend) still send what we expect | `tests/contracts/` *(not created yet)* | Claude | Gate + opt-in live runs |
| Manual passes | The screen matches the green test; the feel is right | Staging only | Scott | — |

**Which scenarios Taylor reviews.** Claude flags a scenario for Taylor only when it
(a) touches scoring, consent/privacy, session state, auth/paywall, or prompt content, or
(b) its "Then" differs from what the product does today. Everything else goes straight
to a test.

---

## Scott's workflow, concretely

**1. Write scenarios — in the repo, through his Claude Code.**
Scott already has repo access and Claude Code in VS Code (set up for prompt drafts).
- One file per station: `summit/v1/tests/behavior/<station>.scenarios.md`.
- Copy the header and format of `probe_station.scenarios.md`. Wording is Scott's own;
  his Claude only formats and gap-finds, it does not write scenarios for him.
- IDs: a two-letter station prefix plus a number (`PC1`, `PC2`…). Must match
  `[A-Z]{1,2}\d{1,2}` or the dashboard can't read it.
- He commits the file and tells Taylor's side it's ready (a shared todo, owner
  `taylor`, naming the file).

**2. Claude picks it up.**
- Flags the scenarios Taylor must review (rule above).
- Writes one Playwright test per scenario, named `"<ID>: <title>"`, carrying
  `@covers <ID>`.
- Runs each red first where the behavior is missing. A scenario that is RED today is
  reported back to Scott as "real gap, queued" — not silently fixed.
- A scenario with no test shows as UNCOVERED in the coverage check.

**3. Scott runs the manual pass — on staging, against `main`, never a branch.**
- Trigger: after each landing, Claude posts one shared todo to Scott listing which
  scenario IDs changed and need a look.
- He walks those scenarios on staging with the seeded test accounts.

**4. Scott reports results — through the in-product "Report a bug or idea" box, on
staging.**
- Every report starts with the scenario ID: `PB4 FAIL — refresh lost my last message.`
- Passes don't need a report; the todo gets a one-line reply ("PB1–PB6 pass").
- Staging reports land in staging's own `user_reports` table, so they never mix with
  pilot learners' reports.
- A failure becomes a `tests/verify/` file named for the symptom, carrying that
  scenario's ID, red before green.

**The thread:** scenario ID → test name → manual result → bug report → verify test. Any
one of them finds the others.

---

## Prerequisites, in order

1. ~~Rule the decision above.~~ Done (#66).
2. **Staging built and smoke-tested** — Phase 1 of `testing_system_setup.md`, including
   seeded test accounts (a professor and two students, in a seed file, never in chat).
3. **PB1–PB12 turned into browser tests**, runnable against localhost *and* staging
   (today `playwright.config` points at localhost only), plus the coverage check that
   lists uncovered IDs.
4. **Per-station scenario files, in walk-script order.** Stations, from
   `pilot_hub.md`'s walk script:
   - Professor create (steps 1–7): upload, trim, decompose, review, publish, copy link
   - Student probe (steps 8–12): **done**, PB1–PB12
   - Pay and course (steps 13–14): wait — both are known blockers, nothing to test yet
   - Professor results (steps 15–16): gap map, completion strip
5. **A manual-run checklist per station** — Claude generates it from the scenario file
   (scenario ID, one-line "what to do", pass/fail box), so Scott never works from a
   list that has drifted from the scenarios.
6. **Onboard Scott** — one shared todo, third-person relay: his staging login, this
   workflow, and PB1–PB12 as the worked example.

---

*Not covered by this plan:* prompt-quality testing (the replay harness owns that) and
load testing (no pilot-scale need yet).
