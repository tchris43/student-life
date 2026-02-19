# RAG-Powered Study Planner — Snap-shot

## Vision

The mockup ([image with late.png](file:///c:/Users/taych/projects/student-life/design/images/image%20with%20late.png)) is the north star: a Mon–Sat weekly view where the student sees **only the _real work_ they need to do**, not every Canvas checkbox. Each item shows up as a time block (30 min – 3 hrs, in 30-min increments) on the day it should be done.

The **core insight** driving this redesign: the Canvas/LS assignment is often _not_ the work. A Canvas quiz might say "how many hours did you spend?" while the _actual_ homework is "spend 3 hours researching RAG." We need AI that understands the _course context_ to:

1. **Identify the real work** (not the submission artifact)
2. **Estimate time accurately** (using syllabus, lecture topics, and course materials — not just a title)
3. **Decompose large items** (research paper → research + draft + edit; test → study sessions after relevant coursework)
4. **Place work in the right week** (don't get ahead of lectures, don't fall behind)

---

## Why the Old Approach Falls Short

Looking at the real scraped data, the problem is clear:

| Assignment (from `ls_data.json`) | Description | Problem |
|---|---|---|
| "Study 7" (C S 393) | _(empty)_ | AI has zero context — what should they study? |
| "Mock Interview 8 Report" | "Who did you do your mock interview with? How did it go?" | The _submission_ is a 5-min form; the _work_ is a 1-hr mock interview |
| "Topic Exam (OA) - Graphs (Report)" | "Which attempt did you pass on?" | Submission is trivial; real work is hours of LeetCode practice |

And from Canvas (`canvas_catalog.json`): C S 240 has Chess phases, C S 260 has startup deliverables — multi-week projects that need semester-level decomposition. The AI can't do this from a title alone.

---

## The RAG Approach

### How It Works

```mermaid
graph TD
    A["Scrape Course Content"] --> B["Vectorize into DB"]
    B --> C["For each assignment..."]
    C --> D["Retrieve relevant context<br/>(syllabus sections, module topics,<br/>nearby assignments, resources)"]
    D --> E["AI Analysis"]
    E --> F["Output: Real work description,<br/>time estimate, sub-tasks,<br/>target week"]
    F --> G["Priority Scheduler"]
    G --> H["Weekly Plan UI"]
```

For each assignment, the AI gets:
- The assignment itself (title, description, due date, points)
- **Retrieved context**: relevant syllabus sections, the module/topic it belongs to, surrounding lectures, linked resources
- The semester timeline (term start/end, current week)

The AI then returns:
```json
{
  "realWork": "Practice graph problems on LeetCode (BFS, DFS, shortest path)",
  "estimatedHours": 4,
  "timeBlocks": [
    { "title": "Graph traversal practice (BFS/DFS)", "hours": 2 },
    { "title": "Shortest path problems", "hours": 2 }
  ],
  "targetWeek": 5,
  "scheduleAfter": ["Study 6"],
  "uiCategory": "study",
  "skipFromUI": false
}
```

### What Gets Filtered Out

Some assignments should **not** appear in the weekly plan at all:

| Should Schedule | Should Skip |
|---|---|
| "Study 7" → 4 hrs of LeetCode practice | "Mock Interview 8 **Report**" → 5-min form (schedule the _interview_, not the report) |
| Chess Phase 3 → multi-day project work | "Engagement Report" → 2-min survey |
| "Religion Paper" → research + draft + edit | "Mid-Course Survey" → 1 click |
| Biology Test → study sessions spread out | "Student Rating Survey" → end-of-term admin |

The AI decides this via `skipFromUI: true/false` and `uiCategory` (study / completion / admin).

---

## Scraper Evaluation: Are We Ready?

### Canvas — Current State

| What We Scrape | Status | Sufficient for RAG? |
|---|---|---|
| Courses (active, enrolled) | ✅ `getCourses()` | ✅ Yes |
| Assignment groups + assignments + submissions | ✅ `getAssignmentGroups()` | ✅ Yes |
| Syllabus body (HTML) | ✅ via `include[]=syllabus_body` | ✅ Yes |
| Modules + items | ✅ `canvas_catalog.mjs` tested | ⚠️ Need to integrate into `canvas_api.js` |
| Individual page content | ❌ Not scraped | ❌ **Needed** — pages contain lecture notes, instructions |
| Files | ❌ 403 for most courses | ⚠️ Walk modules instead |

**Canvas Gaps to Fill:**
1. **Module walker** — fetch each Page item's HTML body from Modules (the content is where the real instructions live)
2. **Page content scraper** — `GET /courses/:id/pages/:url` returns `body` HTML

### Learning Suite — Current State

| What We Scrape | Status | Sufficient for RAG? |
|---|---|---|
| Course list + subsession | ✅ `get_courses()` | ✅ Yes |
| Assignments + categories + scores | ✅ `scrape_course()` | ✅ Yes |
| Syllabus HTML | ✅ `scrape_syllabus_html()` | ⚠️ Noisy (includes nav JS) — needs better extraction |
| Term dates | ✅ `global_firstDayOfPeriod` | ✅ Yes |
| Content/Pages tab | ❌ Not in main scraper | ❌ **Needed** — LS experiment found files here |
| Schedule/Calendar | ❌ Not scraped | ❌ **Needed** — topic-by-week mapping |

**LS Gaps to Fill:**
1. **Content tab scraper** — parse links from `/student/content` or `/student/pages` (tab name varies by course)
2. **Schedule tab scraper** — `/student/calendar` has the week-by-week topic map
3. **Syllabus cleanup** — the current syllabus text includes JS code and navigation elements; needs better HTML extraction

### Summary Verdict

> [!IMPORTANT]
> The scrapers are **~60% ready**. Assignments, syllabi, and course metadata are solid. The critical missing pieces are **module/page content** (Canvas) and **schedule + content tabs** (LS). These are needed to give the AI enough context to identify real work vs. submission artifacts.

---

## Open Questions for You to Decide

### 1. Where to run the vector DB?

| Option | Pro | Con |
|---|---|---|
| **A. Cloud (Pinecone/Weaviate)** | Scales, shared across users, persistent | Monthly cost, more infrastructure |
| **B. Client-side (IndexedDB + local embeddings)** | Free, offline-capable, no server | Extension size limits, slow embedding |
| **C. Server-side (GCP + in-memory)** | Simple, pairs with existing Cloud Function | Rebuilds from scratch each time, no persistence |

> **My recommendation**: Option A with Pinecone free tier (100k vectors) is plenty for a pilot of 10 users across ~5 courses each. But if you want zero infrastructure, Option B is viable with a small embedding model.

### 2. How deep should the resource crawling go?

Options:
- **Shallow**: Syllabus + module titles + assignment descriptions only (no page HTML fetching)
- **Medium**: Above + Canvas page HTML bodies + LS content tab links (this is what I'd recommend)
- **Deep**: Above + download and parse linked PDFs/PPTs (heavy, copyright concerns)

### 3. When does vectorization happen?

- **On first install/setup**: Scrape everything once, vectorize, done
- **On each course visit**: Incremental — add new content as student browses
- **Background periodic sync**: Extension periodically re-scrapes (e.g., daily)

> This matters because LS requires an active browser session (cookies expire in 2 hours). Canvas is more forgiving with longer-lived sessions.

### 4. Should the AI batch-process or process per assignment?

- **Per assignment**: Send one assignment + retrieved context → get one result. Simple, debuggable. ~$0.005/assignment.
- **Batch per course**: Send all assignments for a course + full context → get all results. Cheaper, more context for cross-referencing. But harder to debug.

### 5. How to handle the "semester spread" for big projects?

For something like Chess Phase 3 (C S 240) due week 10:
- **Option A**: AI decides the target week and generates sub-tasks. Scheduler spreads sub-tasks across weeks.
- **Option B**: Use module structure as a pacing guide (e.g., if Module 7 covers the prerequisite topic and Module 7 is week 7, schedule the project work starting week 7).
- **Option C**: Let the student manually set milestones; AI only estimates hours per milestone.

### 6. What counts as "staying on track"?

This is fundamental to the UI. If a student sees "Mon: Calculus HW1 (3 hrs)", does completing it mean:
- **A.** They checked it off in Snap-shot (self-reported)
- **B.** The submission appeared in Canvas/LS (auto-detected)
- **C.** Either — auto-detect when possible, manual fallback

### 7. How to handle courses with no content?

SWELL 139 (Running) has zero resources and simple schedule items. Some courses are just "show up." Should Snap-shot:
- **A.** Show them anyway with minimal blocks
- **B.** Let user hide/ignore courses
- **C.** Auto-detect and suppress "low-content" courses

---

## Phased Implementation Plan

### Phase 0: Scraper Completion (prerequisite)
- [ ] **Canvas**: Add `getModules()` and `getPage()` to `canvas_api.js` — fetch module items and page HTML bodies
- [ ] **Canvas**: Build a "module walker" script that crawls all modules → pages → extracts text + links
- [ ] **LS**: Add schedule tab scraping (`/student/calendar`) for week-by-week topics
- [ ] **LS**: Add content tab scraping (`/student/content` or `/student/pages`)
- [ ] **LS**: Improve syllabus HTML extraction to remove nav/JS boilerplate
- [ ] **Both**: Normalize output into a unified course content format (JSON)

### Phase 1: Vectorization Pipeline
- [ ] Choose vector DB (see Open Question #1)
- [ ] Design the chunking strategy (split by: syllabus sections, module boundaries, individual pages)
- [ ] Build embedding pipeline: course content → chunks → embeddings → vector store
- [ ] Build retrieval function: given an assignment, retrieve top-k relevant chunks
- [ ] Test retrieval quality manually with a few real assignments

### Phase 2: AI Analysis Engine
- [ ] Design the AI prompt that takes assignment + retrieved context + semester timeline
- [ ] Implement the "real work identifier" — AI distinguishes submission artifacts from actual work
- [ ] Implement time estimation with sub-task decomposition
- [ ] Implement semester-aware scheduling (target week, `scheduleAfter` dependencies)
- [ ] Implement `skipFromUI` classification (admin tasks, trivial submissions)
- [ ] **Gemini-powered document reading** — for linked resources discovered by scrapers (Google Drive files, PDFs, web pages, YouTube, Office docs): download → send to Gemini → extract syllabus/course content as text
- [ ] Test with all real courses and validate output quality

### Phase 3: Priority Scheduler (from `mvp_plan.md`, updated)
- [ ] Input: AI analysis results for all assignments
- [ ] Filter: Remove `skipFromUI: true` items
- [ ] Group sub-tasks by target week
- [ ] Apply priority formula within each week
- [ ] Distribute across Mon–Sat with daily time budget
- [ ] Handle study-type items (spread before exams, after relevant coursework)

### Phase 4: Chrome Extension + UI
- [ ] Port scrapers into content scripts (Manifest V3)
- [ ] Trigger vectorization on first visit / periodic refresh
- [ ] Build the weekly plan popup matching the mockup
- [ ] Sidebar: Late / This Week / Coming Up
- [ ] "Hours this week: X" footer
- [ ] Check-off interactions

---

## Verification Plan

### Automated Tests
- **Scraper unit tests**: Run `canvas_api.js` and `ls_scraper.py` against real cookies, verify output JSON shape
  - Canvas: `node scraper/canvas/test_canvas.js`
  - LS: `python scraper/ls_scraper.py` → verify `ls_data.json` includes syllabus, schedule, content tab data
- **Module walker test**: Run the new module walker, verify it captures page HTML for at least one course
- **Retrieval quality test**: For 5 hand-picked assignments, verify the top-3 retrieved chunks are relevant

### Manual Verification
1. **Real work identification**: Take 10 assignments from `ls_data.json` and `canvas_catalog.json`, send through the AI pipeline, manually verify the "real work" description matches what a student would actually do
2. **Time estimate sanity check**: Compare AI estimates against Taylor's personal experience with past assignments
3. **Schedule placement**: Verify that the AI places study tasks _after_ the relevant lecture week, not before
4. **UI spot check**: Open the popup, verify it matches the mockup's information density — no clutter from admin tasks
