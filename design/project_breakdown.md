# Student Life — Project Breakdown & Open Questions

> **Purpose:** Synthesize all existing ideas (Michael's overview, Taylor's pivot + plan + brainstorm, prototype repo) into a structured breakdown with research areas and open questions, ready for team review.
>
> **Date:** February 10, 2026

---

## Table of Contents
1. [Vision Alignment](#1-vision-alignment)
2. [Data Collection (Canvas & Learning Suite)](#2-data-collection-canvas--learning-suite)
3. [Storage Layer](#3-storage-layer)
4. [AI Time Estimation Service](#4-ai-time-estimation-service)
5. [Worth / Priority Calculation (Local)](#5-worth--priority-calculation-local)
6. [UX & Interface](#6-ux--interface)
7. [Chrome Extension Architecture](#7-chrome-extension-architecture)
8. [Taylor's Pivot Integration](#8-taylors-pivot-integration)
9. [MVP Scope Discussion](#9-mvp-scope-discussion)
10. [Summary of Open Questions](#10-summary-of-open-questions)

---

## 1. Vision Alignment

Taylor's pivot reframes the product around **BYU's four educational aims** — Spiritually Strengthening, Intellectually Enlarging, Character Building, and Leading to Lifelong Learning & Service. The core principle: **don't outsource agency; close the gap between intentions and reality.**

Michael's overview focuses on the practical tool: a Chrome extension that shows assignments with fire/ice urgency signals, AI-estimated time, and a suggested weekly plan.

**These complement each other.** The practical tool (Michael) is the vehicle; the philosophy (Taylor) shapes *how* we build it — teaching students to manage time rather than doing it for them.

### Open Questions
1. **How much of Taylor's "teach, don't automate" philosophy should be visible in the MVP UX?** Should we show learning tips alongside the assignment list, or is the plan itself the "teaching"?
2. **Is the product name "Student Life" final?** Taylor's vision is broader than an assignment tracker — does the name fit or limit the MVP?
3. **Target audience for MVP: all BYU students, or specifically students who are behind?** Taylor's First MVP targets "students who have fallen behind" first.

---

## 2. Data Collection (Canvas & Learning Suite)

This is the most technically complex area and needs the most upfront research before committing to an approach.

### Canvas Data Access — Three Options Under Consideration

Taylor's brainstorm explored these thoroughly. Before building, we need to **validate** which approach actually works.

#### Option A: Session-Based API Calls (Hypothesis to Test)
The idea: make Canvas REST API calls from the extension using the user's existing browser session cookies — no token needed.

```javascript
fetch('https://byu.instructure.com/api/v1/courses?enrollment_state=active', {
  credentials: 'include'
})
```

**Why it's appealing:** No token generation, no privacy concerns, no user setup.

**What needs to be researched:**
- Does this actually work from an extension service worker or popup with `host_permissions`? The extension has elevated cross-origin privileges, but Canvas may reject session-cookie-based API requests.
- Does Canvas set `SameSite` cookie attributes that would block this from a non-Canvas origin?
- Does the response include CSRF protection that blocks non-browser-originated requests?
- How does this behave when the session expires mid-use?

> **🔬 Research Task:** Build a minimal test extension that makes one Canvas API call using `credentials: 'include'` and report what happens. Try from both popup context and service worker context.

#### Option B: User-Generated API Token
User generates a Canvas API token from their Canvas settings and pastes it into the extension.

**What needs to be researched:**
- What scope does a user-generated token have? Can students generate them, or is this admin-only?
- Is there a way to request a scoped/limited token (read-only, limited to specific data)?
- What are the real FERPA/privacy implications of the extension storing an API token?
- How long do tokens last? Can they be revoked?

> **🔬 Research Task:** Log into Canvas as a student, try generating an API token from Account → Settings. Document the process and what the token can access.

#### Option C: DOM Scraping via Content Scripts (What the prototype does now)
The [existing prototype](https://github.com/tchris43/Student_life/) uses CSS selectors to scrape assignment data from Canvas pages.

**What needs to be researched:**
- How stable are Canvas's CSS selectors? How often does Canvas update its frontend?
- What pages need to be visited to get *all* the data we need (assignments, grades, submissions)?
- Can we get everything from the assignment list page, or do we need to visit individual assignment pages?
- What data is visible on the page vs. only accessible via API?

> **🔬 Research Task:** Document the essential data fields we need and, for each one, whether it's visible in the Canvas DOM and what selectors could extract it. Create a selector map.

### Learning Suite

Learning Suite has **no public API**. BYU's Developer Portal (`developer.byu.edu`) offers a Persons API but it requires Data Sharing Agreements and doesn't expose course/assignment data.

**What needs to be researched:**
- What's the actual timeline for Learning Suite retirement? Months or years?
- What pages on Learning Suite contain the data we need (assignments, due dates, grades)?
- What does the DOM structure look like? Is it server-rendered (stable selectors) or SPA (dynamic)?
- Are there any undocumented internal APIs that Learning Suite uses (visible in browser DevTools Network tab)?

> **🔬 Research Task:** Open Learning Suite in DevTools, navigate through a course's assignments/grades pages, and document: (a) the DOM structure, (b) any XHR/fetch requests the page makes internally, (c) what data is available.

### MyMap Integration

Michael mentions using MyMap (`mymap.byu.edu`) to detect which courses are in Canvas vs. Learning Suite.

**What needs to be researched:**
- Does MyMap show which LMS each course uses?
- What does the MyMap schedule page look like in terms of DOM structure?
- Is there a simpler way to detect this (e.g., a Canvas API endpoint that lists enrolled courses)?

> **🔬 Research Task:** Visit MyMap while logged in, inspect the schedule page, and document what data is available and how it's structured.

### API Endpoints to Investigate (if session-based or token-based API works)

| Endpoint | Data | Priority | Notes |
|----------|------|----------|-------|
| `GET /courses?enrollment_state=active` | Course list | Essential | Does it include credit hours? |
| `GET /courses/{id}/assignments` | Assignment names, due dates, points | Essential | Paginated? |
| `GET /courses/{id}/enrollments?user_id=self` | Current grade | Essential | |
| `GET /users/self/submissions?include[]=assignment` | Submission status, scores | Essential | How much data? |
| `GET /courses/{id}/assignment_groups` | Weighted categories | Important | For priority calc |
| `GET /courses/{id}/assignments/{id}` | Full description | Nice-to-have | For AI estimation |

> **🔬 Research Task:** Using the Canvas API docs and/or a test API call, verify what each endpoint returns, whether pagination is needed, and whether credit hours are included.

### Open Questions
4. **Has anyone tested session-based Canvas API calls from a Chrome extension?** Taylor's Implementation.md says "✅ Test session-based API fetch in browser console" — was this done? What were the results?
5. **How much effort should go into Learning Suite support?** If it's being retired soon, should MVP be Canvas-only?
6. **Canvas API pagination:** API paginates results. Do we need multi-page handling for typical students (4-6 courses)?
7. **Rate limiting:** Canvas allows ~700 requests/hour. Likely fine for us, but should we implement backoff?
8. **Should data fetching happen from the service worker, popup, or content script?** Each has different capabilities and lifecycle constraints.

---

## 3. Storage Layer

Taylor's brainstorm evaluated this well (Options A-D). The plain objects approach seems sound, but there are still research questions.

### Proposed Data Structure (from Taylor's Implementation.md)
```javascript
{
  courses: [
    { id, name, creditHours, currentGrade, desiredGrade }
  ],
  assignments: [
    { id, title, dueDate, pointsPossible, score, status, courseId, courseName, timeEstimate }
  ],
  availability: {
    monday: 2, tuesday: 2, wednesday: 2, thursday: 2,
    friday: 2, saturday: 3, sunday: 3
  },
  lastSyncTime: "2026-02-10T..."
}
```

### `chrome.storage.local` vs `chrome.storage.sync`

| Feature | `local` | `sync` |
|---------|---------|--------|
| Size limit | ~10 MB | ~100 KB |
| Cross-device | No | Yes (if signed into Chrome) |
| Privacy | Device only | Goes through Google servers |

### Areas for Additional Research
- **Storage size:** How much data does a typical student's course load produce? With 5 courses × 30 assignments each = 150 assignments — how big is that as JSON? Does it fit in `sync`'s 100KB limit?
- **FERPA implications:** Is storing scraped course data (grades, assignments) in browser storage a FERPA concern? The student owns this data and is choosing to store it locally. But we should understand the official stance.
- **Data lifecycle:** What happens at semester boundaries? Do we auto-detect course end dates and clean up?
- **Schema migration:** If we change the data shape later, how do we handle existing users' stored data?

> **🔬 Research Task:** Estimate the JSON size of a realistic student's data (5 courses, 150 assignments with all fields populated). Determine if `chrome.storage.sync` is viable or if `local`-only is the way to go.

### Open Questions
9. **`local` vs `sync` vs hybrid?** Maybe store settings (availability, preferences) in `sync` and bulky data (assignments) in `local`?
10. **How does the user set "desired grade" per course?** When in the flow? Onboarding? Per-course detail view?
11. **Should we store assignment descriptions?** They can be large (HTML) and push up storage size, but they're needed for AI estimation.

---

## 4. AI Time Estimation Service

The extension needs a cloud backend to call OpenAI (or similar). The API key can never be shipped in the extension — anyone can extract it.

### Architecture Options to Evaluate

| Option | Free Tier | Billing Model | Notes |
|--------|-----------|---------------|-------|
| Cloudflare Workers | 100K req/day | CPU time only | Doesn't bill for I/O wait |
| Google Cloud Functions | 2M invocations/month | Wall time | Familiar (Michael has used GCF) |
| Vercel Edge Functions | 100 GB-hours | CPU time | |
| Supabase Edge Functions | 500K invocations/month | Included | Could pair with Supabase DB later |

### Areas for Additional Research
- **Model selection:** GPT-3.5-turbo (~$0.002/assignment) vs. GPT-4 (~$0.03/assignment) vs. Claude Haiku vs. open-source models. How accurate are cheap models at estimating homework time?
- **Prompt engineering:** What prompt structure produces the best time estimates? Need to test with real assignment descriptions.
- **Batching strategy:** Send one assignment at a time vs. batch 5-10? Batching saves on overhead but risks token limits.
- **Output format:** Just a number? A range? Structured JSON with confidence? Need to balance usefulness vs. token cost.
- **Cost modeling:** At scale (100, 1000, 10000 users), what would each hosting option actually cost?
- **Security:** How do we prevent abuse of our AI proxy? Rate limiting by what identifier? Extension ID? IP? User account?
- **Caching:** If two students have the same assignment, can we cache the estimate? Privacy implications?
- **Fallback:** What happens when the AI service is down? Rule-based estimation? Or just show "estimate unavailable"?

> **🔬 Research Task:** Create a test prompt with 5 real Canvas assignment descriptions and run it through GPT-3.5-turbo and GPT-4. Compare quality and cost. Document the prompt and results.

> **🔬 Research Task:** Deploy a "hello world" Cloudflare Worker and a Google Cloud Function. Compare the developer experience and understand the deployment model.

### Exam/Test Detection

Tests need *study time* estimates, not completion time. This is a distinct problem.

**What needs to be researched:**
- Can we reliably detect exams from title + submission type + point value?
- Should the AI handle this distinction, or should we have rule-based detection that changes the prompt?
- How should study time be broken into sessions? (e.g., 5 hrs study → 1 hr/day for 5 days before exam)

### Open Questions
12. **Who pays for OpenAI costs?** For 10 pilot users it's ~$1 total (absorb it). But what's the plan at scale?
13. **Automatic vs. on-demand estimation?** Auto is better UX but costs more.
14. **User override:** Taylor notes users should adjust AI estimates. What's the UX for that?
15. **Should time estimates include "buffer" time?** Taylor's pivot mentions unrealistic planning. Should estimates be padded?
35. **Should the AI break complex assignments into sub-tasks?** Exams need study sessions, research papers need outline/draft/revise steps, group projects need coordination. Should the AI return a single time estimate, or break it into sub-tasks with individual estimates? How does this interact with the weekly plan?

---

## 5. Worth / Priority Calculation (Local)

Michael specifies this should be calculable locally without AI.

### Factors to Consider

- **Points weight:** Normalize by max points in course
- **Category weight:** If weighted categories are available from Canvas
- **Credit hours:** Scale by course credit load
- **Urgency:** Time until due date
- **Grade impact:** How much would this assignment move the needle on their grade?

### Areas for Additional Research
- **Canvas assignment groups:** Does the `GET /courses/{id}/assignment_groups` endpoint return weighting information? If so, we can calculate true grade impact.
- **Grade projection math:** Given current grade, weighted categories, and remaining assignments, can we project "if you get X% on this assignment, your grade goes from B to B+"? What formula?
- **Late work detection:** Can we determine from Canvas data whether an overdue assignment still accepts submissions? Is there a `late_policy` field?
- **Existing priority algorithms:** Are there academic papers or tools that have solved student assignment prioritization? What approaches do existing student planners (Todoist, Notion, MyStudyLife) use?

> **🔬 Research Task:** Look at the Canvas API docs for `assignment_groups` and `late_policy`. Document what fields are available for priority/impact calculation.

> **🔬 Research Task:** Survey 2-3 existing student planner apps and document how they prioritize tasks. What can we learn?

### Fire & Ice UX Mapping

The priority score needs to map to Michael's fire/ice visual concept:
- 🔥🔥🔥 **On Fire:** Overdue or due today, high worth
- 🔥 **Heating Up:** Due within 3 days
- 🧊 **Cool:** Due within a week, manageable
- ❄️ **Ice Cold:** Due in 7+ days

**Research needed:** What thresholds feel right? This probably needs user testing during the pilot.

### Open Questions
16. **What is the right priority formula?** Need to prototype and test with real student data.
17. **Special treatment for overdue assignments?** Help students triage — some missed assignments aren't worth doing.
18. **Can we detect late work policies from Canvas?** Or should users manually flag which overdue assignments are recoverable?

---

## 6. UX & Interface

### MVP: Popup-Based (from Michael's overview)

The entire MVP experience lives in `popup.html`. Based on Taylor's mockup image and welcome screen sketch:

**Onboarding Wizard:** Welcome screen with "Connect Canvas" / "Connect LS" / "Connect MyMap" steps

**Main Dashboard:** Weekly plan (Mon-Sat) with assignments + time estimates, "This Week" sidebar, "Coming Up" section, fire/ice visual indicators, +/- buttons per day for hours

### Areas for Additional Research
- **Popup size constraints:** Chrome popup max is approximately 800×600px. Taylor's Implementation.md mentions 900×1200 — that won't fit. What are the actual limits? Should we open as a new tab instead?
- **UX patterns in similar extensions:** What do tools like Todoist, Momentum, or other productivity Chrome extensions look like? How do they handle limited popup space?
- **Fire/ice visual design:** What visual language best communicates urgency? Color? Animation? Iconography? Should we prototype a few options?
- **Accessibility:** Can fire/ice indicators work for colorblind users? Do we need alternative indicators (icons, text labels)?
- **CSS frameworks vs. vanilla:** For a popup with this much UI, is vanilla CSS manageable? Would a minimal CSS framework (e.g., Pico CSS) speed up development without adding bloat?

> **🔬 Research Task:** Install 2-3 popular productivity Chrome extensions and document their popup UX patterns — size, layout, navigation, how they handle density.

> **🔬 Research Task:** Create 2-3 quick visual mockups (even hand-drawn) showing fire/ice treatment options. Get feedback from potential users.

### Open Questions
19. **Popup vs. new tab vs. hybrid?** Popup is convenient but constrained. A "full dashboard" tab would give more room. Both?
20. **How should the weekly plan algorithm distribute work?** Evenly? Front-load urgent items? Research needed on scheduling algorithms.
21. **Grade projection in MVP?** "If you complete these missing assignments, your grade goes from B to B+." Is this MVP scope?
22. **Dark mode?** System-preference detection? Or pick one and iterate?

---

## 7. Chrome Extension Architecture

### Folder Structure (per Michael's request — extension in its own folder)

```
student-life/
├── extension/              ← Self-contained, shippable
│   ├── manifest.json
│   ├── popup.html / .js / .css
│   ├── background.js       ← Service worker
│   ├── content-canvas.js
│   ├── content-ls.js
│   ├── content-mymap.js
│   ├── lib/                 ← Shared modules
│   └── icons/
├── backend/                 ← AI proxy service
├── design/                  ← Design docs (existing)
├── test/
└── README.md
```

### Areas for Additional Research
- **Manifest V3 service worker lifecycle:** Service workers can be terminated after ~30 seconds of inactivity. If a Canvas API sync takes multiple sequential requests, can it be interrupted? How do other extensions handle long-running tasks?
- **Module system:** Can we use ES modules in MV3? Or do we need to bundle? What's the simplest build setup (if any) for a Chrome extension?
- **Content script vs. service worker fetch scope:** There are important differences in what each context can do (cookies, cross-origin, DOM access). We need a clear understanding of which capabilities live where.
- **Testing Chrome extensions:** What's the best approach? Jest with mocked Chrome APIs? Manual testing? Any frameworks purpose-built for extension testing?

> **🔬 Research Task:** Read the Chrome Extension MV3 migration guide and service worker lifecycle docs. Document the key constraints and how they affect our architecture.

> **🔬 Research Task:** Find 2-3 open-source Chrome extensions with similar complexity. Study their architecture and build setup.

### Open Questions
23. **Auto-scrape on page visit vs. manual "Sync" button?** Auto is seamless but does unsolicited work.
24. **When to set up CI/CD for packaging?** After pilot? Or is having a reproducible build worth doing early?
25. **Chrome Web Store publishing timeline?** After 10-user pilot? What's the review process like?

---

## 8. Taylor's Pivot Integration

Taylor's pivot adds concepts beyond the basic assignment tracker that should be evaluated for MVP inclusion.

### Goals System
- Students set hours they'll dedicate to secular learning
- Possibly correlating goals for spiritual learning and service
- Weekly plan uses these goals to distribute work

**Research needed:** How is this different from the "availability" stepper? Is the distinction between "how much time I *have*" vs. "how much time I *commit to*" meaningful to users?

### Devotional & Service Suggestions
- Suggest attending BYU devotional/forum in the weekly plan
- Suggest service opportunities

**Research needed:** How do other BYU apps handle spiritual/service integration? Would this feel natural or forced? Should it be opt-in?

### Catching Up & Current Grade
- Current grade vs. desired grade analysis
- Missing assignment recovery suggestions
- Late work policy detection

**Research needed:** This overlaps with Section 5 (priority calculation). How sophisticated does grade projection need to be? What Canvas data enables this?

### Open Questions
26. **How prominently should spiritual/service suggestions appear?** Core feature or subtle addition?
27. **What does "teaching students" look like in UX?** Tooltips? Tips section? Occasional nudges?
28. **Should the goals system be in MVP or Phase 2?** The availability stepper covers the basic need.

---

## 9. MVP Scope Discussion

Rather than prescribing a final MVP scope, here's a categorization to discuss:

### Likely MVP (needed for the tool to be useful)
- Chrome extension with popup UI
- Canvas data collection (via whichever approach we validate)
- Assignment list with due dates, points, status
- Some form of urgency indication (fire/ice)
- Local storage of data
- Manual sync trigger

### Under Discussion (valuable but may increase scope significantly)
- AI time estimation (requires backend)
- Weekly plan generation (requires scheduling algorithm)
- Desired grade + grade gap analysis
- Availability input (+/- hours per day)
- Onboarding wizard
- Worth/priority formula

### Likely Post-MVP
- Learning Suite support
- MyMap integration
- Study tips and deep learning suggestions
- Plan regeneration when tasks are missed
- Actual vs. estimated time tracking
- Spiritual/service goals
- Cross-device sync
- Chrome Web Store publishing

### Open Questions
29. **Is this categorization right?** What must be in the 10-user pilot?
30. **Timeline: when is the pilot?** This determines how much we can build.
31. **Canvas-only for MVP?** Given LS retirement, this seems sensible.
32. **Who is building what?** Division of work between Taylor and any other contributors?
33. **Testing strategy:** Real Canvas data from day one, or mock data first?
34. **How will pilot users install it?** Side-loading via .zip or Chrome Web Store unlisted?

---

## 10. Summary of Open Questions

### Vision (Q1-3)
1. How much "teach, don't automate" philosophy in MVP UX?
2. Is "Student Life" the final name?
3. Target: all students or struggling students first?

### Data Collection (Q4-8)
4. Has session-based Canvas API been tested from an extension?
5. Canvas-only for MVP given LS retirement?
6. Canvas API pagination needed?
7. Rate-limit backoff needed?
8. Service worker vs. popup vs. content script for fetching?

### Storage (Q9-11)
9. `local` vs `sync` vs hybrid?
10. When/how does user set desired grade?
11. Store assignment descriptions (large) for AI, or fetch on demand?

### AI Service (Q12-15)
12. Who pays for OpenAI costs at scale?
13. Automatic vs. on-demand estimation?
14. User override UX?
15. Should estimates include buffer time?
35. Should the AI break complex assignments into sub-tasks (study sessions, paper drafts, etc.)?

### Priority (Q16-18)
16. What's the right priority formula? Needs prototyping.
17. Special treatment for overdue work?
18. Can we detect late work policies?
38. How should exams/quizzes be scheduled differently from completion assignments (spaced study)?
39. How should the schedule adjust when a student misses or skips a planned task?

### UX (Q19-22, Q36)
19. Popup vs. new tab vs. hybrid?
20. Weekly plan distribution algorithm?
21. Grade projection in MVP?
22. Dark mode?
36. What should happen when the student's available time is woefully inadequate to complete their assignments?
37. How should sub-tasks (from AI breakdown) be displayed and interacted with in the UI?
40. What happens when a task's estimated time doesn't fit in the remaining schedule?
41. What happens when daily allotments fill up and lower-priority tasks miss their deadlines?

### Architecture (Q23-25)
23. Auto-scrape vs. manual sync?
24. CI/CD timeline?
25. Chrome Web Store publishing timeline?

### Taylor's Pivot (Q26-28)
26. How prominent should spiritual/service suggestions be?
27. What does "teaching students" look like in UX?
28. Goals system in MVP or Phase 2?

### Scope & Planning (Q29-34)
29. Is the MVP scope categorization right?
30. Pilot timeline?
31. Canvas-only for MVP?
32. Who builds what?
33. Real vs. mock data for testing?
34. How to distribute to pilot users?

---

## Research Tasks Summary

These are concrete things to investigate before committing to implementation:

| # | Task | Owner | Area |
|---|------|-------|------|
| R1 | Build minimal test extension making one Canvas API call with `credentials: 'include'`. Test from popup and service worker. | | Data |
| R2 | Log into Canvas as a student, generate an API token, document process & scope. | | Data |
| R3 | Document essential data fields and whether each is in Canvas DOM or API-only. Create selector map. | | Data |
| R4 | Open Learning Suite in DevTools, document DOM structure and any internal XHR requests. | | Data |
| R5 | Visit MyMap, inspect schedule page, document available data. | | Data |
| R6 | Verify Canvas API endpoint responses, pagination, and whether credit hours are included. | | Data |
| R7 | Estimate JSON size of a realistic student's data. Test `sync` vs `local` limits. | | Storage |
| R8 | Test prompt with real assignment descriptions through GPT-3.5 & GPT-4. Compare quality and cost. | | AI |
| R9 | Deploy a "hello world" to Cloudflare Workers and Google Cloud Functions. Compare DX. | | AI |
| R10 | Look up Canvas API docs for `assignment_groups` and `late_policy` fields. | | Priority |
| R11 | Survey 2-3 student planner apps. Document prioritization approaches. | | Priority |
| R12 | Install 2-3 productivity Chrome extensions. Document popup UX patterns. | | UX |
| R13 | Create quick fire/ice visual mockups. Get feedback. | | UX |
| R14 | Read MV3 service worker lifecycle docs. Document constraints. | | Architecture |
| R15 | Find 2-3 open-source Chrome extensions. Study architecture and build setup. | | Architecture |
