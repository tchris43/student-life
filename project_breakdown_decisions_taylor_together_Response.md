# Taylor's Decisions — Open Questions

> Answer these and then bring to discussion for synthesis into `project_breakdown_decisions_together.md`.

---

## Priority (Q17-18)

### Q17. Special treatment for overdue assignments?
Pull overdue assignments **out of normal ranking**. Label as overdue, pull TA hours from syllabus if possible. Prioritize with the normal formula but set `hours/available_hours` to **1** (max urgency). User can **check off** or **ignore** overdue items to dismiss them. Every item should have a checkoff/ignore option.

> 🔍 **Needs more consideration:** Why `1` specifically for overdue `hours/available_hours`? If everything overdue gets the same score, how do you rank *between* multiple overdue items? May need a tiebreaker (e.g., grade impact, how overdue it is).

### Q18. Can we detect late work policies?
If possible to detect late work policies from Canvas, list that info next to the assignment once it is overdue or the time constraint ratio gets close to 1 or higher (or some other threshold to be determined).

> 🔍 **Needs more consideration:** "Some other threshold" — what should this actually be? 0.8? 0.9? Also, need to verify Canvas API actually exposes late work policies (R10 research task).


So we would like to have our object that represents an assignment have two fields or some result that says if the assignment gets progressively less credit over time due to the late policy or if there is not a degredation over time (e.g. same credit for 1 week late versus 5 weeks late). Also (maybe not MVP), a field that says whether this assignment is a significant building block to the rest of the course (will we succeed if we skip it or not). These two booleans could be figured out by looking at the course, the syallabus, and some AI help. So far we have identified 4 different things to get help with from AI (time estimation, late policy, building block dependency, and should this assignment be broken down accross days or would it be easier to do all on one day (e.g. drafts of a paper, research sources, etc..))

### Q38. How should exams/quizzes be scheduled differently from completion assignments (spaced study)?
Use a **phased study window**. Start a fixed window before the exam (e.g., 2 weeks). Split into phases — week 1 gets ~40% of study hours spread every other day (lighter review), week 2 gets ~60% spread daily (intensive prep). In the future, make this window and split configurable by the student. The right default split will need experimentation. If there isn't enough time for the full window (exam is <7 days away), compress into daily sessions — fit what you can.

MR: My opinion is that students should finish their homework, go to class, then do final studying as assignments and class should acrue to studying for an exam. Hopefully there would a way to buffer time in after completing work. 

> 🔍 **Arbitrary values:** The 2-week window, 40/60 split, and every-other-day cadence are all gut feel. These are good starting points but need testing with real student schedules. Consider: what about a quiz worth 5% vs. a final worth 30% — same 2-week window?

### Q39. How should the schedule adjust when a student misses or skips a planned task?
**Flag and ask.** Show what was missed with options to reschedule, skip, or mark done. Student stays in control and learns accountability. Post-MVP: if assignments are continually missed, signal that a change is needed (pattern detection) and show insights into how the misses will affect them (e.g., grade projections, growing time debt).
---

## Vision (Q1-3)

### Q1. How much "teach, don't automate" philosophy in MVP UX?
For the MVP, we are just giving them a quick glance at which assignments they need to start working on each day, so for now we don't really have to address this.


### Q2. Is "Student Life" the final name?
No. We are considering names like timely, or other things that suggest keeping up, succeeding in managing time, being in control of your life, not letting business determine your goals etc.


### Q3. Target: all students or struggling students first?
It will help all students.

---

## AI Service (Q35)

### Q35. Should the AI break complex assignments into sub-tasks?
Use **AI detection in the same prompt** as the time estimation call. Since we're already sending title, description, submission type, and points to the AI for a time estimate, we include instructions to also: (1) detect if it's a **study** task (exam/quiz) vs **completion** task, and (2) break multi-session work into sub-tasks automatically. This adds minimal cost (~$0.001/assignment in extra output tokens), is the most reliable detection method, and gets us exam flagging for free. All cached once per course.

For the breakdown format, return a **flat list of steps** with individual time estimates (e.g., "outline: 1hr, draft: 3hr, revise: 2hr"). Simple to display, easy to sum up total time. Don't need suggested timing or dependency info — we'll handle scheduling on our end.

MR: so breaking down for the purpose of this app is really about breaking across days and giving super brief description of the task in the day breakdown (See picture image.png).

---

## UX (Q19-22)

### Q19. Popup vs. new tab vs. hybrid?
Popup for MVP

> 🔍 **Needs more consideration:** Popups have limited screen real estate (~600×400px). With progress bars, sub-task highlighting, warnings about shaved time, and study schedules — will everything fit? May need to revisit this once the UI is prototyped.

MR: pop-up for MVP we will make it fit!

