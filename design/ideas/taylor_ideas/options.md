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

Exams → study sessions, research papers → outline/draft/revise, group projects → coordination steps.

**Options:**
- **Single estimate** — AI returns one number (e.g., "6 hours"). Simple, but hides how to spread work across days.
- **Sub-task breakdown** — AI returns steps with individual estimates (e.g., "outline: 1hr, draft: 3hr, revise: 2hr"). More useful for planning, costs more tokens.
- **Hybrid** — single estimate by default, user can tap "break down" for sub-tasks on specific assignments.
- **Rule-based detection** — auto-break-down exams and high-point assignments, single estimate for small tasks.

**Things to consider:**
- Sub-tasks are more useful if you eventually build a weekly planner that distributes work across days
- Breaking down exams into study sessions across multiple days is a different problem than breaking a paper into steps
- More sub-tasks = more items in the UI = potential clutter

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

### Q19. Popup vs. new tab vs. hybrid?

**Options:**
- 
- 
- 

### Q20. Weekly plan distribution algorithm?

**Options:**
- 
- 
- 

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

**Options:**
- 
- 
