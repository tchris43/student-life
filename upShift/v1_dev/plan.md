# Snap-shot — Master Plan

> **Goal:** A Chrome extension that helps BYU students see what to work on each day by auto-fetching assignments from Canvas and Learning Suite, using RAG + AI to understand what the *real work* is, estimating time, breaking big items into chunks, and laying it all out in a daily plan.
>
> **Pilot:** ~10 users. Sideloaded or Chrome Web Store unlisted.
> 
> **Target mockup:** See `design/images/image with late.png` — Mon-Sat daily plan with Late/This Week/Coming Up sidebar.

---

## Why RAG?

The **core insight**: the Canvas/LS assignment title is often *not* the work.

| Assignment | Description | Problem |
|---|---|---|
| "Study 7" (C S 393) | _(empty)_ | AI has zero context — what should they study? |
| "Mock Interview 8 Report" | "Who did you do your mock interview with?" | Submission is a 5-min form; the *work* is a 1-hr interview |
| "Topic Exam (OA) - Graphs (Report)" | "Which attempt did you pass on?" | Submission is trivial; real work is hours of LeetCode |

A simple title + description approach fails. RAG retrieves surrounding course content (syllabus, module pages, schedule) to give the AI enough context to identify the *real work*, estimate time accurately, and decompose large items.

### RAG Pipeline

```mermaid
graph TD
    A["Scrape Course Content"] --> B["Vectorize into DB"]
    B --> C["For each assignment..."]
    C --> D["Retrieve relevant context<br/>(syllabus, module topics,<br/>nearby assignments, resources)"]
    D --> E["AI Analysis"]
    E --> F["Output: Real work description,<br/>time estimate, sub-tasks,<br/>target week"]
    F --> G["Priority Scheduler"]
    G --> H["Weekly Plan UI"]
```

---

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                  Chrome Extension                    │
│                                                      │
│  ┌──────────┐  ┌────────────┐  ┌─────────────────┐  │
│  │ Content   │  │  Storage   │  │  Popup UI       │  │
│  │ Scripts   │──│  (chrome   │──│  (daily plan,   │  │
│  │ (Canvas + │  │  .storage) │  │  sub-tasks)     │  │
│  │  LS fetch)│  │            │  │                 │  │
│  └──────────┘  └────────────┘  └─────────────────┘  │
│       │                               │               │
└───────┼──────────────────────────────┼───────────────┘
        │                              │
        ▼                              ▼
