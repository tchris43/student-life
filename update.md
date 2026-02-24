# Project Update — Feb 19, 2026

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

## Phase 1: Vectorization Pipeline (in progress)

### Completed
- Set up Python virtual environment with `chromadb`, `google-genai`, `langchain-text-splitters`
- Created `rag/embed_content.py` — loads all 516 fragments from `course_content.json`
- Secured Google AI API key in `.env`

### Key Design Decisions
- **Chunk size: ~200 words (800 chars, 100-char overlap)** — Based on CS 301R experiments, smaller chunks yield more precise search results. Searching "Build a Boat" at 50 words returned 5/5 relevant results vs broader misses at larger sizes.
- **Retrieval: snippet search → full-fragment stitching** — Use small chunks for vector search precision, then pull the full source fragment for LLM context. In 2b experiments, full-document context gave answers with natural voice vs generic ChatGPT tone from snippets alone.
- **Cost impact**: Negligible. Stitching sends ~3-5x more tokens to Gemini, but at Flash rates ($0.10/1M tokens) that's ~$0.0003/query. Even 1,000 queries = $0.30.
- **Ingestion speed**: ~20 seconds first run (batched API calls), then ChromaDB persists to disk — zero wait on subsequent runs.

## Feb 20, 2026: Phase 1 Logic Complete & The Great Python Downgrade

### Progress
- **The Python Shift**: Downgraded the project environment from **Python 3.14 to 3.11.9**. This was necessary to resolve a critical configuration error in ChromaDB (and Pydantic v1) that is currently broken on Python 3.14.
- **RAG Logic Completed**:
    - **Chunking**: Implemented `RecursiveCharacterTextSplitter` (800 chars / 100 overlap).
    - **Retrieval**: Built a two-phase retrieval system: Semantic Search (precise) followed by Fragment Stitching (rich context).
    - **Stability**: Added a robust retry loop with exponential backoff to handle Google AI's 429 errors based on API `retryDelay`.
- **Gradio Sandbox**: Built `rag/app.py`, a simple chat UI to test the RAG pipeline by asking questions against the vector database.

### Key Technical Decisions
- **Fallback Model**: Switched to `models/gemini-embedding-001` as `text-embedding-004` was returning 404s in the current environment/region.
- **Batching Strategy**: Settled on 20-chunk batches with a 5s sleep to stay under Tokens-Per-Minute (TPM) limits on the free tier.

### Feb 22-23, 2026: Phase 2 Analysis & Phase 3 Scheduling

### Completed

#### Phase 2: AI Analysis Engine ✅
- **Parallel Processing**: Scaled analysis using `rag/analyze_assignments.py`. Uses Gemini 1.5 Flash to process batches in parallel, reducing analysis time for 516 items from minutes to <30 seconds.
- **RAG-Infused Reasoning**: AI now reads course fragments/syllabi to determine "Real Work" and "Time Estimates" for ambiguous assignments (e.g., "Study 8" → specific 3-item breakdown).
- **Due Date Extraction**: Automated extraction of AI-predicted due dates for Canvas items lacking explicit dates.

#### Phase 3: Scheduling Engine & Dashboard ✅
- **Uniform Smooth Logic**: Implemented a core algorithm in `rag/schedule_engine.py` that balances a heavy 51.5h weekly load into uniform ~8.6h daily sessions.
- **Deadline-Aware Strategy**:
    - **Study Blocks**: Placed early in the week to encourage preparation.
    - **Completion Blocks**: Placed closer to deadlines to keep early-week time available for study.
- **Task Splitting & Tracking**: Assignments are automatically split into `timeBlocks`. Each block has a stable global ID and tracks `blockIndex/totalBlocks`.
- **High-Fidelity "Snapshot" Viewer**:
    - Built `rag/viewer.html` — a premium 6-column side-by-side dashboard.
    - **Progress Bars**: Segmented bars visually represent the "Step 2 of 5" status of split assignments.
    - **Interactivity**: Real-time filtering, individual task "Ignore" functionality (red ✕), and detailed AI reasoning modals.
    - **Responsive Scrolling**: Optimized for desktop with 6 vertical day-columns and sticky headers.

### Key Technical Decisions
- **Stable IDs**: Implemented hash-based IDs (`hashlib.md5`) for assignments to ensure that "Ignoring" a task persists correctly through UI re-renders.
- **Progress Metadata**: Added `blockIndex` and `totalBlocks` to the `blueprint.json` schema to drive the UI progress-bar logic.

## What's Next (Phase 4)
- [ ] **Chrome Extension Integration**: Port the current Python-based logic into the extension's background script or a lightweight bridge.
- [ ] **Data Persistence**: Move from `blueprint.json` to local browser storage.
- [ ] **Final Visual Polish**: Animation refinements for the "Snapshot" UI.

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
