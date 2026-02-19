# Project Update — Feb 18, 2026

## Built Today

### Phase 0: Scraper Completion ✅

Completed the data collection layer — the scrapers can now pull **all useful content** from both Canvas and Learning Suite.

#### Canvas Module Walker
- Built a module walker in `experiments/super_scraper/canvas_catalog.mjs` that crawls every course's module tree and fetches the actual HTML content of each page
- Added `getModules()` and `getPage()` functions to `scraper/canvas/canvas_api.js`
- **Result**: 211 pages captured across 5 Canvas courses (C S 202, C S 240, C S 312, EL ED 362, EL C 225)

#### Learning Suite Enhanced Scraper
- Rewrote `experiments/super_scraper/ls_catalog.py` to scrape:
  - **Schedule/calendar tab** — week-by-week topics (26 events from SWELL 139)
  - **Content/pages tab** — resource links and materials
  - **Syllabus** — cleaned of JS/navigation boilerplate; detects "link-only" syllabi (e.g., CS 393 just links to Google Drive)
  - **Assignments** — with descriptions, categories, due dates
- **Result**: 2 LS courses fully scraped (C S 393, SWELL 139)

#### Unified Schema
- Built `experiments/super_scraper/unify_content.py` that merges both outputs into one `course_content.json`
- **Result**: 516 fragments across 7 courses, each with type/title/text/source/metadata
- Fragment types: `page` (211), `module_item` (222), `assignment` (50), `schedule_item` (26), `syllabus` (5), `resource` (2)

### Pipeline Architecture

```
canvas_catalog.mjs → canvas_content.json ─┐
                                           ├→ unify_content.py → course_content.json
ls_catalog.py      → ls_content.json ──────┘
```

## What's Next

### Phase 1: Vectorization Pipeline (up next)
- Chunk large fragments into ~500-word pieces
- Embed using Google's `text-embedding-004` model
- Store in ChromaDB (local vector database)
- Test retrieval: "given an assignment like 'Study 7', find the most relevant course content"

### Phase 2: AI Analysis Engine
- Send assignment + retrieved context to Gemini
- AI identifies real work, estimates time, creates sub-tasks
- Gemini-powered document reading for linked resources (Google Drive PDFs, etc.)

### Phase 3: Priority Scheduler
- Take AI analysis → generate weekly study plan (Mon–Sat)

### Phase 4: Chrome Extension + UI
- Port scrapers into extension content scripts
- Build the weekly planner view from the mockup

## Key Design Decisions
- **RAG approach** over simple title+description parsing — many assignments (e.g., "Study 7") have empty descriptions, so the AI needs surrounding course content to understand what they involve
- **ChromaDB** for vector storage (local, easy to swap to Pinecone later)
- **Content scraping triggered on first login** via the Chrome extension (uses live browser cookies)

## Open Questions to Discuss with Professor

1. **Vector DB: Local vs. Cloud?**
   - Currently using **ChromaDB** (runs on the student's machine, zero cost). Works great for a single-user prototype.
   - If we want multiple users or a shared deployment, we'd need **Pinecone** or **Weaviate** (cloud-hosted). Pinecone free tier supports 100k vectors — enough for ~20 students.
   - **Question**: Is this a single-user tool or are we targeting multi-user?

2. **API Keys & Cost**
   - Need a **Google AI API key** for embeddings (`text-embedding-004`) and Gemini for the AI analysis engine (Phase 2).
   - Google AI Studio offers a free tier that's generous enough for development and small-scale use.
   - **Question**: Should I use my own free API key for now? Does the department/lab have API credits we should use instead?

3. **How deep should resource crawling go?**
   - Currently we scrape Canvas page content and LS schedule/syllabus.
   - Some syllabi link to external docs (Google Drive PDFs, PowerPoints). Gemini can read these natively.
   - **Question**: Should we follow and parse linked documents? There may be copyright/data concerns with storing professor materials in a vector DB.

4. **Deployment Model**
   - Current plan: Chrome extension scrapes on first login, stores data locally, everything runs client-side.
   - Alternative: Server-side pipeline (GCP Cloud Function) that students authenticate to.
   - **Question**: Is a pure client-side approach acceptable for the final deliverable, or does it need a backend?

5. **Data Privacy**
   - The scraped content includes course materials, assignment descriptions, and grades.
   - If using a cloud vector DB or cloud AI API, this data leaves the student's machine.
   - **Question**: Are there any BYU/IRB concerns with sending course content to Google's API or a cloud vector DB?

6. Will we get in trouble for scraping professors' content when we scale?