┌───────────────┐            ┌──────────────────┐
│ Canvas API    │            │ AI Service        │
│ (REST, session│            │ (Google AI/Gemini)│
│  cookies)     │            │ - RAG retrieval   │
│               │            │ - Time estimation │
│ LS Pages      │            │ - Sub-task breakdn│
│ (inline JSON  │            │ - Real work ID    │
│  scraping)    │            └──────────────────┘
└───────────────┘
```

**Key decisions:**
- **Python Environment**: Downgraded from 3.14 to **3.11.9**. Python 3.14 has hard incompatibilities with Pydantic v1, which breaks ChromaDB's configuration system. 3.11 is the stable choice for RAG libraries.
- **Retrieval Strategy**: "Snippet Search -> Concise Chunks" (Optimized for Local). 
  - *Current*: Sends specific matching sentences (~1,000 tokens) to the AI to keep local generation under 60 seconds.
  - *Goal (To Revert)*: Restore "Snippet Search -> Full Stitch" (reassembling entire documents like syllabi) once moving to cloud-hosted APIs (Gemini/GPT-4) which can handle 100k+ tokens easily.
- **Client Management**: Globalized database and embedding clients. 
  - *Why*: Opening the ChromaDB files on every query was adding 2-5 seconds of silent Windows file-system lag.
- **Rate Limit Resilience**: Implemented a robust retry loop with exponential backoff that reads `retryDelay` from the Google AI response to handle strict free tier quotas.
- **Testing Sandbox**: Built a Gradio UI (`rag/app.py`) for live experimentation with the RAG pipeline.

---

## Data Collection

### Canvas
- Fetch via **Canvas REST API** from content scripts with `credentials: 'include'`
- Key endpoints: courses, assignments, assignment groups, modules, pages
- Strip `while(1);` security prefix from responses
- Rate limit: 150ms between requests

### Learning Suite
- **Inline JSON scraping** — pages embed `datastore.assignments.reset([...])` and `let eventArray = [...]` in `<script>` tags
- Content script extracts JSON via regex when user visits
- Session managed by `PHPSESSID` cookie (2-hour expiry)
- Tabs vary per course: `calendar`, `pages`, `content`, `syllabus`

### Unified Fragment Schema

Both scrapers output fragments into `course_content.json`:

```json
{
  "courseId": "...",
  "courseName": "C S 393",
  "platform": "canvas|ls",
  "fragments": [
    {
      "type": "syllabus|page|schedule_item|assignment|resource|module_item",
      "title": "Module 3: Graph Algorithms",
      "text": "the content to embed",
      "source": "canvas|ls",
      "metadata": { "module": "...", "date": "...", "links": [] }
    }
  ]
}
```

---

## AI Analysis

### What the AI Returns Per Assignment

```json
{
  "realWork": "Practice graph problems on LeetCode (BFS, DFS, shortest path)",
  "estimatedHours": 4,
  "type": "study",
  "timeBlocks": [
    { "title": "Graph traversal practice (BFS/DFS)", "hours": 2 },
    { "title": "Shortest path problems", "hours": 2 }
  ],
  "targetWeek": 5,
  "scheduleAfter": ["Study 6"],
  "skipFromUI": false
}
```

### What Gets Filtered Out

| Should Schedule | Should Skip |
|---|---|
| "Study 7" → 4 hrs of LeetCode | "Mock Interview 8 **Report**" → 5-min form |
| Chess Phase 3 → multi-day project | "Engagement Report" → 2-min survey |
| "Religion Paper" → research + draft + edit | "Mid-Course Survey" → 1 click |

The AI decides via `skipFromUI: true/false` and `type` (study / completion / admin).

### Gemini-Powered Document Reading (Phase 2)

For linked resources (Google Drive files, PDFs, web pages, YouTube, Office docs): download → send to Gemini → extract content as text. This handles syllabi that are just a Google Drive link.

---

## Scheduling Algorithm

### Daily Time Budget
1. Estimate time for all assignments due this week
2. Divide total hours by **6** (no Sundays)
3. That's the daily budget

### Task Placement
1. **Study tasks first** — exam sub-tasks spread across days before the exam (hard reservations)
2. **Fill by priority** — highest-priority non-study tasks fill remaining time
3. **Handle overflows** — split across days if needed, respecting `dependsOn` order
4. **Redistribute if unbalanced** — shave from surrounding days if one day is >20% above average

### Priority Formula
```
priority = estimated_hours / available_hours_until_due
```
- Score ≥ 1.0 → 🔥🔥🔥 (not enough time)
- Overdue items get pulled out and displayed separately with max urgency

---

## Popup UI

### Layout
Weekly plan (Mon–Sat) with tasks under each day, plus sidebar:
- **Late** — overdue items
- **This Week** — all assignments due this week
- **Coming Up** — next week's big items
- **"Hours this week: X"** footer

### Core Elements
- Task items show: title + estimated time (e.g., "Calculus HW1 (3hrs)")
- Sub-tasks appear as individual items on different days
- Progress bar beneath sub-tasks showing parent completion
- +/− stepper buttons to adjust daily hours
- Check-off interactions

### Deferred (Not MVP)
- Grade projection
- Dark mode
- Goals/service features
- Late policy in priority math
- Chrome Web Store publishing

---

## Open Questions to Decide

> [!IMPORTANT]
> These need answers before going full-in on later phases. Phase 0 and Phase 1 can proceed without them.

### Architecture & Infrastructure

1. **Vector DB: ChromaDB vs. Pinecone?**
   - **ChromaDB** (local): Free, no signup, familiar. But can't run inside a Chrome extension (it's Python) — would need a backend server in production.
   - **Pinecone** (cloud): Free tier 100k vectors. Extension can call it directly via REST API — no backend needed for the vector piece. Better for multi-user.
   - **Current plan:** ChromaDB for Phase 1 dev (fast iteration), swap to Pinecone for Phase 4 (extension). The switch is ~20 lines of code — same pattern (`add` + `query`).

2. **API Keys & Cost**
   - Need a Google AI API key for embeddings + Gemini
   - Google AI Studio free tier is enough for dev
   - **Current plan:** Personal Key for now

3. **AI Model Choice**
   - Gemini Flash (cheap + fast) vs. Gemini Pro (better quality)
   - **Decision needed:** Which model? Can test both during Phase 2

4. **Deployment Model**
   - Pure client-side Chrome extension (current plan) vs. server-side backend
   - **Decision needed:** Is client-side acceptable for final deliverable?

### Scraping & Content

5. **How deep should resource crawling go?**
   - Currently: page content + syllabus + schedule (Medium depth)
   - Could also: follow linked PDFs/PPTs with Gemini document reading
   - **Decision needed:** Follow linked docs? Copyright/data concerns?

6. **Will we get in trouble for scraping professors' content when we scale?**

7. **Data Privacy (BYU/IRB)**
   - Scraped content includes course materials, descriptions, grades
   - Cloud AI API means data leaves the student's machine
   - **Decision needed:** Any compliance concerns?

### Scheduling & UX

8. **When does vectorization happen?**
   - On first login (one-time), on each course visit (incremental), or background periodic sync?
   - LS cookies expire in 2 hours — affects timing

9. **Sub-task threshold**
   - Always break into sub-tasks, or only when total > 3 hours?
   - **Decision needed:** What's the cutoff?

10. **Daily time: even split or student-set?**
    - Current: divide by 6 evenly. Alternative: let students set per-day availability
    - The +/− buttons on each day may be enough for MVP

11. **What triggers "missed"?**
    - When popup opens the next day? At midnight?
    - **Decision needed:** Concrete mechanism needed

12. **Completion tracking**
    - Self-reported (check off in Snap-shot), auto-detected (submission in Canvas/LS), or both?

---

## Phased Implementation Plan

### Phase 0: Scraper Completion ✅
- [x] Canvas: `getModules()` and `getPage()` in `canvas_api.js`
- [x] Canvas: Module walker — 211 pages across 5 courses
- [x] LS: Schedule tab scraping (`eventArray` + `columns`)
- [x] LS: Content/pages tab scraping
- [x] LS: Syllabus cleanup — strips boilerplate, detects link-only syllabi
- [x] Both: Unified schema → `unify_content.py` → `course_content.json` (516 fragments)

### Phase 1: Vectorization Pipeline [DONE - LOGIC]
- [x] Set up environment (Python 3.11) and ChromaDB
- [x] Load assignment/course fragments from `course_content.json`
- [x] Implement chunking (800/100) and metadata generation
- [x] Pivot to **Local LLM** (Ollama / Llama 3.2) to bypass all rate limits.
- [!] **Strategy Note**: Deferred "Snippet -> Stitch" logic. Using concise context chunks to keep local AI instant. (Restore for high-power hardware).
- [x] Build Gradio Testing Sandbox (`rag/app.py`)
- [/] Complete full ingestion (~1,833 chunks) — *Ready to run locally*

### Phase 2: AI Analysis Engine [/]
- [ ] Design prompt: assignment + retrieved context + timeline → analysis
- [ ] Real work identifier (submission artifact vs. actual work)
- [ ] Time estimation + sub-task decomposition
- [ ] Semester-aware scheduling (`targetWeek`, `scheduleAfter`)
- [ ] `skipFromUI` classification
- [ ] Gemini document reading for linked resources
- [ ] Test with all real courses

  > **Performance**: Run all ~50 assignment AI calls in parallel (10 concurrent) using `asyncio` or `concurrent.futures`. Sequential = ~2.5 min; parallel = ~15 sec. Cost is ~$0.05 total for one full analysis pass.

  > **Diversity-aware retrieval** (Phase 2 upgrade): Instead of returning pure top-N by similarity, explicitly query for fragments by type — 1 syllabus + 1 assignment + 3 pages. Ensures the AI always has grading context, the real assignment description, AND content-specific material.

### Phase 3: Scheduling Engine
- [ ] Priority formula implementation
- [ ] Daily time budget (total / 6)
- [ ] Study-first placement + priority fill
- [ ] Task splitting + dependency ordering
- [ ] Redistribution for balance

### Phase 4: Chrome Extension + UI
- [ ] Port scrapers into content scripts (Manifest V3)
- [ ] Trigger vectorization on first visit
- [ ] Build weekly plan popup matching mockup
- [ ] Sidebar: Late / This Week / Coming Up
- [ ] +/− time controls, check-off, sub-task progress

### Phase 5: Integration & Pilot
- [ ] End-to-end flow test
- [ ] Test with real data (Taylor + classmates)
- [ ] Edge case testing with mock data
- [ ] Distribute to 10 pilot users
