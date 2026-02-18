# MVP Plan — Student Life (Working Title)

> **Goal:** A Chrome extension that helps BYU students see what to work on each day by auto-fetching assignments from Canvas and Learning Suite, estimating time with AI, breaking big items into manageable chunks, and laying it all out in a daily plan.
>
> **Pilot:** ~10 users. Sideloaded or Chrome Web Store unlisted.
> 
> **Previous design work:** All prior brainstorming, Q&A documents, and options analysis are archived in `design/archive/`.
>
> **Target mockup:** See `design/images/image with late.png` — Mon-Sat daily plan with Late/This Week/Coming Up sidebar.

---

## 1. Architecture Overview

```
┌─────────────────────────────────────────────────────┐
│                  Chrome Extension                    │
│                                                      │
│  ┌──────────┐  ┌────────────┐  ┌─────────────────┐  │
│  │ Content   │  │  Storage   │  │  Popup UI       │  │
│  │ Scripts   │──│  (chrome   │──│  (daily plan,   │  │
│  │ (Canvas + │  │  .storage) │  │  fire/ice,      │  │
│  │  LS fetch)│  │            │  │  sub-tasks)     │  │
│  └──────────┘  └────────────┘  └─────────────────┘  │
│       │                               │               │
└───────┼──────────────────────────────┼───────────────┘
        │                              │
        ▼                              ▼
┌───────────────┐            ┌──────────────────┐
│ Canvas API    │            │ GCP Cloud Function│
│ (REST, session│            │ (Google AI)       │
│  cookies)     │            │ - Time estimation │
│               │            │ - Sub-task breakdn│
│ LS Pages      │            │ - Study vs. task  │
│ (inline JSON  │            │   detection       │
│  scraping)    │            └──────────────────┘
└───────────────┘
```

### Key Decisions
- **Content scripts** handle all data fetching (session cookies for auth, bypasses CORS)
- **Auto-scrape on page visit** — no manual sync button. Content scripts detect Canvas/LS pages and fetch automatically
- **GCP Cloud Function** with Google AI APIs for time estimation (not OpenAI). Single service endpoint, secrets via IAM — no Secret Manager needed
- **chrome.storage hybrid** — `sync` for small user data (preferences, +/- adjustments), `local` for assignment/description data (10MB limit, sufficient)
- **LS data stored locally** — scrape it when user visits or lose it. LS has no API to re-fetch on demand

---

## 2. Data Collection

### Canvas
- Fetch via **Canvas REST API** from content scripts with `credentials: 'include'`
- Already tested and working (see `design/archive/sample_api/canvas_assignments.md`)
- Key endpoints: courses, assignments, assignment groups (for category weights)
- No pagination needed for typical course sizes

### Learning Suite
- **Inline JSON scraping** — assignments page embeds `datastore.assignments.reset([...])` and `datastore.categories.reset([...])` in `<script>` tags
- Content script extracts JSON via regex when user visits the assignments page
- Session managed by `PHPSESSID` cookie (2-hour expiry), subsession ID rotates each session
- **Late work data is available**: `allowLateSubmission`, `lateSubmissionLimit`, `latePenalty` fields exist in the LS data
- Full technical details in `scraper/LEARNINGSUITE.md`

### What Gets Stored Per Assignment

> ⚠️ **DECIDE:** Is this data shape right? Review this list against what the scraper is actually pulling. Anything missing that scheduling or the UI will need? Anything here that Canvas/LS doesn't actually provide?

```json
{
  "id": "abc123",
  "source": "canvas|learningsuite",
  "courseId": "...",
  "courseName": "CS 260",
  "title": "Midterm Exam",
  "description": "Covers chapters 1-8...",
  "dueDate": "2026-03-15T14:00:00",
  "points": 100,
  "categoryName": "Exams",
  "categoryWeight": 0.40,
  "categoryTotalPoints": 200,
  "creditHours": 3,
  "submissionType": "online_quiz",
  "submitted": false,
  "estimatedHours": null,
  "type": null,
  "subTasks": null,
  "userTimeAdjustment": 0,
  "latePolicy": null
}
```

### Scraper Status
Taylor has begun building the scraper (`scraper/` folder). Current work includes a JS and Python prototype for Learning Suite extraction. **This is the active first step** — get the right data flowing before building anything else.

---

## 3. AI Service (GCP Cloud Function)

### Single Prompt, Multiple Outputs
One API call per assignment returns all of:
1. **Time estimate** (hours) — how long this assignment should take
2. **Type detection** — `"study"` (exam/quiz) vs `"completion"` (homework/paper/project)
3. **Sub-task breakdown** — if the assignment should be spread across days

> ⚠️ **DECIDE:** What Google AI model to use? (Gemini Flash for cheap + fast, Gemini Pro for quality?) The prompt design is a big deal — it determines whether the AI returns useful sub-tasks or garbage. You should write/test the prompt yourself with real assignments before committing.

### Sub-Task Format
Flat list of steps with individual time estimates and sequential dependencies. **No single chunk should exceed 3 hours.**

