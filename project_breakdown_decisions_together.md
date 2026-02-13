> [!IMPORTANT]
> **TODO:** Re-synthesize this document once today's discussion (2/12/2026) is pushed. Pull changes and ask to re-synthesize `project_breakdown_decisions_together.md` and `project_breakdown_decisions_taylor.md`.

# Project Breakdown — Decisions

> Synthesized from team discussions (Together) and Taylor's brainstorming.
> Detailed brainstorming options: `design/ideas/taylor_ideas/options.md`
>
> **MVP definition:** A small pilot for 10 users. No cost-saving features (centralized storage, assignment hashing) for MVP — just get the experience working first.

---

## Vision (Q1-3)

### Q1. How much "teach, don't automate" philosophy in MVP UX?
*(awaiting discussion)*

### Q2. Is "Student Life" the final name?
*(awaiting discussion)*

### Q3. Target: all students or struggling students first?
*(awaiting discussion)*

---

## Data Collection (Q4-8)

### Q4. Has session-based Canvas API been tested from an extension?
**✅ Answered (Together)**
Tested — must be injected from a **content script**. Will not work from any other location. CORS is very much enabled, but that is the whole point of using an extension. Tested with a specific API documented in `design/sample_api/canvas_assignments.md`.

### Q5. Canvas-only for MVP given LS retirement?
**✅ Answered (Together)**
**No — Learning Suite is required.** Deal breaker if students can't access LS data. LS is not a SPA and is more hacky to scrape, but it will never change — so once we figure it out, it works going forward. See `design/sample_api/learningsuite_assignements.md`. **Open question:** can an injected script grab the giant JS data object on the LS page, or do we need to parse it out?

### Q6. Canvas API pagination needed?
**✅ Answered (Together)**
Probably not. In `design/sample_api/canvas_assignments.md`, a large course list of assignments was fetched without pagination. We are using APIs, not HTML scraping.

### Q7. Rate-limit backoff needed?
**✅ Answered (Taylor)**    *Add in notes from disscussion
Don't worry about it for MVP. May revisit later


### Q8. Service worker vs. popup vs. content script for fetching?
**✅ Answered (Taylor)** 
**Content script** — so that we are authenticated (session cookies) and not blocked by CORS.

---

## Storage (Q9-11)

### Q9. `local` vs `sync` vs hybrid?
**✅ Answered (Together)**
**Hybrid.** Sync user data that can't be downloaded from Canvas (under 100K — goals, preferences, plus/minus button data) via `chrome.storage.sync`. Assignment/description data goes in `chrome.storage.local` (10MB limit, sufficient for MVP).

### Q10. When/how does user set desired grade?
**✅ Answered (Taylor)** 
**Don't ask for grades in MVP.** May ask in the future to show students if they are on track.

### Q11. Store assignment descriptions for AI, or fetch on demand?
**✅ Answered (Taylor)** 
**Store locally.** Simpler architecture, especially for Learning Suite where you can't re-fetch on demand (scrape it when the user visits or lose it).

---

## AI Service (Q12-15, 35)

### Q12. Who pays for OpenAI costs at scale?
**✅ Answered (Taylor + Together)**
**MVP: absorb costs** — minimal for 10 users. No cost-saving features for MVP. **At scale (post-MVP):** switch to a backend database that caches estimates per course. One estimation call per unique assignment (unless it updates). Users with the same course fingerprint share cached estimates — cost scales with courses, not users.

### Q13. Automatic vs. on-demand estimation?
**✅ Answered (Taylor)** 
**Automatic.** At scale, caching estimates per course controls cost, making auto-estimation viable.

### Q14. User override UX for time estimates?
**✅ Answered (Taylor)** 
Use **stepper buttons** (+/−) and also the option to directly click on the number and type to replace it. For daily time allotments (just like the picture)

### Q15. Should estimates include buffer time?
**✅ Answered (Taylor)** 
**No buffers for MVP.** We are just giving estimates of how long each thing will take, not scheduling it.

### Q35. Should the AI break complex assignments into sub-tasks?
*(awaiting discussion)*

---

## Priority (Q16-18)

### Q16. What's the right priority formula?
**✅ Answered (Taylor)** 

**Option D — full formula:**
```
priority = (estimated_hours / available_hours_until_due) × category_weight × (points / category_total_points) × credit_hours
```

Where:
- `estimated_hours` = AI time estimate for the assignment
- `available_hours_until_due` = student's free hours remaining before due date (hours not already scheduled for other assignments)
- `category_weight` = Canvas assignment group weight (e.g., 0.40 for "Exams 40%"). **Fallback:** if course doesn't use weighted categories, use `points_possible / total_course_points`
- `points / category_total_points` = this assignment's share within its category
- `credit_hours` = course credit hours (e.g., 3 for a 3-credit course)

May continue to experiment — especially on whether `credit_hours` should carry this much weight. Option A (`estimated_hours / available_hours`) is a simpler fallback. See `design/ideas/taylor_ideas/options.md` for all options (A-E).

### Q17. Special treatment for overdue assignments?
*(awaiting discussion — Taylor's notes in `project_breakdown_decisions_taylor.md`)*

### Q18. Can we detect late work policies?
*(awaiting discussion — Taylor's notes in `project_breakdown_decisions_taylor.md`)*
---

### Q38. How should exams/quizzes be scheduled differently from completion assignments (spaced study)?
*(awaiting discussion)*

### Q39. How should the schedule adjust when a student misses or skips a planned task?
*(awaiting discussion)*

---

## UX (Q19-22)

### Q19. Popup vs. new tab vs. hybrid?
*(awaiting discussion)*

### Q20. Weekly plan distribution algorithm?
*(awaiting discussion)*

### Q40. What happens when a task's estimated time doesn't fit in the remaining schedule?
*(awaiting discussion)*

### Q41. What happens when daily allotments fill up and lower-priority tasks miss their deadlines?
*(awaiting discussion)*

### Q36. What should happen when the student's available time is inadequate to complete their work?
*(awaiting discussion)*

### Q37. How should sub-tasks be displayed and interacted with in the UI?
*(awaiting discussion)*

### Q21. Grade projection in MVP?
*(awaiting discussion)*

### Q22. Dark mode?
*(awaiting discussion)*

---

## Architecture (Q23-25)

### Q23. Auto-scrape vs. manual sync?
*(awaiting discussion)*

### Q24. CI/CD timeline?
*(awaiting discussion)*

### Q25. Chrome Web Store publishing timeline?
*(awaiting discussion)*

---

## Taylor's Pivot (Q26-28)

### Q26. How prominent should spiritual/service suggestions be?
*(awaiting discussion)*

### Q27. What does "teaching students" look like in UX?
*(awaiting discussion)*

### Q28. Goals system in MVP or Phase 2?
*(awaiting discussion)*

---

## Scope & Planning (Q29-34)

### Q29. Is the MVP scope categorization right?
*(awaiting discussion)*

### Q30. Pilot timeline?
*(awaiting discussion)*

### Q31. Canvas-only for MVP?
*(awaiting discussion)*

### Q32. Who builds what?
*(awaiting discussion)*

### Q33. Real vs. mock data for testing?
*(awaiting discussion)*

### Q34. How to distribute to pilot users?
*(awaiting discussion)*
