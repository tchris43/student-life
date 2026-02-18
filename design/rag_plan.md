# Implementation Plan — AI Context Enrichment & RAG

## Goal

Enhance AI time estimation by giving it access to **course context** (syllabus, slides, resources) — not just the assignment's title and description. This plan covers three tiers, from MVP-safe to ambitious.

---

## Current State

| Platform | Assignments | Syllabus | Slides/Resources |
|----------|------------|----------|-------------------|
| **Canvas** | ✅ Scraped | ✅ Scraped (`syllabus_body`) | ❌ Not scraped |
| **Learning Suite** | ✅ Scraped (inline JSON) | ❌ **Not yet scraped** | ❌ Not scraped |

### What the AI Currently Gets (per `mvp_plan.md` §3)
```
title + description + submission_type + points + course_name + credit_hours
```
This is blind — it doesn't know what topics the course covers, how heavy the workload is, or what resources are involved.

---

## Tier 1: MVP — Syllabus-in-Prompt (Do This Now)

> **Complexity: Low. No new infrastructure. Ship it.**

### Idea
Pass the **cleaned syllabus text** directly into the AI prompt alongside each assignment. The syllabus contains workload expectations, grading policies, late policies, and topic schedules — exactly what the AI needs for better estimates.

### Changes Required

#### Learning Suite Syllabus Scraping

##### [NEW] Syllabus extraction in LS content script
- **URL**: `/.XXXX/cid-COURSE_ID/student/syllabus`
- **Method**: Same inline-JSON / HTML extraction as assignments page
- **Storage**: Add `syllabus_text` field to the course object in `chrome.storage.local`
- **Trigger**: Scrape when user visits any LS page (same as assignments)

##### [MODIFY] Canvas scraper
- Already fetching `syllabus_body` via `include[]=syllabus_body` ✅
- Already cleaning with `cleanHTML()` ✅
- Just need to pass it through to AI prompt

#### AI Prompt Enhancement

##### [MODIFY] GCP Cloud Function prompt
```diff
- Send: title, description, submission_type, points, course_name, credit_hours
+ Send: title, description, submission_type, points, course_name, credit_hours, syllabus_text
```

The syllabus gives the AI:
- **Workload context**: "Labs are 10pts each and take ~2hrs" (from grading breakdown)
- **Late policy**: "10% per day penalty" (helps prioritization)
- **Topic schedule**: Knows what week the assignment falls in
- **Course difficulty signals**: Credit hours, prerequisites, textbook requirements

### Tradeoffs
| Pro | Con |
|-----|-----|
| Zero new infrastructure | Syllabus can be long → token cost ↑ |
| Works today with existing scraper | Some syllabi are useless boilerplate |
| Huge accuracy improvement | Doesn't capture slides/resources |

### Token Cost Mitigation
- Truncate syllabus to ~2000 tokens (keep grading policy + schedule sections)
- Cache AI responses per course+assignment fingerprint (already planned)
- Use Gemini Flash (cheap) for the estimation call

---

## Tier 2: Post-MVP — Lightweight Vector Search

> **Complexity: Medium. Requires a vector store + embeddings.**

### Idea
Instead of stuffing the entire syllabus into every prompt, **embed** course materials into vectors and retrieve only the **relevant chunks** for each assignment (classic RAG).

### Architecture Options

#### Option A: Cloud Vector Store (Recommended)
```
Chrome Extension → GCP Cloud Function → {
  1. Embed assignment text
  2. Query Pinecone/Weaviate for relevant course chunks
  3. Build prompt with retrieved context
  4. Call Gemini for estimation
}
```
- **Pros**: Scales, no client storage limits, shared across users
- **Cons**: Extra service cost, more infrastructure

#### Option B: Client-Side Vectors (IndexedDB)
```
Chrome Extension → {
  1. Store embeddings in IndexedDB
  2. Run cosine similarity locally
  3. Send top-k chunks + assignment to Cloud Function
}
```
- **Pros**: No extra cloud service, works offline
- **Cons**: Extension size limits, slow on large courses, embeddings need a model

#### Option C: Simple Keyword Matching (No ML)
```
For each assignment:
  1. Extract keywords from title + description
  2. Search syllabus sections by keyword overlap
  3. Include matching sections in prompt
```
- **Pros**: Dead simple, no embedding model needed
- **Cons**: Misses semantic connections, fragile

> [!IMPORTANT]
> **Recommendation**: Start with **Option C** (keyword matching) as a stepping stone. It's free, fast, and gets you 80% of the benefit. Graduate to Option A when you have real users and real feedback about estimate quality.

### What Gets Vectorized (When Ready)
1. Syllabus (sectioned by headers)
2. Assignment descriptions (already have these)
3. Course modules / topic outlines (Canvas API: `GET /courses/:id/modules`)
4. ~~Linked resources / external sites~~ (see Tier 3)

---

## Tier 3: Future — Full RAG with Resource Crawling

> **Complexity: High. Significant infrastructure + legal/ethical considerations.**

### Idea
Follow links from Canvas/LS pages to index **all** course materials: lecture slides (PDF), external readings, video transcripts, etc.

### Why This Is Hard

| Challenge | Details |
|-----------|---------|
| **robots.txt** | Many academic sites block crawlers. BYU's own sites may restrict scraping |
| **Authentication walls** | Slides often behind LMS login, Google Drive, Box, etc. |
| **File formats** | PDFs, PPTXs, DOCXs all need different parsers |
| **Storage** | A single course could have 500MB+ of materials |
| **Rate limiting** | Crawling too aggressively gets you blocked |
| **Copyright** | Storing/indexing professor's materials raises IP concerns |
| **Staleness** | Materials change mid-semester |

### If You Do It Anyway (Simplified)
1. **Only follow first-party links** (Canvas file attachments, not external URLs)
2. **Only index text** (skip images, videos)
3. **Use Canvas Files API**: `GET /courses/:id/files` — returns all uploaded files
4. **PDF → text**: Use `pdf-parse` (npm) or a cloud service
5. **Store vectors server-side** (Pinecone free tier = 100k vectors = ~50 courses)

> [!CAUTION]
> **For MVP: Do NOT build this.** The effort-to-value ratio is extremely high. Tier 1 (syllabus-in-prompt) will get you 90% of the benefit for 5% of the work.

---

## Recommended MVP Path

```mermaid
graph LR
    A["Tier 1: Syllabus-in-Prompt"] -->|Ship MVP| B["Pilot with 10 users"]
    B -->|"Estimates still bad?"| C["Tier 2: Keyword Matching"]
    C -->|"Need more context?"| D["Tier 2: Cloud Vectors"]
    D -->|"Users want slides/PDFs"| E["Tier 3: Resource Crawling"]
    B -->|"Estimates good enough"| F["Focus on UI/Scheduling"]
```

### Immediate Next Steps (Tier 1)
1. Add LS syllabus scraping to the LS content script
2. Pass `syllabus_text` to the AI prompt in the Cloud Function
3. Truncate long syllabi to keep token costs manageable
4. Test with real assignments and compare estimate quality

---

## Verification Plan

### Tier 1 Verification
1. Run Canvas scraper → confirm `syllabus_text` in `canvas_dump.json` ✅ (already done)
2. Build LS syllabus scraper → confirm text extraction from LS syllabus page
3. Mock an AI prompt with syllabus context → compare estimate quality vs. without
