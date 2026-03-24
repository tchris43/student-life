# Taylor's Brainstorm — Open Question Options

> Use this space to brainstorm options and thinking for the open questions from `project_breakdown.md`.

---

## Vision (Q1-3)

### Q1. How much "teach, don't automate" philosophy in MVP UX?

**Options:**
- 
- 
- 

### Q2. Is "Student Life" the final name?

**Options:**
- Timely??
- 
- 

### Q3. Target audience — all students or struggling students first?

**Options:**
- 
- 
- 

---

## Data Collection (Q5, 7-8)

### Q5. How much effort for Learning Suite support?

**Options:**
- 
- 
- 

### Q7. Rate-limit backoff needed?

**Options:**
- 
- 

### Q8. Service worker vs. popup vs. content script for fetching?

**Options:**
- 
- 
- 

---

## Storage (Q10-11)

### Q10. When/how does user set desired grade?
 
Is this even needed for MVP? I don't think so. The idea is just to help students catch up and stay on top of course work. We will estimate the time it will take to give it a good effort.

In the future we may want to know the grades they want so we can show them if they are on track.

**Options:**
- 
- 
- 

### Q11. Store assignment descriptions for AI, or fetch on demand?

**Options:**
- store locally - bloat the storage but don't have to estimate on canvas
-  But with LS, it will be easier to just store it all since I can't re-fetch

---

## AI Service (Q12-15)

### Q12. Who pays for OpenAI costs at scale?

**Options:**
- The only cost will be from the AI time estimation
- 
- 

### Q13. Automatic vs. on-demand estimation?

**Options:**
- 
- 

### Q14. User override UX for time estimates?

**Options:**
- 
- 

### Q15. Should estimates include buffer time?

**Options:**
- 
- 

### Q35. Should the AI break complex assignments into sub-tasks?

We want to break down assignments that should be completed in more than one chunk. The two sub-questions are: **how do we detect** which assignments need breakdown, and **how do we break them down?**

#### Detection: How do we decide what gets broken down?

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Submission type** | Canvas marks assignments as "online_quiz", "online_upload", "external_tool", etc. Quizzes/exams → study sessions. | Reliable, structured data straight from Canvas. No guessing. | Doesn't catch things like "big homework" vs "small homework" — both are "online_upload". |
| **Title keyword matching** | Scan title for words like "exam", "midterm", "final", "project", "paper", "essay", "presentation", "report". | Simple to implement. Catches most big assignments. No AI cost. | Professors name things inconsistently. Could miss "Unit 3 Assessment" or false-positive on "Paper Discussion". |
| **Point value threshold** | If an assignment is worth more than X% of the course grade, auto-break-down. | Objective, no guessing. High-point items are inherently multi-session work. | Threshold is arbitrary. A 100-point homework might still be a one-sitting task. |
| **AI detection** | Send the title + description to the AI and ask "is this a multi-session task?" along with the time estimate. | Most accurate. Can read context humans would ("write a 10-page research paper"). | Costs tokens for every assignment, even ones that don't need breakdown. |
| **Combo: submission type + title + points** | Layer the rule-based checks. If any flag triggers, request a breakdown from AI. Otherwise, single estimate. | Only calls AI for breakdown when there's a strong signal. Saves cost. | More logic to maintain. Edge cases where all rules miss a big assignment. |

#### Breakdown: How does the AI return sub-tasks?

| Approach | Pros | Cons |
|----------|------|------|
| **Flat list of steps** (e.g., "outline: 1hr, draft: 3hr, revise: 2hr") | Simple to display. Easy to sum up total. | Doesn't tell you *when* to do each step relative to the due date. |
| **Steps with suggested timing** (e.g., "outline: 1hr, 5 days before / draft: 3hr, 3 days before / revise: 2hr, 1 day before") | More actionable. Could feed directly into a weekly planner. | AI has to guess reasonable timelines. More complex prompt. More tokens. |
| **Steps with dependencies** (e.g., "draft depends on outline") | Enables proper scheduling. Prevents "revise before you draft" errors. | Overengineered for MVP? Students probably understand the order already. |

