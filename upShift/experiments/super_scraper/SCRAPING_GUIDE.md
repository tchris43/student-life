# "Snap-shot" Super-Scraper Research Log (Tier 3 RAG)

This document tracks technical findings, "gotchas," and architectural patterns discovered while building the super-scrapers for Canvas and Learning Suite.

## 🎓 Learning Suite Findings

### 1. Redirect Behavior
- **The Splash Page**: LS returns a 200 OK for `learningsuite.byu.edu` even if authenticated, but the body contains an inline JS redirect: `location.href = "/./.XXXX/student/top"`.
- **Subsession Rotation**: The 4-character ID (`.XXXX`) is session-based. Using an old subsession ID results in a redirect back to the login/splash page.

### 2. Connection Handling
- **Hanging Fetches**: LS keeps connections open (chunked transfer). Scrapers MUST use `Connection: close` and strict timeouts to prevent indefinite hangs.

### 3. Resource Types (Discovery)
- **Assignments**: Inline JSON in `datastore.assignments.reset([...])`.
- **Content Tab**: The primary source for "files" (PDFs, PPTs). LS doesn't have a clean File API; we must parse links from the `/student/content` HTML.
- **Link Patterns**: Look for links containing `/api/file/download/` or specific file extensions.

## 🎨 Canvas Findings

### 1. Security Prefixes
- **JSON Hijacking**: All API responses are prefixed with `while(1);`. This must be stripped before parsing.

### 2. API Quirks & Permissions
- **The 403 Wall**: Not all "Active" courses allow API access to `/files`. If a course is "Unpublished" or specific tabs are disabled by the instructor, the API returns a 403.
- **Inclusion Params**: Array parameters like `include[]` in `URLSearchParams` must be appended individually (`params.append('include[]', 'items')`) or it will error.

### 3. Resource Mapping
- **Modules**: The best way to "vectorize" a course is through the Modules API (`/api/v1/courses/:id/modules?include[]=items`). This provides the chronological structure the instructor intended.
- **Files**: The Files API is flat. To provide context, we should map files *back* to modules where possible.

## 📈 Discovery Results (First Run)

### Canvas Catalog (canvas_catalog.json)
- **Success**: The Modules API (`/modules?include[]=items`) is extremely effective. It captured 19 modules for C S 202, including direct links to:
  - 📄 **Pages** (e.g., "Welcome to C S 202!", "Accessing Your Textbook")
  - 📝 **Quizzes** (e.g., "Module 2 Quiz")
  - 🛠️ **Assignments** (e.g., "UI Design Basics Lab")
- **Roadblock**: The Files API (`/files`) returned a 403 Forbidden for every course tested. This confirms that many BYU instructors restrict direct file browsing, preferring to link files inside Modules or Pages.
- **Strategy Shift**: Instead of relying on a flat file list, Tier 3 RAG should "walk" the Module tree and then scrape the HTML of the discovered Pages to find embedded file links.

### Learning Suite Catalog (ls_catalog.json)
- **Breakthrough**: I've successfully identified why LS was returning 0 resources.
  - **Dynamic Tabs**: The "Content" tab for some courses is actually named `pages` (like in SWELL 139).
  - **Embedded JSON**: Most data is stored in `let assignments = [...]` or `let eventArray = [...]` blocks rather than static HTML.
- **Updated Strategy**: 
  - The scraper now first crawls the **Dashboard** to find active tabs (fixing the 404 errors).
  - It then searches for `let` blocks and recursively scans them for URLs and file extensions.
- **Result**: Successfully discovered a **Google Drive folder** (the primary course repository) for C S 393 hidden in the Syllabus tab.
- **Finding**: Some SWELL (activity) courses have no files at all; they only use plain-text "Topic/Workout" schedule items.

## 🚀 Tier 3 RAG Roadmap

1.  **Stage 1: Module Walking (Canvas)**: Implement a recursive fetcher that grabs the HTML for every discovered Module Item and Extracts further links.
2.  **Stage 2: Browser Discovery (LS)**: Move LS file discovery into the Chrome Extension content script where the DOM is already rendered and subsession IDs are handled by the browser.
3.  **Stage 3: Vectorization Filter**: Not all discovered resources are useful. We will need a pass-through to filter for high-value extensions (`.pdf`, `.docx`, `.pptx`) and skip system URLs.
