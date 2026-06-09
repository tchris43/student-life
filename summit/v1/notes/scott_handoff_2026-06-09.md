# Scott handoff — 2026-06-09 (demo-week pedagogy work)

**Quick context.** The student-facing Probe → free-taste → checkout funnel is built and the demo dry-run **passed end-to-end** (Taylor verified on the Render deploy 2026-06-09). We're now getting it in front of professors **this week**. A new strategy doc crystallized the angle we're pitching — saved at `summit/v1/notes/vision-articles/summit_current_angle_2026-06.md`. **Please skim it; §2 (the product) is what your prompt work has to match this week.** Two things in that doc change what Probe should *do*, and one is a small new beat.

There are **three pedagogy items** on your plate for the demo. #1 is the big one (a real mechanic decision, not a refinement); #2 is a quick copy fix already in your queue; #3 is small and new.

The rest of your standing queue (`scott_prompt_audit_queue.md` + `scott_pedagogy_queue.md`) is unchanged and not demo-blocking — these three are.

---

## ⭐ 1. Problem-seeded Probe — the ladder vs. the current breadth-triage (DECISION NEEDED)

**This is the crux.** The vision doc (§2, "The ladder") now describes Probe like this:

> Probe **seeds with an exam-style problem**. From there it **climbs**: follows the learner *up* until production shifts from genuine knowledge to guessing — the **ceiling**. A high, fluent answer gets **pressure-tested** at its own level until it holds or collapses; a hollow answer falls. A learner who can't climb gets a **downward build** to find the **floor** — the highest rung that actually bears weight. The output per principle is a *position*, not pass/fail.

**But the current live Probe prompt (`agent_probe_triage.md`) does something different** — breadth-first *triage*: "scan ACROSS the scope, ask 'do you get this? do you get this?', move on quickly, don't drill, build a map of the biggest gaps." That's the model we landed on **2026-06-03** when we relabeled Probe from "upward build" to "triage/scope." (We actually deleted an `agent3_probe_upward_build.md` file at the time as "mislabeled.")

So the vision's problem-seeded **ladder** is closer to the *upward-build* model we set aside than to the *triage* model that's live now. **These need reconciling, and it's your pedagogy call.** Three shapes to choose between:

- **(a) Pure ladder.** Replace triage: seed one exam-style problem, climb to the ceiling on that problem's principle(s), pressure-test or downward-build. Deep on the seed, narrow in breadth.
- **(b) Pure triage** (status quo). Breadth scan across principles, no problem seed, no ceiling/floor climb.
- **(c) Seed-then-spread (likely the synthesis).** Open with the exam-style problem to anchor and find the first ceiling/floor, *then* triage breadth around it across the rest of the principle map. Gets both the procedural-fluency read the problem-seed gives (the ACC 200 lesson in §4) AND the breadth map the cohort gap-map needs.

**What I need from you:**
- **The decision** between (a)/(b)/(c) — or your own shape.
- **The rewrite of `agent_probe_triage.md`** to match it. The **HARD RULES at the top of that file are load-bearing and must survive any rewrite** (never reveal answers, never explain gap content, no resolution strategies, terminate only via `produce_probe_report`). Everything else is yours.
- **Ceiling/floor criteria** if we go (a)/(c): how do you detect "production shifted from knowledge to guessing"? When is a high answer "pressure-tested enough"? When have you found the floor?

**Demo-honesty note (Taylor's call, FYI for you):** if the rewrite can't land before the prof demos this week, the fallback is to demo the current triage Probe and describe the problem-seeded ladder verbally as "the direction" — so don't feel you have to rush an unpolished prompt in front of profs. Taylor will confirm the fallback timing with you.

**The seed problem itself (demo logistics, mostly Taylor + you, NOT a build):** for the demos we'll **hand-curate one exam-style seed problem** for the demo topic (a variant in a plausible prof's style). The "prof uploads a past exam / Summit generates a variant" pipeline is post-pilot. If you go (a)/(c), we'll need that one seed problem written — quick collaboration.

---

## 2. A1 Probe-closing copy — promises a synthesis Probe doesn't do (QUICK, already queued)

Already in `scott_prompt_audit_queue.md` (2026-06-05 entry) — surfacing it here because it's **prof-visible this week**. `agent1.md` is shared between Full Summit and Probe; on `end_intake` its closing line promises a "full learning plan / synthesis" that **never arrives in Probe** (Probe goes straight to the gap scan). A prof watching the demo hears the wrong promise.

**Your call:** (a) make the closing line generic enough for both flows ("give me a moment to look at where you're at"), or (b) branch by context. Keep it honest to Probe positioning — *diagnose, don't resolve*. 5-minute fix; just needs your wording.

---

## 3. Post-Close meta-debrief — the "why-Summit" conviction beat (NEW, small)

The vision doc (§2, "The free Summit run") makes the free taste do **two jobs at once**: resolve a real gap **and** let the student *generate their own understanding of why generation beats reception*. The doc explicitly calls a **short post-Close meta-debrief** "~80% of the value at ~20% of the build" (§7.1).

Taylor is wiring the frontend/phase side and **has already started it**. What's needed from you is the **pedagogy content of that debrief beat**: after the learner closes their one gap in the taste session (`mark_gap_closed`), a short reflection that gets *them* to articulate why struggling-to-generate worked better than being told — **without lecturing them about it** (telling them would itself be reception — the doc is explicit on this). A few guiding questions, not an explainer.

**Open question for you:** is this an extension of `agent3_single_gap.md` (it runs the debrief right after the close), or a separate short beat / its own mini-prompt? Your call on placement — tell Taylor which and he'll wire to match.

---

## What's NOT on your plate this week (deferred, so you can ignore)

- **Req A seeded paid session** — pulled out of this week's demo (it's invisible in a first-time prof demo; matters for the fall pilot's conversion number). The probe-report schema additions for it (`topic`/`gap_list`/`suggestions`, queued 2026-06-09) can wait until we resume Req A pre-pilot.
- **Paid professor TA layer** — the vision names it as the second revenue stream, but it's a Phase-2 build; in the pilot the founder hands profs their data by hand. No prompt work now.
- Everything else in your standing audit/pedagogy queues — same status as before, not demo-gating.

---

## TL;DR action list

1. **Skim** `vision-articles/summit_current_angle_2026-06.md` §2.
2. **Decide** problem-seeded Probe shape (ladder / triage / seed-then-spread) and **rewrite `agent_probe_triage.md`** — preserve the HARD RULES. *(The big one.)*
3. **Fix** A1's Probe-closing copy (queued 2026-06-05) — quick.
4. **Write** the post-Close meta-debrief beat (guiding questions, no lecturing) + tell Taylor where it lives.

Ping Taylor on #2's seed problem and the #1 fallback timing.