#### Cost considerations
- **Single estimate** = 1 AI call per assignment (~$0.002)
- **Estimate + breakdown** = more tokens in the response, roughly 2-3× the cost per assignment (~$0.004-0.006)
- With combo detection, maybe only 20-30% of assignments get broken down, so average cost increase is ~50-80%, not 2-3×
- With per-course caching, the cost is still per-course not per-user — so even with breakdowns, total cost stays manageable

#### Things to consider
- Sub-tasks are more useful if you eventually build a weekly planner that distributes work across days
- Exams are fundamentally different from papers — study sessions should be spread out (spaced repetition), while paper steps are sequential
- More sub-tasks = more items in the UI = potential clutter. How do you visually nest sub-tasks under a parent assignment?
- Should users be able to add/remove/edit sub-tasks the AI generates?

#### How do sub-tasks interact with priority and daily scheduling?

The priority formula (Q16) ranks the **parent assignment**. Sub-tasks inherit that priority but get spread across days. Example:

| Priority | Assignment | Day 1 | Day 2 | Day 3 |
|----------|-----------|-------|-------|-------|
| 1 (highest) | HW 1 | ✅ HW 1 | | |
| 2 | Test (3 sub-tasks) | study ch1-4 | practice problems | review notes |
| 3 | HW 2 | | ✅ HW 2 | |
| 4 | HW 3 | | | ✅ HW 3 |

**Things to think about:**
- **Interleaving works naturally** — sub-tasks slot into the daily schedule alongside single-session assignments, ordered by parent priority
- **Sub-task ordering is fixed** (step 1 before step 2), but their *days* are flexible depending on available time
- **Compression** — if the student doesn't have enough days to spread sub-tasks out (exam is in 2 days but has 3 study tasks), multiple sub-tasks can stack on the same day. How do you signal "this is a heavy day"?
- **Does the priority formula run on each sub-task independently, or does the parent priority cascade?** If each sub-task gets its own priority score, a study session for a low-priority exam could outrank a high-priority homework because of urgency
- **What happens when a sub-task is skipped?** Does it roll forward and compress into the next day? Or does the plan regenerate?
- **Should the student see the parent assignment as one item with expandable sub-tasks, or as separate items in the list?** This is a UX question — collapsed by default with a "3 steps" badge vs. fully expanded
- **Study tasks (exams) benefit from spacing** — cramming 3 study sessions in one day is worse than 1/day for 3 days. Should the algorithm resist compression for study-type tasks?

#### Problem: The priority formula works against spaced study

The formula `estimated_hours / available_hours_until_due` makes distant things look low-priority. A test in 2 weeks with 8 hours of study and 40 available hours = `8/40 = 0.20` (low). The same test in 2 days with 6 available hours = `8/6 = 1.33` 🔥🔥🔥. The formula **rewards cramming**.

**Options to fix this for study-type tasks:**

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Artificial early deadlines** | AI generates sub-tasks with soft due dates spread out (e.g., study session 1 due 5 days before exam, session 2 due 3 days before). Formula treats each sub-task's soft deadline independently. | Formula works as-is, no special logic needed. | AI is essentially scheduling for the student. Soft deadlines are arbitrary. |
| **Study-type multiplier** | When AI flags `type: "study"`, boost priority with a constant factor like `total_study_hours / days_until_exam` that doesn't shrink as the exam approaches. | Study tasks bubble up earlier naturally. | Another tuning knob. Hard to pick the right multiplier. |
| **Minimum daily representation** | Once inside a study window (e.g., exam in 7 days, 4 study tasks → start showing them now), always show one study sub-task per day regardless of priority. | Simple rule. Guarantees spacing. | Bypasses the priority formula entirely for study tasks. |
| **Different denominator** | For study tasks, replace `available_hours_until_due` with `ideal_study_start_to_due` — the AI suggests when studying should begin, and the formula measures against that window. | Priority still works, but calibrated for study. | AI has to estimate *when* to start, not just total time. More prompt complexity. |

