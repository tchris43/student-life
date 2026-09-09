# Gap-Finder pilot — the plan to ready

**Written 2026-09-09 (Wednesday). Scope ruled by Taylor the same day.**

**Target: Friday 2026-09-18, with Friday 2026-09-25 as the honest fallback.**
What separates the two is the dress rehearsal on Wed 09-16. If it surfaces nothing
structural, 09-18 holds. If it surfaces something in the carve or the scoring path,
take the extra week rather than shipping into Reynolds' class on a hope.

---

## THE SCOPE RULING — this is what makes a date possible

**Gap-Finder ships. The Prober and the Pre-Test wait.**

Gap-Finder is the breadth scan: it maps where understanding sits across the whole
terrain, quickly. That is what the interview class needs, and Taylor's read is that it
covers exam prep too. The Prober — which sits deep on a single concept — is the one
that waits, along with the Pre-Test.

⚠ **Taylor should correct this if wrong:** he named only the deep-concept door as
waiting. The Pre-Test is grouped with it here on the reasoning that if Gap-Finder covers
test prep, nothing on the pilot's path needs the Pre-Test. If the interview class wants
a Pre-Test door, that changes this plan materially — say so now, not in week two.

**What the ruling buys.** Todo #352 ("Pre-Test and Prober need real work") leaves the
critical path entirely, and it was the only item on it with no date anyone controls —
it is prompt work, replay-tested one edit at a time, and assigned to Scott. Four open
`agent_feedback` rows go with it (#11, #2, #1 pretest; #44 prober).

**What the ruling costs, stated plainly.** The professor's probe-design screen offers
three doors. Two of them will be behind a flag or hidden for the pilot. That is a UI
task, not a prompt task, and it is in Phase 1 below.

---

## THE LONG POLE IS NOT ENGINEERING — start it today

**§2.3, the alternative assignment, is unsettled with Prof. Reynolds.** Removing
anonymity from the auto-report left it carrying the entire voluntariness argument: it is
the only opt-out a student has. Until it is agreed, **auto-report must not reach a real
class**, and that is a hard gate on the pilot regardless of how green the code is.

It is an async conversation with someone who works semester over semester. **It cannot
start in week two.** It is the first item in Phase 0 for that reason.

Same shape, lower stakes: the coverage-line question (does a concept skipped because the
student had the harder one above it count as covered?) can ride in the same message.

---

## PHASE 0 — Wed 09-09 to Fri 09-11 · make failure visible

### Wed 09-09 (today)

| Block | Tier | What |
|---|---|---|
| 30 min | Outreach | **Email Reynolds.** §2.3 alternative assignment + the coverage-line question. One message, both asks. This unblocks the gate that no code can. |
| 30 min | Outreach | **One batched message to Scott** covering all nine open items, not nine messages. Lead with #348 (scorer tiers) and #343 (probe document coverage) — those two touch the pilot; the rest can wait behind them. |
| 3 hr | **Drive** | **Build the ops page.** Detail below. |
| 1 hr | Ruling | Clear whatever the three worktrees have returned. |

### Thu 09-10

| Block | Tier | What |
|---|---|---|
| 30 min | Admin | **Recover the three stranded sessions.** They are real people who finished a scan in June and August and got nothing. Do this by hand now; the systematic fix is S1 in Phase 1. |
| 3 hr | **Drive** | **L2 — the carve flakiness.** The single highest-frequency harm on the register: roughly one carve in three fails on identical input and tells the learner their material is the problem. Both fixes Taylor ruled in August are already written; what is left is the flakiness itself, and it needs a deterministic seam before it can even be asserted. Budget two days. |
| 1 hr | Ruling | Worktree decision lists. |
| 1 hr | Debt | Land whichever worktrees are green. |

### Fri 09-11

| Block | Tier | What |
|---|---|---|
| 3 hr | **Drive** | **L2 continued**, then **S1 — the closed-tab scoring.** S1 needs a ruling before code: recovery currently fires only when the learner polls `/result`, so a closed tab stays unscored forever. The boot sweep is the only thing that reaches it. Rule it, then build it. |
| 1 hr | QA | **The three outage dry-runs in one sitting** — wifi drop mid-answer, Anthropic 429/529, Supabase down. Same setup, three pulls of the plug. Register rows L11, L12, L13. |
| 30 min | Wrap | Update the register. Anything not closed by now is either in the rehearsal's blast radius or explicitly waived. |

**Sat 09-12 — light or off. Sun 09-13 — no work.** The burnout rules are not decoration;
a pilot week is exactly when skipping them costs the most.

---

## PHASE 1 — Mon 09-14 to Tue 09-15 · close the Gap-Finder path

| Block | Tier | What |
|---|---|---|
| Mon, 2 hr | Delegated | **Hide the Prober and Pre-Test doors** on the probe-design screen behind a flag. Default off. This is the UI half of the scope ruling. |
| Mon, 1 hr | QA | **The large-source run (L4).** The Isaiah 36–66 smoke test. Split and map-reduce are live and have never met a real large source; a professor's real syllabus will be bigger than anything tested. |
| Mon, 1 hr | Ruling | Land the last worktree. |
| Tue, 3 hr | **Drive** | **S9 — Gap-Finder's stopping rule**, IF the schedule holds. Gap-Finder currently has no rule for stopping when the learner clearly owns the ground, so it can burn the whole scan budget on what they already know. This is prompt work: four-step process, replay-tested. **This is the first thing to cut if 09-16 is at risk** — it degrades scan quality, it does not break the scan. |
| Tue, 1 hr | QA | **Mobile pass** on the learner path at a short viewport. Real browser, real wheel events, not a CSS read. |

---

## PHASE 2 — Wed 09-16 · the dress rehearsal

**This is the highest-value hour in the entire plan and no agent can do it.**

Every probe surface shipped since 2026-08-20 carries a "not run against a live Prober"
flag. Three defects one night in August all shipped green and lived in the seams between
tested things. One real concurrent run sees what 2,866 tests cannot.

**The run:** 2–3 people at once, same hour, the exact flow Reynolds' students will hit —
mandated free Gap-Finder, standalone scan, real uploads of real course material.

**Specifically worth doing, because each is a known-untested seam:**
- Close the tab mid-scan, reopen the professor's link, confirm you land on the question
  you were on.
- Upload something large and something scanned.
- Have one person finish and close the tab without waiting for the score.
- Watch the ops page the whole time. It is the first real test of the ops page too.

**Rule: watch, do not fix.** Log everything to `feedback_registry.md` and
`agent_feedback` as it happens. Fixing mid-run destroys the evidence.

---

## PHASE 3 — Thu 09-17 to Fri 09-18 · fix, freeze, go

| Day | What |
|---|---|
| Thu 09-17 | **Fix only what the rehearsal surfaced.** Nothing else ships. If the list is longer than a day's work, the target moves to 09-25 and that is the correct call, not a failure. |
| Fri 09-18 | **Freeze.** Nothing new ships between here and the class. Anything unverified defaults OFF at its flag. Re-run the full gate. Confirm the deployed commit matches `main`. **Then tell Reynolds it is ready** — assuming §2.3 came back agreed. |

---

## THE OPS PAGE — what it is and why it is first

**The gap it closes.** Summit's verification is excellent up to the moment code ships and
nearly blind afterward. Every gate is a pre-merge gate. Nothing anywhere asks *"how would
I find out if this broke in production?"*

**The evidence, from the live database on 2026-09-09:**

| Session | Stranded in scoring since | Days |
|---|---|---|
| `probe-v2-42e4…` | 2026-08-17 | 23 |
| `cb7928bb…` | 2026-06-26 | 75 |
| `probe-v2-12e1…` | 2026-06-20 | 81 |

Three people finished a scan and received nothing, for up to eleven weeks, and nothing
reported it. Register row S1 was not a hypothetical the whole time it sat on the list —
it was happening.

**One page, one question: is anything wrong right now.** Every one of these already
exists as data; nothing reads it.

1. **Sessions stranded in scoring** — `sessions.phase = 'probe_v2_scoring'` older than
   ten minutes. The row above.
2. **Carves that failed or hung** — `decompose_status` plus a stale `decompose_updated_at`.
   A `running` row nobody will ever finish is invisible today.
3. **Generation failures** — the `generation_failures` table, last 24 hours, by phase.
   Zero rows in the last thirty days, which after the wiring fix means genuinely quiet.
4. **Degraded scores** — `score->'_degraded'`. Three sitting there now, read by nothing.
   This closes the open half of register row S6.
5. **Spend against the cap** — `subscription_period_spend()` per subscriber, and total
   for the day.

**Build notes.** Admin-gated at the function head, same as every other `/api/admin/*`
route. Read-only — no buttons, nothing that mutates. Numbers in mono, states on the
gap/shaky/held scale, per `summit-ui.css`. It is Delegated work with one exception: what
counts as "stranded" is a threshold, and thresholds are a decision, not a default.

**What it does NOT do.** It does not alert. Someone still has to look. That is the right
v1 — during a two-hour class window, looking is enough, and an alerting path nobody has
tuned generates noise that teaches you to ignore it.

---

## WHY THIS WAS NOT DECIDED EARLIER — the honest answer

Three reasons, and the first is structural.

**1. Every gate in the protocol is a pre-merge gate.** Intent-check, blast-radius,
contract tests, the risk register, the oracles — all of them ask *"is this change correct
before it lands."* None of them asks *"how would I find out if it broke after it landed."*
An ops page is not a row any of those passes can generate, so it was invisible to a
process that is otherwise unusually thorough. The register even has a name for its own
version of this — the honest floor, "it cannot see a failure mode nobody has thought of
yet" — and production monitoring is precisely the tool for that category.

**2. With two users, silence was indistinguishable from health.** Taylor and Scott are
the only people who have ever used Summit. The stranded sessions were their own, and a
founder who abandons his own test session does not file a complaint. "Nobody told me"
read as "nothing broke" — and it will stop reading that way the moment there are thirty
students, which is exactly the wrong time to discover the difference.

**3. It never had a deadline attached.** Monitoring has no ship date and no professor
waiting on it, so it lost every week to something that did. It only became urgent when
"is Summit pilot-ready" turned into a question with a date on it.

**Worth keeping:** the register and the oracles are what made the gap *findable* once the
question was asked. The correction is not to distrust the process — it is that the
process needs a second half.

---

## WHAT IS DELIBERATELY NOT IN THIS PLAN

Named, so none of it reads as forgotten.

- **The Prober and the Pre-Test**, and the four `agent_feedback` rows attached to them.
  Next semester.
- **Payments.** Stripe stays off until the BYU → LLC software assignment is signed. The
  pilot is a free Gap-Finder, so this is not a blocker — but it does mean the pilot
  produces a usage signal and not a revenue one. The Rollins grant's $10-conversion metric
  cannot be measured this term; that needs saying to Scott before the grant reports.
- **A staging environment.** Render auto-deploys `main`, so every merge today is a deploy
  to what students would use. This is a real gap and it is the right thing to build after
  the pilot, not during the two weeks before one.
- **Register rows X1, X2, X4, C3, X5, A3, P2, S6-read.** Three are inside the running
  worktrees. The rest stay open with the register saying so. **A pilot does not require
  an empty register — it requires a known one.**

---

## THE THREE THINGS THAT WOULD MOVE THE DATE

1. **§2.3 comes back unsettled or contested with Reynolds.** Hard gate. No amount of
   engineering substitutes.
2. **The 09-16 rehearsal surfaces something structural** in the carve or the scoring path.
   Take 09-25. This is the scenario the fallback date exists for.
3. **L2, the carve flakiness, needs more than two days.** It has no deterministic seam
   today, which is the part that makes the estimate soft. If Thursday ends with no seam
   in sight, say so Thursday rather than Friday.