> ⚠️ **DECIDE:** Should the AI always break things into sub-tasks, or only when the total exceeds some threshold (e.g., >3 hours)? A 1-hour homework probably doesn't need sub-tasks. What's the cutoff?

```json
{
  "estimatedHours": 8,
  "type": "study",
  "subTasks": [
    { "title": "Review chapters 1-4", "hours": 2, "dependsOn": null },
    { "title": "Review chapters 5-8", "hours": 2, "dependsOn": 0 },
    { "title": "Practice problems", "hours": 2, "dependsOn": 1 },
    { "title": "Final review", "hours": 2, "dependsOn": 2 }
  ]
}
```

For a big paper:
```json
{
  "estimatedHours": 7,
  "type": "completion",
  "subTasks": [
    { "title": "Research sources", "hours": 1.5, "dependsOn": null },
    { "title": "Outline", "hours": 1, "dependsOn": 0 },
    { "title": "Draft", "hours": 2.5, "dependsOn": 1 },
    { "title": "Revise and edit", "hours": 2, "dependsOn": 2 }
  ]
}
```

### Input to AI
Send: title, description, submission type, points, course name (and optionally category). All cached once per course — cost scales with courses, not users.

### Cost
~$0.001–0.005 per assignment. For 10 users, total cost is negligible. At scale, cache by course fingerprint so one estimation call serves all students in the same section.

---

## 4. Scheduling Algorithm

### Daily Time Calculation
1. Estimate time for all assignments due this week (including sub-tasks)
2. Divide total hours by **6** (no Sundays)
3. That quotient is the **daily time budget**

> ⚠️ **DECIDE:** The mockup shows "Hours this week: 28" (so ~4.7 hrs/day). Is dividing evenly by 6 right, or should students set their own per-day availability (e.g., more time on Saturday, less on Monday)? For MVP, even split is simpler — but the +/- buttons on each day effectively let students override this. Is that enough?

### Placing Tasks Into Days

**Step 1: Place study tasks first.** Exam sub-tasks get scheduled across available days before the exam date, spread out for spacing. These are **hard reservations** — they don't get bumped.

> ⚠️ **DECIDE:** How far in advance should study scheduling start? The old plan said 2 weeks with a 40/60 phase split — but you flagged that as arbitrary. For MVP, a simpler rule might work: just spread study sub-tasks evenly across available days before the exam. Pick the specific rule before implementing.

**Step 2: Fill remaining time by priority.** Run the priority formula on all non-study tasks. Starting from the earliest day, fill with highest-priority tasks first until the daily budget is used up. Move to the next day.

**Step 3: Handle overflows.** If a task doesn't fit in the remaining time for a day:
- **Split it across days** — do what fits today, continue tomorrow
- Sub-task chunks with `dependsOn` must be placed in order and before the final due date

**Step 4: Redistribute if unbalanced.** If one day ends up needing significantly more time than others (>20% above average), redistribute:
- Shave from surrounding days to balance
- If any task drops below ~75% of its estimated time, show a warning

> ⚠️ **DECIDE:** The redistribution logic is the trickiest part of the algorithm. When shaving time, do you shave equally from all other days? Proportionally? Only from lowest-priority tasks? What's exempt from shaving (study hard slots)? This needs concrete rules before implementation — write pseudocode or work through a specific example.

### Priority Formula
```
priority = (estimated_hours / available_hours_until_due) × category_weight × (points / category_total_points) × credit_hours
```
- Score ≥ 1.0 → 🔥🔥🔥 (not enough time)
- Overdue items get pulled out of normal ranking, displayed separately with max urgency
- Students can **check off** or **ignore** overdue items to dismiss them

> ⚠️ **DECIDE:** Does this formula actually need all 4 factors for MVP? The simpler `estimated_hours / available_hours_until_due` (Option A) might be good enough to ship and test. More factors = more things that can produce weird rankings. Consider starting with Option A and adding complexity only if rankings feel wrong during the pilot.

### Open Tuning Questions
> These values are starting points. Will adjust based on real usage during the pilot.
- 75% threshold for "shaved too much" warning
- 20% tolerance before redistribution triggers
- Whether all task types can meaningfully split (minimum chunk size?)
- How to rank between multiple overdue items (grade impact? how overdue?)

---

## 5. Popup UI

### Layout
The popup shows a **weekly plan** — Mon through Sat with tasks listed under each day, plus a sidebar with Late / This Week / Coming Up sections (see `design/images/image with late.png`).

> ⚠️ **DECIDE:** The mockup shows the full week + sidebar all at once. That's a lot of content for a popup (~600×400px). Do you show all 6 days at once (scrollable), or focus on today with the ability to swipe/tab to other days? The mockup suggests showing everything — try it and see if it fits.

