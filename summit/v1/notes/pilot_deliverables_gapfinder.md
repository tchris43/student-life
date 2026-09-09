# Gap-Finder pilot — deliverables for Momentum

**Written 2026-09-09. Target unchanged: Friday 2026-09-18.**

Sized against **job blocks only** — Mon 18:00–21:00, Tue 15:00–17:00, Wed 18:00–21:00,
Thu 15:00–17:00, Fri 14:00–17:00. That is 13h/week, and **21h between now and Fri 09-18**.

The list below totals **20.75h**. That is 99% of capacity with no slack, which is stated
rather than hidden: any surprise moves the date to 09-25, and the cut order is at the
bottom.

---

## THE SCOPE CHANGE THAT MAKES 09-18 POSSIBLE

**The carve flakiness (L2) comes OUT of the pilot path.** Not fixed — deferred, on
purpose, with a mitigation.

**Why it is safe to defer.** A carve only ever runs at professor setup time. The chain is:
professor uploads → background carve (`runDecomposeJob`, `server.js:8894`) → material
reaches `ready` → professor reviews and publishes → students scan. A new student scan is
refused unless the material is already `published` with a payload (`server.js:10273`). **A
student can never trigger a carve.**

So the 1-in-3 failure lands on Reynolds during setup, where it retries automatically
(`decomposition_invalid` is bucketed transient), and where a human is watching. It does
not land on thirty students mid-scan.

**Mitigation, and it is not optional:** tell Reynolds plainly that setup may need a retry,
and watch the ops page while he does it. That sentence is part of deliverable 1.

**What this buys: 6 hours** — the single biggest item on the old plan, and the one with the
softest estimate because it has no deterministic seam yet.

---

## DELIVERABLES

Format matches Momentum. Copy straight in.

### Week of Sep 9

- [ ] **Email Reynolds: §2.3 alternative assignment + coverage-line question + setup-retry warning** — due Wed Sep 9, 0.5h
- [ ] **One batched message to Scott covering all nine open items** — due Wed Sep 9, 0.5h
- [ ] **Summit ops page: one screen answering "is anything wrong right now"** — due Thu Sep 10, 3h
- [ ] **Recover the three stranded scoring sessions by hand** — due Thu Sep 10, 0.5h
- [ ] **Land worktree 1 of 3 (rule its decision list, merge)** — due Fri Sep 11, 1h
- [ ] **S1: rule the closed-tab scoring threshold, then build the boot sweep** — due Fri Sep 11, 2.5h

### Week of Sep 14

- [ ] **Outage dry-runs: wifi drop, Anthropic 429/529, Supabase down — one sitting** — due Mon Sep 14, 1h
- [ ] **Land worktrees 2 and 3 (rule their decision lists, merge)** — due Mon Sep 14, 1.5h
- [ ] **Hide the Prober and Pre-Test doors behind a flag, default off** — due Tue Sep 15, 2h
- [ ] **Large-source run: Isaiah 36–66 smoke test through a real upload** — due Tue Sep 15, 1h
- [ ] **Mobile pass on the learner path at a short viewport, real browser** — due Wed Sep 16, 1h
- [ ] **DRESS REHEARSAL: 2–3 people, live Gap-Finder scan, same hour** — due Wed Sep 16, 2h
- [ ] **Fix only what the rehearsal surfaced** — due Thu Sep 17, 3h
- [ ] **Freeze: full gate green, deployed commit matches main, flags off** — due Fri Sep 18, 1h
- [ ] **Tell Reynolds it is ready** — due Fri Sep 18, 0.25h

---

## NOTES ON FOUR OF THEM

**The Reynolds email is first for a reason.** §2.3 — the alternative assignment — is the
only opt-out a student has now that anonymity is gone, so it carries the whole
voluntariness argument. It gates the pilot no matter how green the code is, it is async,
and he works semester over semester. Nothing here substitutes for it.

**The ops page (Thu Sep 10, 3h).** One admin-gated read-only screen: sessions stranded in
scoring past 10 minutes, carves failed or hung, generation failures in the last 24h,
scores carrying `_degraded`, and spend against the subscription cap. All five already
exist as data and nothing reads them — which is how three real people sat unscored for 23,
75 and 81 days.

**The dress rehearsal (Wed Sep 16, 2h) lands in an evening job block**, which is the
easiest slot to get two or three other people into. Book them now, not on the day. Rule
during the run: **watch, do not fix** — fixing mid-run destroys the evidence.

**Nothing is scheduled Sat or Sun.** Saturday has no job block, and the no-Sunday rule
holds. The plan does not quietly borrow from either.

---

## IF IT SLIPS, CUT IN THIS ORDER

1. **Mobile pass** (1h) — Reynolds' students are on laptops in a CS lab.
2. **Large-source run** (1h) — accept the risk, and cap what Reynolds uploads instead.
3. **Move the rehearsal to Thu Sep 17** and the date to **Fri Sep 25**. Do not ship on an
   un-rehearsed build; the rehearsal is the one thing 2,866 tests cannot replace.

**Do not cut:** the ops page, the rehearsal, or the Reynolds email. Those three are the
plan.

---

## ONE THING WORTH NOTICING

C S 329 is QA & DevOps, and its assignment list is ⓼ Metrics (Nov 9), ⓽ Logging (Nov 16),
⓾ Load testing (Nov 23), ⑪ Chaos testing (Dec 2). The Summit ops page is the same skill as
⓼ and ⓽, ten weeks early, on a system where the failures are real and yours. The stranded
sessions are exactly what a metrics dashboard exists to surface.

Worth writing the ops page as though it were the assignment — it will make the assignment
faster in November, and it is a legitimate answer to "have you built observability for
something in production?" in the C S 329 final job interview.

---

## WHAT CHANGED FROM YESTERDAY'S PLAN

The first version assumed roughly 5.5 hours a day of Summit work. The real number is 13
hours a week, in fixed blocks, around 29 hours of coursework. Same deadline, a third of
the hours — which is only possible because deferring the carve flakiness took 6 hours out.

The old plan lives at `pilot_plan_gapfinder_2026-09.md` and its reasoning still stands.
This file supersedes its schedule.