**Core tension:** the priority formula treats all work as "stuff that takes X hours and is due on Y date." But study isn't just work that takes 8 hours — it's work that's *better when spread across 8 separate hours on different days*. Study tasks may need fundamentally different scheduling rules than completion tasks.

---

## Priority & UX (Q16-22)

### Q16. What's the right priority formula?

**Options:**
- **A: Time Pressure Only** — `estimated_hours / available_hours_until_due`. Simple. Score ≥ 1.0 means you don't have enough time → 🔥🔥🔥. Doesn't account for whether the assignment matters.
- **B: Time Pressure × Points (Taylor's Original Idea)** — `(estimated_hours / available_hours_until_due) × points_possible`. Weighs high-point assignments higher. Con: raw points vary wildly between courses (10-pt vs 100-pt scale).
- **C: Time Pressure × Category Weight** — `(estimated_hours / available_hours_until_due) × category_weight × (points / category_total_points)`. Uses actual Canvas assignment group weights (e.g., "Homework 20%", "Exams 40%") for true grade impact. Example: 50/200 pts in a 20%-weighted category = 5% of final grade. **Fallback:** if a course doesn't use weighted categories, fall back to simple normalized weight (`points_possible / total_course_points`).
- **D: Add Credit Hours** — Option C × `credit_hours`. 3-credit course assignments rank higher than 1-credit. Reflects GPA impact.
- **E: Cap & Floor** — Any of the above, clamped to 0-100 with fire/ice thresholds (🔥🔥🔥 = 80+, 🔥 = 50-79, 🧊 = 20-49, ❄️ = 0-19).

**Edge cases to consider:**
- What if `available_hours_until_due` is 0 or negative (overdue)? Division by zero → needs special handling
- What if there's no time estimate yet? Fall back to urgency only?
- Do you treat a 0-point assignment (ungraded survey) as priority 0, or still show it?

### Q17. Special treatment for overdue assignments?

**Options:**
- 
- 

### Q18. Can we detect late work policies from Canvas?

**Options:**
- 
- 

### Q38. How should exams/quizzes be scheduled differently from completion assignments?

Exams are flagged as `type: "study"` by the AI (Q35). Unlike papers or homework, study is *better when spread out* (spaced repetition). The priority formula as-is rewards cramming — a test 2 weeks away looks low-priority until 2 days before.

**Options for ensuring early, spaced study:**

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Artificial early deadlines** | AI returns sub-tasks with soft due dates spread before the exam (e.g., "review ch1-4" due 5 days before, "practice problems" due 3 days before). Priority formula uses each sub-task's soft deadline. | No special logic needed — formula works as-is. | AI is choosing the schedule. Soft deadlines are somewhat arbitrary. |
| **Study-type multiplier** | Boost priority for study tasks with a constant factor like `total_study_hours / days_until_exam` that doesn't shrink as the exam approaches. | Study tasks bubble up earlier naturally. | Another tuning knob. Multiplier value needs experimentation. |
| **Minimum daily representation** | Once inside a "study window" (exam in 7 days, 4 study sub-tasks → start now), always show one study sub-task per day regardless of priority score. | Simple rule. Guarantees spacing. Easy to implement. | Bypasses the priority formula for study tasks entirely. |
| **Different denominator** | For study tasks, replace `available_hours_until_due` with `ideal_study_start_to_due` — AI suggests when studying should begin. | Priority formula still works, but calibrated for study. | AI has to estimate *when to start*, not just total time. More prompt complexity. |
| **Phased study window** | Start a fixed window before the exam (e.g., 2 weeks). Split study into phases with ramping intensity: week 1 = 40% of total study hours spread every other day (lighter), week 2 = 60% spread every day (heavier). | Mirrors how good students actually study — light early review building to intensive prep. Predictable, no AI guessing. | Percentages (40/60) and cadence (every other day vs. daily) are somewhat arbitrary. Needs tuning. What if the exam is less than 2 weeks away? |

**Example — Phased study window:** Midterm with 10 hours of study, due in 14 days:
- **Week 1 (days 14-8):** 4 hours total → 4 sessions × 1hr, every other day (Mon/Wed/Fri/Sun)
- **Week 2 (days 7-1):** 6 hours total → 6 sessions × 1hr, every day (Mon-Sat)
- If exam is <7 days away, compress into daily sessions only

**Things to consider:**
- Cramming 3 study sessions in one day is worse than 1/day for 3 days — the algorithm should resist compression for study tasks even when time is tight
- How far in advance should study start? Is this a fixed window (always 2 weeks?) or should the AI decide based on the exam?
- Should the student be able to set a "start studying X days before exams" preference?
- Should the phase split (40/60) be configurable or hardcoded?
- If a student ignores a study sub-task for a day, does it roll forward or just compress?

### Q39. How should the schedule adjust when a student misses or skips a planned task?

A student doesn't complete what was scheduled for today. What happens tomorrow?

**Options:**

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Auto-roll-forward** | Missed task automatically moves to the next day, pushing everything else back. | No action needed from student. Nothing falls through the cracks. | Can create a snowball — one missed day cascades into an impossible week. |
| **Regenerate daily** | Each day, recalculate the plan from scratch based on what's left and time remaining. Missed tasks just re-enter the priority formula with less time. | Always reflects reality. No stale plans. | Student loses sense of continuity ("yesterday it said X, today it says Y"). |
| **Flag and ask** | Show "You missed: HW2 (2hr)" with options: reschedule, skip, or mark done. Student decides. | Student stays in control. Teaches accountability. | Requires action from the student. Could pile up if they ignore it. |
| **Silent re-prioritize** | Don't mention the miss. Just recalculate priorities — missed items naturally rise in urgency since `available_hours_until_due` shrunk. | No guilt UI. Formula handles it organically. | Student may not notice they're falling behind until it's critical. |

**Things to consider:**
- The "teach, don't automate" philosophy suggests **flag and ask** — make them see it and decide, don't silently sweep it away
- Missed study sub-tasks are different from missed homework — a skipped study session should compress (or add warning), not just disappear
- Multiple missed days in a row should probably trigger a different response than a single miss (gentle nudge vs. "you may want to rethink your week")
- Should there be a "reset my week" button that regenerates the whole plan?
- How do we distinguish "I didn't do it" from "I did it but forgot to check it off"?

### Q19. Popup vs. new tab vs. hybrid?

**Options:**
- 
- 
- 

### Q20. Weekly plan distribution algorithm?

The core scheduling algorithm for placing tasks into daily time slots.

**Proposed algorithm (from Taylor's decision):**
1. **Place study tasks first** — use the phased study window (Q38) to slot exam sub-tasks into days, reserving time from each day's allotment
2. **Run priority formula** on all remaining tasks (homework, papers, projects, etc.)
3. **Fill days in priority order** — take the highest-priority task and place it in the earliest day that has room. Continue until a day's time is used up, then move to the next day.

**Considerations:**
- A task that takes 4 hours but the day only has 2 hours left — does it split across days, or does it go to the next day with enough room?
- Do study tasks get a hard reservation (guaranteed slot) or can they be bumped if a higher-priority homework is due sooner?
- If a task is due tomorrow but today's time is full, should it force its way in (override the allotment)?

### Q40. What happens when a task's estimated time doesn't fit in the remaining schedule?

A task takes 5 hours but there are only 3 available hours left between now and its due date. It physically can't fit.

**Options:**

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Show it anyway** | Schedule what fits, mark the task with a warning ("only 3 of 5 hrs fit"). Student sees the gap. | Honest. Student can find extra time or accept lower quality. | Could feel hopeless — "I literally can't do this." |
| **Suggest partial work** | "You have 3 hours — focus on the most important parts." Could pair with AI sub-tasks to suggest which steps to prioritize. | Actionable. Better than nothing. | AI is now making judgment calls about which parts matter. |
| **Overflow into other tasks' time** | Bump lower-priority tasks to make room. Show what got displaced. | Protects the important task. | Creates a cascade — now those bumped tasks might not fit either. |
| **Extend the day** | Suggest the student add more hours that day. "Adding 2 hours today would let you finish this." | Empowering. Student decides. | Could feel naggy. Some students truly can't add more time. |

### Q41. What happens when daily allotments fill up and lower-priority tasks miss their deadlines?

The high-priority tasks fill all available hours for the week. Lower-priority tasks never get scheduled and their deadlines pass.

**Options:**

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Pre-warn at scheduling time** | When generating the plan, flag items that won't make it: "These 3 tasks don't fit this week. They will be late." | Student can act early — negotiate extensions, reprioritize, add hours. | Requires the algorithm to look ahead and predict misses. |
| **Show but dim** | Include unscheduled tasks in a "won't fit" section below the scheduled plan. Visible but clearly de-prioritized. | Nothing hidden. Student sees the full picture. | Long list of "you can't do this" could be demoralizing. |
| **Suggest triage** | "You can't do everything. Which of these would you drop?" Force a deliberate choice. | Teaches prioritization — core "teach, don't automate" principle. | Requires student action. Could be stressful. |
| **Auto-drop lowest priority** | Just don't schedule them. If the student asks, show why. | Clean schedule, no clutter. | Student might not realize they're missing deadlines until it's too late. |
| **Impact preview** | Show predicted grade impact: "Skipping these 3 items changes your grade from B+ to B." | Ties directly to what students care about. Informed decision. | Requires grade projection math (Q21). |

**Things to consider:**
- This overlaps with Q36 (inadequate total time) but is more specific — Q36 is about the overall gap, these are about *which specific tasks* get affected
- The algorithm should probably always show what didn't fit, even if it doesn't force a choice — transparency is key
- A "deadline approaching" warning for unscheduled low-priority tasks could help before they become overdue

### Q36. What should happen when the student's available time is woefully inadequate?

If total estimated hours across all assignments exceeds the student's available hours, the plan can't fit everything. How should the app respond?

**Options:**
- **Silent overflow** — show the plan anyway, assignments that don't fit just don't get scheduled. Student figures it out. Pro: simple. Con: student may not realize they're underwater.
- **Warning banner** — "You have 20 hours of work and 12 hours available this week." Just surface the gap, let the student decide. Pro: informative without being prescriptive. Con: could feel stressful without guidance.
- **Triage mode** — highlight what to cut. Show low-priority items with a "you may not get to this" indicator. Help the student make deliberate sacrifices. Pro: actionable. Con: may feel like giving up.
- **Suggest more time** — prompt the student to add hours ("Could you add 2 hours on Saturday?"). Pro: empowering. Con: could feel naggy.
- **Impact preview** — "If you skip these 3 assignments, your grades change by: Bio B+ → B, CS A → A-." Help them see the cost of each sacrifice. Pro: ties directly to "teach, don't automate" philosophy. Con: requires grade projection math (Q21).

**Things to consider:**
- This is where the "teach, don't automate" philosophy matters most — the app should help the student *see* the gap and *decide*, not decide for them
- How do you communicate "you're behind" without demoralizing someone who's already stressed?
- There's a difference between "slightly short" (can push through) and "catastrophically behind" (needs to talk to a professor/advisor)
- Should the app ever suggest dropping a class or talking to an academic advisor?
- Students may have entered artificially low available hours — should the app nudge them to reconsider?

### Q37. How should sub-tasks be displayed and interacted with in the UI?

When the AI breaks an assignment into sub-tasks, how do they appear in the assignment list and daily plan?

**Display options:**
- **Collapsed by default** — parent shows as one row with a badge ("3 steps"), user expands to see sub-tasks. Pro: clean, not cluttered. Con: sub-tasks are hidden, easy to forget.
- **Always expanded** — each sub-task is its own row, indented under the parent. Pro: everything visible at a glance. Con: a student with 5 multi-step assignments could have 20+ rows.
- **Show only today's sub-task** — in the daily view, only show the sub-task scheduled for today. Full breakdown visible in a detail/expanded view. Pro: focused, not overwhelming. Con: student loses context of the whole assignment.
- **Progress bar** — parent row shows a progress bar (2/5 steps done). Sub-tasks visible on tap. Pro: satisfying visual progress. Con: more complex UI.

**Interaction options:**
- Can students **check off** individual sub-tasks? Or only the whole assignment?
- Can students **reorder** sub-tasks? (probably not for sequential tasks like papers, but maybe for study sessions)
- Can students **add/remove/edit** sub-tasks the AI generated?
- Can students **adjust time estimates** per sub-task, or only the total?
- If a sub-task is marked done, does the next sub-task auto-schedule for tomorrow?

**Things to consider:**
- The daily view vs. the full assignment list may need different sub-task treatments
- Study sessions (exams) feel more like a checklist; paper steps feel more like a pipeline
- Sub-tasks need to feel helpful, not like extra work to manage
- Mobile-sized popup makes space even more precious — every extra row costs

### Q21. Grade projection in MVP?

**Options:**
- 
- 

### Q22. Dark mode?

**Options:**
- 
- 

---

## Architecture (Q23-25)

### Q23. Auto-scrape vs. manual sync?

**Options:**
- 
- 
- 

### Q24. CI/CD timeline?

**Options:**
- 
- 

### Q25. Chrome Web Store publishing timeline?

**Options:**
- 
- 

---

## Pivot Features (Q26-28)

### Q26. How prominent should spiritual/service suggestions be?

**Options:**
- 
- 
- 

### Q27. What does "teaching students" look like in UX?

**Options:**
- 
- 
- 

### Q28. Goals system in MVP or Phase 2?

**Options:**
- 
- 

---

## Scope & Planning (Q29-34)

### Q29. Is the MVP scope categorization right?

**Options:**
- 
- 

### Q30. Pilot timeline?

**Options:**
- 
- 

### Q31. Canvas-only for MVP?

**Options:**
- 
- 

### Q32. Who builds what?

**Options:**
- 
- 

### Q33. Real vs. mock data for testing?

**Options:**
- 
- 

### Q34. How to distribute to pilot users?

| Approach | How it works | Pros | Cons |
|----------|-------------|------|------|
| **Sideloading (Developer mode)** | Share a .zip of the extension folder. Users unpack and load via `chrome://extensions` → "Load unpacked". | Zero cost, instant, no review process. | Users see a "developer mode" warning. No auto-updates — must send a new .zip for every update. |
| **Chrome Web Store — Unlisted** | Publish to the store as "unlisted" — only people with the direct link can find/install it. | Auto-updates, feels professional, easy one-click install. | $5 one-time developer fee. Google review process can take days. Code hosted on Google's servers. |
| **Chrome Web Store — Private** | Restrict to a Google Workspace org (e.g., university domain). | Most secure. | Only works if all pilot users are on the same Workspace org. Probably not relevant for this pilot. |

**Things to consider:**
- For 10 users, sideloading is simplest — just share a folder in a group chat
- The tradeoff is manual updates, but for a small pilot that's manageable
- Move to Chrome Web Store unlisted once ready for broader distribution (aligns with Q25)