### Q20. Weekly plan distribution algorithm?
**Study tasks first, then priority fill.** First, place study sub-tasks according to the phased study window logic (Q38) — these get a **hard reservation** (guaranteed slot, can't be bumped). Then run priority calculations for all remaining tasks. Fill each day starting as early as possible, in priority order, until that day's allotted time is used up. Move to the next day and continue. 

### Q40. What happens when a task's estimated time doesn't fit in the remaining schedule?
**If a task takes 4 hours but only 2 hours are left in the day, split it across days** — do 2 hours today, 2 hours tomorrow.

> 🔍 **Needs more consideration:** Does every task type make sense to split? A 1-hour reading split into 30min/30min is fine, but can you meaningfully split a 2-hour lab assignment into 1hr/1hr? Should there be a minimum chunk size?



### Q41. What happens when daily allotments fill up and lower-priority tasks miss their deadlines?
**Shave time from previous tasks.** If a task is due tomorrow but today's time is already full, shave time off of all previously scheduled tasks as necessary to make room.

> 🔍 **Needs more consideration:** "Shave from all" is vague — shave equally? Proportionally? Only from the lowest-priority tasks? What if shaving pushes *those* tasks below 75%? Also, should study reservations (hard slots) be exempt from shaving?

### Q36. What should happen when the student's available time is inadequate to complete their work?
If any task ends up with less than **75% of its original estimated time**, show a warning that the student may need to spend more time on it.

> 🔍 **Arbitrary value:** Why 75%? Could be 80% or 60%. Need to test what feels right. Also, the warning message itself needs design consideration — should it suggest *where* to find more time, or just flag the issue?



### Q37. How should sub-tasks be displayed and interacted with in the UI?
Show a **progress bar beneath each sub-task** that indicates how far through the parent assignment you are once you reach that sub-task (e.g., 2/5 steps = 40%). When you **click on a sub-task**, all sub-tasks belonging to the same parent assignment are **highlighted** so the student can see the full breakdown in context.

> 🔍 **Needs more consideration:** How does this work when sub-tasks from the same parent are spread across different days? Clicking highlights sibling sub-tasks, but they may not be visible on-screen. Also, does the progress bar show steps completed or hours completed? (2/5 steps done ≠ 40% if step sizes vary.)



### Q21. Grade projection in MVP?
Not yet


### Q22. Dark mode?
Not in MVP probably


---

## Architecture (Q23-25)

### Q23. Auto-scrape vs. manual sync?
**Auto-scrape on page visit.** Content scripts detect when the user is on Canvas/LS and automatically fetch assignments via API (Canvas) or scrape the page (LS). No manual "sync" button needed. Consistent with Q8 (content script fetching) and Q11 (scrape LS when user visits or lose it).


### Q24. CI/CD timeline?
not needed for MVP.

### Q25. Chrome Web Store publishing timeline?
After testing with small group.

---

## Taylor's Pivot (Q26-28)

### Q26. How prominent should spiritual/service suggestions be?
In MVP, it won't really appear visibly, but the hope is that it will help indirectly.

### Q27. What does "teaching students" look like in UX?
In the MVP, it will mainly just be in the form of giving students an idea of how to break down their work load by giving it to them at a quick glance. Over time they will have a better intuition for how to do this on their own is the hope.

### Q28. Goals system in MVP or Phase 2?
Phase 2. MVP is just on breaking down the workload to help catch up.

---

## Scope & Planning (Q29-34)

### Q29. Is the MVP scope categorization right?
Yes — MVP is focused on fetching assignments (auto-scrape), AI time estimation + sub-task breakdown, priority formula scheduling, and showing a daily plan in a popup. Everything else (grade projection, dark mode, goals system, spiritual/service features, CI/CD) is Phase 2 or later.


### Q30. Pilot timeline?
Con bon

### Q31. Canvas-only for MVP?
No, we need to integrate with learning suite as well

> 🔍 **Needs more consideration:** LS scraping is fragile — page structure can change without notice. Should LS support be fully built for MVP or added as a fast-follow? If it breaks during the pilot, does the whole extension feel broken?


### Q32. Who builds what?
Discuss with Michael


### Q33. Real vs. mock data for testing?
**Both.** Real data from Taylor and wife for real-world testing during the pilot. AI-generated mock data for stress-testing edge cases (3 exams in one week, overdue + upcoming conflicts, overloaded days). Mock data is trivial to generate.


### Q34. How to distribute to pilot users?
**Sideloading or Chrome Web Store unlisted** — either works for a 10-user pilot. Sideloading is fastest (just share a .zip), unlisted is more polished (auto-updates). Decide closer to launch.

> 🔍 **Needs more consideration:** These have very different update workflows. Sideloading means every bug fix requires users to manually re-load. For a fast-moving MVP pilot where you're iterating daily, that could get annoying quickly. May want to just commit to one.




-----

THinking for MVP should include late things otherwise it isn't real enough. But stay true to the original UX and be more focused on informing our suggested time estimates. The day breakdowns of large assignments or study sessions is true to the original design (impage.png).

So for MVP just do AI time estimates (including for late items) and subtask breakdowns. Save for future iterations including late policy in priority calculations and building block assignments.