### Core Elements
- **Daily task list** — each item shows: assignment title, estimated time (matching mockup format: "Calculus HW1 (3hrs)")
- **Sub-tasks** appear as individual items in the daily list (e.g., "Religion Rough draft (2 hrs)" and "Religion Polish draft (1 hr)" on different days)
- **Progress bar** beneath sub-tasks showing how far through the parent assignment
- **Click on a sub-task** → highlights all sibling sub-tasks from the same parent
- **+/− stepper buttons** on each day to adjust how many hours the student can spend
- **Sidebar sections:** Late (overdue items), This Week (all assignments due this week with day + hours), Coming Up (next week's big items)
- **"Hours this week: X"** total at the bottom
- **Warnings** when shaving pushes tasks below threshold

> ⚠️ **DECIDE:** The mockup doesn't show fire/ice indicators — just plain text with hours. Do you still want fire/ice urgency colors (🔥/🧊) on each item, or is the ordering + Late section enough to communicate urgency? Keep it simple for MVP if ordering alone is sufficient.

### Interaction
- Check off tasks as done
- +/− to adjust daily time
- Click to expand sub-task context
- Dismiss/reschedule overdue items

### Deferred (Not MVP)
- Grade projection
- Dark mode
- Goals system
- Spiritual/service suggestions (indirectly present through helping students manage time, but no visible feature)

---

## 6. What Happens When Things Go Wrong

### Student misses a task
**Flag and ask.** Show what was missed with options: reschedule, skip, or mark done. Student stays in control. Don't silently sweep it away — the "teach, don't automate" philosophy means making them see it and decide.

> ⚠️ **DECIDE:** What triggers "missed"? Does it check at midnight? When they open the popup the next day? This needs a concrete mechanism — probably: when the popup opens, compare today's date to the plan and surface anything from yesterday that wasn't checked off.

### Not enough time for everything
Show a warning: "You have X hours of work and Y hours available." Surface the gap, let the student decide what to cut. Don't auto-drop anything.

> ⚠️ **DECIDE:** Where does this warning appear? Banner at the top of the popup? Inline on the day that overflows? And what counts as "available hours" — is it the daily budget × remaining days, or does the student set this somewhere?

### Late work
Include late/overdue assignments in the plan — they still need time estimates and scheduling. Show late policy info from Canvas/LS when available (LS has `allowLateSubmission`, `latePenalty` fields). Save incorporating late policy into priority calculations for a future iteration.

---

## 7. Build Phases

### Phase 1: Data Pipeline (In Progress)
- [ ] Finish Learning Suite scraper — extract assignments, categories, scores from inline JSON
- [ ] Build Canvas content script — fetch assignments, assignment groups, submissions via REST API
- [ ] Store results in `chrome.storage.local`
- [ ] Verify data shape covers all fields needed for AI + scheduling

### Phase 2: AI Service
- [ ] Set up GCP Cloud Function (Google AI)
- [ ] Design prompt: title + description + submission type + points → time estimate + type + sub-tasks
- [ ] Test with real assignment data from Phase 1
- [ ] Store AI results back into local storage alongside assignment data
- [ ] Implement +/− override for time estimates

### Phase 3: Scheduling Engine
- [ ] Implement priority formula
- [ ] Implement daily time budget calculation (total / 6)
- [ ] Implement study-first placement + priority fill
- [ ] Handle task splitting, dependency ordering, redistribution
- [ ] Generate the daily plan data structure

### Phase 4: Popup UI
- [ ] Build the daily plan view
- [ ] Fire/ice urgency indicators
- [ ] Sub-task progress bars + click-to-highlight
- [ ] +/− daily time adjustment
- [ ] Overdue section
- [ ] Warning indicators for time-crunched tasks
- [ ] Check-off / dismiss interactions

### Phase 5: Integration & Pilot
- [ ] End-to-end flow: visit Canvas/LS → data scraped → AI estimates → schedule generated → popup shows plan
- [ ] Test with real data (Taylor + wife)
- [ ] Generate mock data for edge case testing
- [ ] Distribute to 10 pilot users (sideload or unlisted Web Store)

---

## 8. Technical Stack

| Component | Technology |
|-----------|-----------|
| Extension runtime | Chrome Extension Manifest V3 |
| Data fetching | Content scripts (session-cookie auth) |
| Storage | `chrome.storage.local` + `chrome.storage.sync` |
| AI service | GCP Cloud Function + Google AI APIs |
| Popup UI | HTML/CSS/JS in popup (no framework for MVP) |
| CI/CD | Not needed for MVP |

---

## 9. Scope Boundaries

### In MVP
✅ Auto-fetch assignments from Canvas + Learning Suite  
✅ AI time estimation + sub-task breakdown (no chunk > 3hrs)  
✅ Priority formula with fire/ice indicators  
✅ Daily plan in popup with +/− time controls  
✅ Sub-task progress bars and click-to-highlight  
✅ Overdue items displayed and actionable  
✅ Late items included with time estimates  
✅ Flag-and-ask for missed tasks  

### Not in MVP (Phase 2+)
❌ Grade projection  
❌ Dark mode  
❌ Goals/spiritual/service features  
❌ Late policy incorporated into priority math  
❌ Building block assignment detection  
❌ CI/CD pipeline  
❌ Chrome Web Store publishing (after pilot)  
❌ Backend database / cross-user caching  
