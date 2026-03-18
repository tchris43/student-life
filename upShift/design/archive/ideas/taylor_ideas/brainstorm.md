# Extension Options:
Alternative Implementation Options
Here are other approaches you could consider:

Option A: Service Worker (What you have now, improved)

Pros: Simple, works offline, data stays on device, no backend needed
Cons: Limited to stored data; needs manual refresh to capture new assignments

Option B: Add a Backend Server

Extension syncs data to your own server (database)
Pros: Persistent across devices, can apply AI logic on backend, scales better
Cons: Requires hosting, more complex, privacy concerns

Option C: Full Dashboard (Web App)

Move from popup to a dedicated website (instead of just the extension popup)
Pros: More space for the weekly planner UI, better UX
Cons: Requires backend; extension becomes just a data collector

Option D: Hybrid (Recommended)

Extension collects data locally (what you have)
User imports/exports JSON to sync to backend/dashboard
Or: Extension syncs to browser cloud storage

## basically:
1.Stay with Chrome Extension (simplest) — Keep what you have; it's perfect for scraping Canvas
or
2.Build a Web App + Extension — Extension collects data, feeds it to a separate dashboard website where you do the planning UI and AI logic

---

## UI Display Options: Popup vs. Injected Content

### Option 1: Popup Only (Current Plan)
User clicks extension icon → popup opens with planner dashboard

**Pros:**
- Works anywhere (not just on Canvas/Learning Suite)
- Clean separation from LMS pages
- Full control over UI
- User can check schedule while on any website

**Cons:**
- Requires clicking extension icon to access
- Popup closes if user clicks elsewhere
- User must sign in / paste token in popup
- Separate context from where they're already working

---

### Option 2: Inject UI into Canvas/Learning Suite Pages
Extension injects JavaScript that adds planner UI directly into Canvas/Learning Suite

**Examples:**
- Sidebar panel on Canvas pages
- Floating widget in corner
- New tab/section added to Canvas navigation
- Overlay that appears on the page

**Pros:**
- User sees planner while already in Canvas
- No need to click extension icon
- Could auto-detect current page context (show relevant assignments)
- Feels integrated, not separate
- No separate sign-in if using page's existing session

**Cons:**
- Only works on Canvas/Learning Suite pages (not available on other sites)
- More fragile (Canvas UI changes could break injection points)
- Need to handle both Canvas AND Learning Suite injection separately
- Styling conflicts with LMS CSS
- More complex to implement

---

### Option 3: Hybrid (Popup + Injected)
Both: Inject helpful UI on LMS pages, but also have popup for access anywhere

**Pros:**
- Best of both worlds
- Quick access on LMS pages + full access anywhere
- Could inject minimal widget, popup has full dashboard

**Cons:**
- More code to maintain
- Two UIs to keep in sync

---

## Questions to Consider

### 1. Where do users need access?
- **Only on Canvas/Learning Suite?** → Injection might be enough
- **Anywhere (checking schedule while writing paper)?** → Popup is essential
- **Both?** → Hybrid approach

### 2. Sign-in / Authentication
- **Popup approach:** User pastes Canvas API token into popup
- **Injection approach:** Could potentially use Canvas's existing session cookies (no separate sign-in!)
  - But: This only works on Canvas pages, and may have security/permission implications
  - Would need to research if Canvas session can be leveraged for API calls

### 3. Implementation for multiple platforms?
- **Canvas:** Inject into `*.instructure.com/*`
- **Learning Suite:** Inject into `learningsuite.byu.edu/*`
- Each platform needs its own injection logic and styling
- Is it worth maintaining both, or focus on one first?

### 4. What would injected UI look like?
- **Sidebar:** Always visible, takes screen space
- **Floating button:** Click to expand, less intrusive
- **Dashboard tab:** Add a new "Planner" tab to Canvas nav
- **Modal overlay:** Full-screen when needed, hidden otherwise

### 5. Session-based auth vs. Token-based auth
| Approach | Works On | Sign-in Required? | Complexity |
|----------|----------|-------------------|------------|
| Token (current plan) | Anywhere (popup) | Yes (paste token once) | Simple |
| Session cookies | Only on LMS pages | No (uses existing login) | Medium |
| Both | Everywhere | Token for popup, session for injection | Complex |

---

## Recommendation (To Be Decided)

**For MVP:** Start with popup only (simpler)
**Future consideration:** Add injected UI on Canvas for quick access
**Key question:** Is "no sign-in on LMS pages" worth the added complexity?

---

## Step 2: Scrape Required Data - Implementation Options

### Privacy Concern Update (February 2026)
**Original plan:** Use Canvas API with user-generated tokens
**Problem:** Storing API tokens for students raises privacy/security concerns:
- Tokens grant full Canvas access (grades, submissions, personal info)
- Students may not understand what they're granting access to
- Liability if tokens are compromised
- Trust barrier for adoption

**New direction:** Explore CSS selector approach more systematically, or find alternatives that don't require storing sensitive credentials.

---

### Option A: CSS Selectors (Reconsidering)

#### Making Selectors More Robust

**1. Target stable attributes, not styling classes:**
```javascript
// Bad: Styling class (changes often)
document.querySelector('.assignment-list-item');

// Better: Data attributes (more stable)
document.querySelector('[data-testid="assignment"]');
document.querySelector('[data-component="AssignmentList"]');

// Best: Semantic structure (most stable)
document.querySelector('article[role="listitem"]');
```

**2. Use multiple fallback selectors:**
```javascript
function findAssignmentTitle(element) {
  return element.querySelector('[data-testid="title"]') ||
         element.querySelector('.assignment-title') ||
         element.querySelector('h3') ||
         element.querySelector('a[href*="/assignments/"]');
}
```

**3. Version detection:**
```javascript
// Detect Canvas version/theme and use appropriate selectors
function getCanvasVersion() {
  if (document.querySelector('[data-new-ui="true"]')) return 'new';
  return 'classic';
}
const selectors = SELECTOR_MAP[getCanvasVersion()];
```

**4. Self-healing selectors:**
- Log when selectors fail
- Report back to you (with user consent) so you can update
- Provide manual "report broken" button for users

**5. Page-specific scraping:**
| Page | URL Pattern | What to Scrape |
|------|-------------|----------------|
| Assignment list | `/courses/*/assignments` | All assignments for course |
| Single assignment | `/courses/*/assignments/*` | Full description, rubric |
| Dashboard | `/` | Upcoming items widget |
| Calendar | `/calendar` | Events (tricky, dynamic) |
| Syllabus | `/courses/*/assignments/syllabus` | Course schedule |

**Pros:**
- No API token needed
- Works immediately when user is logged in
- No privacy concerns (only reads what user can already see)
- Can scrape Learning Suite too (same approach)

**Cons:**
- Still breaks when Canvas updates UI
- Need to maintain selector sets
- Can't access data user hasn't navigated to
- Slower (must visit each page)

---

### Option B: Canvas REST API (Original Plan)

**Pros**: Reliable, structured, complete data
**Cons**: Privacy concerns with token storage

**Still viable if:**
- User provides token each session (not stored) — but annoying
- Token stored encrypted with user-provided password — complex
- You accept the privacy tradeoff for better UX

---

### Option C: Authenticated Fetch (Session-Based API Access)

**Idea:** When user is logged into Canvas, their browser has session cookies. The extension can make API calls using those cookies (no separate token needed).

```javascript
// Extension makes fetch to Canvas API using existing session
fetch('https://school.instructure.com/api/v1/courses', {
  credentials: 'include'  // Uses existing cookies
})
```

**Pros:**
- No token to generate or store
- Works as long as user is logged in
- Same data access as API token approach
- No extra user setup

**Cons:**
- Only works while on Canvas domain (or with proper permissions)
- May need `host_permissions` in manifest for cross-origin
- Session expires when user logs out
- Need to handle auth errors gracefully

**This might be the sweet spot:** API reliability without token storage.

---

### Option D: Hybrid - Session API + Selector Fallback

**Primary:** Use session-based API calls when on Canvas
**Fallback:** Use CSS selectors if API fails or for supplementary data

**Pros:**
- Best of both worlds
- Graceful degradation
- No stored credentials

**Cons:**
- More code to maintain
- Two data paths to keep in sync

---

### Option E: Manual Entry + AI Enhancement

**Approach:** User manually enters or confirms assignments; AI helps fill in details

**Flow:**
1. Scrape basic assignment names/dates (minimal, stable selectors)
2. User sees list, can edit/add/remove
3. AI estimates time based on title + user's description
4. User confirms or adjusts

**Pros:**
- Most robust (minimal scraping)
- User feels in control
- Works across any platform
- No privacy concerns

**Cons:**
- More friction for user
- Defeats purpose of automation
- May not be adopted

---

## Questions to Decide for Step 2

### 1. Can session-based API work?
- Test: Can extension make authenticated API calls using Canvas session cookies?
- If yes: This solves the privacy concern while keeping API reliability

### 2. How much maintenance are you willing to do?
- CSS selectors: Need to update when Canvas changes (every 6-12 months?)
- API: Stable for years

### 3. What data is essential vs. nice-to-have?
| Data | Essential? | Source |
|------|------------|--------|
| Assignment title | Yes | Easy to scrape |
| Due date | Yes | Easy to scrape |
| Points | Nice | Usually visible |
| Description | Nice (for AI) | Harder (need to visit each page) |
| Submission status | Yes | API or check for checkmarks |
| Rubric | Nice | Hard to scrape |

### 4. Accept partial data for MVP?
- Just get titles, due dates, points from list pages
- Skip detailed descriptions for now
- Let AI estimate based on title + point value alone
- Add richer scraping later if needed

---

### Recommendation (Updated)

**First choice:** Test Option C (Session-Based API Access)
- If it works, you get API reliability without storing tokens
- Best UX, best data, minimal privacy concerns

**Fallback:** Option A (Robust CSS Selectors)
- Use stable selector strategies (data attributes, multiple fallbacks)
- Accept that maintenance will be needed
- Start with essential data only (title, due date, points)

**For Learning Suite:** CSS selectors only (no API available)

---

### Option B: Canvas REST API (Original Plan - Reconsidering)
- Use Canvas's official API (`/api/v1/`) endpoints for courses, assignments, submissions
- User generates API token from Canvas settings → extension uses it
- **Pros**: Reliable, structured data, unlikely to break with UI changes, access to rich metadata
- **Cons**: Requires user setup (API token generation), **privacy concerns with storing tokens**
- **Best for**: Long-term stability, access to complete assignment data
- **Status**: Reconsidering due to privacy concerns

---

### Option C: Hybrid Approach (Recommended)
- Use Canvas REST API for core data (due dates, points, names, descriptions)
- Use DOM scraping for supplementary data (rubric details, syllabus notes, submission status)
- **Pros**: Reliable core + rich context, fewer API calls, most robust
- **Cons**: More complex implementation, still need user API token
- **Best for**: Balancing robustness with detailed context for time estimation

---

### Option D: Parse Syllabus + Assignment Detail Pages
- Navigate to each assignment's full detail page and scraper all rich content
- Also scrape syllabus document for assignment descriptions and hints
- **Pros**: Gets complete "time estimate info" (descriptions, rubrics, attachments)
- **Cons**: Slow (multiple page loads), risk of rate-limiting, complex parsing, high maintenance
- **Best for**: Extracting maximum context, but performance cost is high

---

### Key Design Decisions Needed
1. **Where does time estimate info come from?**
   - Auto-extracted from assignment descriptions? (Requires Option B/C/D)
   - User manually inputs? (Works with any option)
   - AI analyzes description? (Requires description data)

2. **API Token requirement acceptable?** (Needed for B/C, not for A/D)

3. **Performance vs. Data richness trade-off?**


#### API Decisions
1. Which API Endpoints to Call
/courses — Get list of student's courses
/assignments — Get assignments for each course (due dates, point values, names)
/submissions — Track which assignments are submitted (needed?)
/syllabus_body — Course syllabus (for assignment context)
Which ones are essential vs. nice-to-have?
2. When to Fetch Data
On-demand — User clicks "Sync" button
On schedule — Every hour/day automatically in background
Hybrid — Auto-sync + manual refresh button
(On-demand is simplest to start)
3. Token Storage & Security
Store token in chrome.storage.local? (encrypted or plain?)
Should token be visible to user (they see it) or hidden?
How to handle token expiration?
Can user revoke/change token later?
4. Caching & Rate Limiting
Canvas has API rate limits (~700 requests/hour)
Should you cache results to avoid repeated API calls?
How long to keep cached data before refreshing?
What happens if user hits rate limit?
5. Scope of Data Collection
Fetch ALL courses or only active ones?
For each assignment, get full description/rubric/attachments or just basics?
Do you need submission status (submitted vs. pending)?
Track grade info?
6. Sync Strategy
Full sync each time — Fetch everything (simpler, but slower)
Incremental sync — Only fetch new/changed assignments (faster, more complex)
7. Multi-Course Handling
If student is in 4 courses, make 4 separate API calls or one batch?
How to organize data in storage (by course or flat list)?
Which of these matters most for your MVP (minimum viable product)?

---

## Step 3: Structured Data Storage - Implementation Options

### Option A: Assignment Class

```javascript
class Assignment {
  constructor(apiData) {
    this.id = apiData.id;
    this.title = apiData.name;
    this.dueDate = new Date(apiData.due_at);
    this.description = apiData.description;
    this.points = apiData.points_possible;
    this.course = apiData.course_id;
    this.submissionType = apiData.submission_types;
    this.submitted = false;
  }
}
```

**Pros:**
- Type safety (with TypeScript)
- Methods on objects (e.g., `assignment.isUrgent()`, `assignment.getContext()`)
- Encapsulation
- Familiar OOP pattern

**Cons:**
- Harder to serialize/deserialize to storage (must convert class back to plain object)
- More overhead for simple data
- Requires deserialization when reading from storage

---

### Option B: Plain Objects (Recommended for MVP)

```javascript
const assignments = apiData.map(item => ({
  id: item.id,
  title: item.name,
  dueDate: new Date(item.due_at).toISOString(),
  description: item.description,
  points: item.points_possible,
  course: item.course_id,
  courseId: item.course_id,
  submissionType: item.submission_types,
  submitted: false,
  timeEstimate: null  // filled by AI in Step 5
}));
```

**Pros:**
- Serializes/deserializes cleanly to JSON storage
- No class overhead
- Easy to query with `filter()`, `find()`, etc.
- Simpler debugging

**Cons:**
- No type safety
- No methods (have to write helper functions instead)
- Less structured

---

### Option C: Store Raw + Transformed (Two Layers)

```javascript
// Layer 1: Store raw API responses
chrome.storage.local.set({ 
  raw: {
    apiResponses: [/* raw Canvas API data */],
    lastSyncTime: "2026-01-29T..."
  }
});

// Layer 2: Transform on read
function getAssignments() {
  const raw = chrome.storage.local.get(['raw']);
  return raw.apiResponses.map(item => transformToAssignment(item));
}
```

**Pros:**
- Keeps original data (audit trail)
- Can re-transform if logic changes
- Flexible (raw data never changes; transformation logic is separate)
- Can add fields later without re-scraping

**Cons:**
- Double the storage space
- More complex
- Slower (transform on every read)

---

### Option D: JSON Schema + Validation

```javascript
const assignmentSchema = {
  id: "number",
  title: "string",
  dueDate: "ISO-8601",
  description: "string",
  points: "number",
  course: "string",
  submitted: "boolean"
};

// Validate before storing
function validateAssignment(obj) {
  // Check types match schema
}
```

**Pros:**
- Self-documenting
- Can validate data on save/load
- Catches corruption early
- Clear contract for data shape

**Cons:**
- Extra validation code
- Overkill for MVP

---

## Recommended Approach for Step 3

**Use Option B: Plain Objects**

**Why:**
- Simplest to serialize/deserialize
- Clean storage layer
- Easy to query/filter
- TypeScript works fine with interfaces if added later
- No serialization headaches

**Process:**
1. Transform Canvas API data into normalized object shape when fetching
2. Store as JSON in `chrome.storage.local`
3. Add helper functions as needed (not methods on objects)
4. Add classes later if needed (when using TypeScript, when needing methods, when object model gets complex)

---

### Recommended Data Structure

```javascript
// Stored in chrome.storage.local
{
  assignments: [
    {
      id: "12345",
      title: "Essay on Climate Change",
      dueDate: "2026-02-15T23:59:59Z",
      description: "<p>Write a 5-page essay...</p>",
      points: 100,
      course: "BIO 101",
      courseId: "5678",
      submissionType: ["online_text_entry"],
      submitted: false,
      timeEstimate: null  // Will be filled by AI in Step 5
    },
    // ... more assignments
  ],
  lastSyncTime: "2026-01-29T14:30:00Z"
}
```

---

### Do You Need Raw API Storage First?

**No.** Transform immediately when fetching from Canvas API, store the clean objects. Do NOT store raw API responses unless you need:
- Audit trail of original data
- To re-transform if logic changes significantly
- To diff what changed between syncs

For MVP, transform immediately and store clean data only.

---

## Step 4: Get Time Estimates - Implementation Options

**Goal**: Estimate how long each assignment will take to complete
**Why it matters**: Needed for scheduling, prioritization, and suggesting user availability

---

### Available Information Per Assignment

From Canvas API, you will have:

| Field | Description | Usefulness for Time Estimation |
|-------|-------------|-------------------------------|
| `title` | Assignment name | **Medium** — May hint at type: "Quiz 3", "Final Paper", "Midterm Exam" |
| `description` | Full instructions/requirements (HTML) | **High** — Contains length requirements, deliverables, complexity hints |
| `points` | Point value | **Medium** — Higher points often = more work (but not always) |
| `submissionType` | `["online_text_entry", "online_upload", "online_quiz"]` etc. | **High** — Tells you if it's essay, quiz, file upload, discussion |
| `dueDate` | When it's due | Low (doesn't affect time needed, but affects urgency) |
| `course` | Course name | Medium — Some courses are harder than others |
| `courseId` | Course ID | Low (for lookups) |
| `creditHours` | Course credit hours (1-5 typically) | **High** — Proxy for expected workload (see below) |
| `syllabus` | Course syllabus content | **Medium** — May contain assignment context, reading lists, exam details |

**Most valuable for estimation:**
1. `description` — "Write a 5-page essay" vs. "Answer 10 multiple choice questions"
2. `submissionType` — Quiz vs. Paper vs. Project
3. `title` — Detect exams/tests/midterms
4. `points` — Rough correlation with effort
5. `creditHours` — Indicates course weight/intensity
6. `syllabus` — Additional context (reading requirements, exam coverage)

---

### Credit Hours as a Time Estimation Signal

**Why credit hours matter:**
- Federal guideline: 1 credit hour = ~3 hours of work/week (1 hr class + 2 hrs outside)
- A 4-credit course expects ~12 hrs/week total; a 1-credit course expects ~3 hrs/week
- Assignments in higher-credit courses tend to be more demanding

**How to use credit hours:**
1. **Scaling factor** — Weight time estimates by credit hours
   - 3-credit course assignment: baseline estimate
   - 4-credit course assignment: estimate × 1.33
   - 1-credit course assignment: estimate × 0.33

2. **AI prompt context** — Tell the AI: "This is from a 4-credit upper-division course"
   - AI can infer higher rigor and complexity

3. **Study time for exams** — More credits = more material to study
   - 4-credit midterm: 6-8 hours study
   - 2-credit midterm: 3-4 hours study

4. **Relative prioritization** — Higher credits = bigger impact on GPA
   - Helps when time is limited: prioritize 4-credit assignment over 1-credit

**Example logic:**
```javascript
function applyCreditHourWeight(baseEstimate, creditHours) {
  const baseline = 3; // 3-credit courses are typical baseline
  const weight = creditHours / baseline;
  return baseEstimate * weight;
}

// Example:
// 2-hour essay in a 4-credit course → 2 * (4/3) = 2.67 hours
// 2-hour essay in a 2-credit course → 2 * (2/3) = 1.33 hours
```

**Note:** Credit hours alone aren't perfect—a 1-credit PE class assignment is different from a 1-credit senior seminar. Combine with other signals for best results.

---

### Special Case: Tests & Exams

**Problem:** A test itself takes 1 hour. But *studying* for it takes 5-10+ hours.

**Solution:** When assignment appears to be an exam/test:
- Detect via `title` (contains "Exam", "Midterm", "Final", "Test", "Quiz")
- Or via `submissionType` (online_quiz with high point value)
- Estimate **study time**, not test-taking time

**Study Time Estimation Factors:**
- Point value (higher = more important = more study time)
- Course difficulty (from syllabus or user history)
- Time since last exam in that course
- Coverage (midterm covers half semester, final covers all)

**Example Logic:**
```javascript
function estimateTestTime(assignment) {
  const isExam = /exam|midterm|final|test/i.test(assignment.title);
  const isQuiz = assignment.submissionType.includes('online_quiz');
  
  if (isExam) {
    // Estimate study time based on points
    if (assignment.points >= 100) return 8;  // Final exam: 8 hours study
    if (assignment.points >= 50) return 5;   // Midterm: 5 hours study
    return 3;                                 // Smaller test: 3 hours
  }
  
  if (isQuiz) {
    if (assignment.points >= 20) return 1.5; // Substantial quiz
    return 0.5;                               // Quick quiz
  }
  
  return null; // Not a test, use other estimation
}
```

**Breakable Tasks:**
Tests/exams should be broken into multiple study sessions:
- "Study for Midterm" → 5 hours total → 1 hr/day for 5 days before exam
- This ties into Step 7 (scheduling/prioritization)

---

### Key Data for Estimation (Summary)

**Primary:**
- `description` — Detailed requirements
- `submissionType` — Type of work
- `title` — Detect exams/tests
- `creditHours` — Course weight/intensity

**Secondary:**
- `points` — Effort correlation
- `syllabus` — Course context

**Most valuable for estimation:**
1. `description` — "Write a 5-page essay" vs. "Answer 10 multiple choice questions"
2. `submissionType` — Quiz vs. Paper vs. Project
3. `creditHours` — Scale estimates by course weight
4. `points` — Rough correlation with effort

---

### AI-Based Time Estimation - Considerations

**Approach:** Feed each assignment's data to an AI model that estimates time based on description, submissionType, points, title, and syllabus context.

---

#### 1. Which AI Model?

| Model | Quality | Cost | Notes |
|-------|---------|------|-------|
| GPT-4 | Excellent | ~$0.03/assignment | Most accurate, but pricey |
| GPT-3.5 | Good | ~$0.002/assignment | Cheap, usually sufficient |
| Claude | Excellent | ~$0.02/assignment | High quality alternative |
| Local (Ollama) | Varies | Free | Requires user setup, complex |
| Chrome AI | Experimental | Free | Limited, not production-ready |

---

#### 2. Where Does AI Run?

| Option | Pros | Cons |
|--------|------|------|
| API call to cloud (OpenAI, etc.) | Reliable, easy | Costs money per request |
| Your backend server | You control costs, user doesn't pay | You pay for all users |
| User's machine (local) | Free for you | Complex setup, inconsistent |

---

#### 3. Cost Analysis

- GPT-3.5: ~$0.002 per assignment
- GPT-4: ~$0.03 per assignment
- 50 assignments/semester × $0.03 = **$1.50/user**
- **Who pays?** Options:
  - You pay (bake into product cost)
  - User provides their own API key
  - Freemium (X free estimates, then pay)

---

#### 4. When to Estimate?

| Timing | Pros | Cons |
|--------|------|------|
| On sync | Automatic, user doesn't think about it | May estimate things user doesn't care about |
| On demand | User controls, saves API calls | Extra friction |
| Background (after sync) | Non-blocking, seamless | Slightly delayed estimates |

**Recommendation:** Estimate on sync for new/changed assignments.

---

#### 5. Batching

| Approach | API Calls | Cost | Complexity |
|----------|-----------|------|------------|
| One call per assignment | 50 calls for 50 assignments | Higher | Simple |
| Batch (10 assignments/call) | 5 calls for 50 assignments | Lower | Medium |
| All at once | 1 call | Lowest | Risk of token limits |

**Recommendation:** Batch 5-10 assignments per call for cost efficiency.

---

#### 6. Prompt Design

**What to include:**
- Assignment title
- Description (may need to truncate if too long)
- Submission type
- Point value
- Course name
- Syllabus context (optional, adds tokens)

**Output format options:**
- Just a number: `3.5`
- Range: `2-4 hours`
- Structured: `{ "hours": 3.5, "confidence": "medium", "breakdown": {...} }`

**Should it explain reasoning?**
- Pro: User understands estimate, can correct
- Con: More tokens = more cost

---

#### 7. Caching & Re-estimation

- Store estimate in assignment object (don't re-call AI)
- Only re-estimate if:
  - Assignment description changed
  - User manually requests re-estimate
  - Never re-estimated before

---

#### 8. User Override

- User should be able to adjust AI estimate
- "AI says 3 hours, but I know this professor—it's 5 hours"
- Store: `{ aiEstimate: 3, userEstimate: 5, finalEstimate: 5 }`
- Use `userEstimate` if set, otherwise `aiEstimate`

---

#### 9. Accuracy & Calibration (Future)

- Track actual time spent vs. estimated
- Use feedback to improve prompts
- "You estimated 3 hours but spent 5—adjust future estimates?"
- Build user-specific calibration over time

---

#### 10. Fallback if AI Fails

- API down? Rate limited? Error?
- Fallback to rule-based estimation (like test detection logic)
- Or show "Estimate unavailable" and let user input manually

---

## Step 5: Gather User Availability - Implementation Options

**Goal**: Get hours the user can work each day of the week
**Requirements**: Quick, simple UI, not annoying

---

### Option A: Default + Edit (Recommended)

Set a sensible default for all days; user can optionally edit individual days.

```javascript
// Default: 2 hours every day
const availability = {
  monday: 2,
  tuesday: 2,
  wednesday: 2,
  thursday: 2,
  friday: 2,
  saturday: 3,
  sunday: 3
};
```

**UI Flow:**
1. First time: Show defaults pre-filled
2. User can accept defaults with one click ("Looks good!")
3. Or tap individual days to adjust
4. Save and move on

**Pros:**
- Zero friction for users who don't care
- Still customizable for those who want control
- One-click to accept defaults
- Not annoying

**Cons:**
- Defaults may not fit everyone (but they can edit)

---

### Option B: Quick Slider Per Day

Show 7 sliders (Mon-Sun), each 0-8 hours.

**UI:**
```
Monday    [====|----] 2 hrs
Tuesday   [====|----] 2 hrs
Wednesday [======|--] 3 hrs
...
```

**Pros:**
- Visual and intuitive
- Quick to adjust
- See entire week at once

**Cons:**
- More UI elements
- Slightly more work than accepting defaults

---

### Option C: Single Input + Apply to All

User enters one number, applied to all days. Then edit exceptions.

**UI Flow:**
1. "How many hours per day can you work?" → `[2]`
2. Applied to all 7 days
3. "Any days different?" → User taps to edit specific days

**Pros:**
- Very fast initial setup
- Most students have similar availability daily

**Cons:**
- Extra step if weekends differ (they usually do)

---

### Option D: Weekday/Weekend Split

Ask for two numbers: weekday hours and weekend hours.

**UI:**
```
Weekdays (Mon-Fri): [2] hours
Weekends (Sat-Sun): [4] hours
```

**Pros:**
- Captures the main variation (weekdays vs weekends)
- Only 2 inputs
- Fast

**Cons:**
- Less granular (can't say "Wednesday is busy")
- May need "edit individual days" option anyway

---

### Option E: Template Presets

Offer preset templates user can pick from.

**Presets:**
- "Light load" — 1 hr/day
- "Normal" — 2 hrs weekdays, 3 hrs weekends
- "Heavy" — 3 hrs weekdays, 5 hrs weekends
- "Custom" — Edit manually

**Pros:**
- One click to set
- Covers common patterns

**Cons:**
- Still need "Custom" fallback
- Adds UI complexity

---

## Recommended Approach for Step 4

**Use Option A: Default + Edit**

**Why:**
- Fastest for users who don't care (one click)
- Full flexibility for users who want control
- Simple to implement
- Not annoying
- Can always add sliders (Option B) later for better UX

**Data Structure:**
```javascript
// Stored in chrome.storage.local
{
  availability: {
    monday: 2,
    tuesday: 2,
    wednesday: 2,
    thursday: 2,
    friday: 2,
    saturday: 3,
    sunday: 3
  }
}
```

**UI Considerations:**
- Show all 7 days with defaults pre-filled
- "Accept Defaults" button (one click, done)
- Tap any day to edit (simple number input or +/- buttons)
- Save automatically on change (no "Save" button needed)

---

## Additional Requirements for Step 4

### Easy Re-Editing
- Availability should be editable anytime (not just during initial setup)
- Accessible from main dashboard (e.g., "Edit Availability" button always visible)
- When user changes availability, algorithm re-runs and reprioritizes tasks
- Changes should be instant (no page reload)

### Future Feature: Smart Suggestions
Design code to support these features later:
1. **Workload-based suggestion** — "You have 15 hours of work this week, we suggest 2.5 hrs/day"
2. **History-based suggestion** — "You typically work 3 hrs on weekdays based on past weeks"
3. **Overload warning** — "You only have 10 hours available but 20 hours of work—consider adjusting"

**For MVP:**
- Use arbitrary defaults (2 hrs weekdays, 3 hrs weekends)
- Store availability in a way that's easy to update programmatically later
- Keep the suggestion logic separate from the storage logic (so you can swap in smart suggestions without refactoring)

**Code Structure for Future Flexibility:**
```javascript
// Separate functions for: getting defaults, getting suggestions, getting user-set values
function getDefaultAvailability() {
  return { monday: 2, tuesday: 2, ... };  // Arbitrary defaults
}

function getSuggestedAvailability(workload, history) {
  // Future: Calculate based on workload or past patterns
  return { monday: 3, tuesday: 3, ... };
}

function getUserAvailability() {
  // Returns user-set values from storage (or defaults if not set)
}

// This separation lets you swap in smart suggestions later
// without changing how the rest of the app accesses availability
```

---

## UI Input Comparison: Editing Daily Hours

**Goal:** Lowest friction way to edit hours per day (0-8 range typically)

---

### Option 1: Number Input Field

```
Monday:  [2] hrs
Tuesday: [3] hrs
```

**Pros:**
- Precise (user types exact number)
- Familiar UI element
- Supports decimals easily (1.5 hrs)

**Cons:**
- Requires keyboard focus
- Easy to mistype (e.g., "22" instead of "2")
- More clicks: tap field → clear → type → tap out
- Mobile: keyboard pops up (annoying)

**Friction level:** Medium-High

---

### Option 2: Sliders

```
Monday    [====|--------] 2 hrs
Tuesday   [======|------] 3 hrs
```

**Pros:**
- Visual feedback
- Quick drag to adjust
- No keyboard needed
- Good for approximate values

**Cons:**
- Hard to be precise (landing on exactly 2.5 is tricky)
- Takes more horizontal space
- Can feel fiddly on mobile (fat finger problem)
- Less accessible (screen readers struggle)

**Friction level:** Medium

---

### Option 3: Stepper Buttons (+/-)

```
Monday    [-] 2 hrs [+]
Tuesday   [-] 3 hrs [+]
```

**Pros:**
- Very precise (increments by 0.5 or 1)
- No keyboard needed
- Works great on mobile (big tap targets)
- Simple to understand
- Fast for small adjustments

**Cons:**
- Slow for big changes (0 to 6 = 6+ taps)
- More visual clutter (14 buttons for 7 days)

**Friction level:** Low (for small changes), Medium (for big changes)

---

### Option 4: Tap-to-Cycle

Tap the number itself to cycle through options (0 → 1 → 2 → 3 → 4 → ...)

```
Monday    [2 hrs]  ← tap to increase
Tuesday   [3 hrs]  ← tap to increase
```

**Pros:**
- Minimal UI (just the number)
- One tap per increment
- No extra buttons
- Very clean

**Cons:**
- Not obvious it's tappable (needs visual hint)
- Can only go one direction (or long-press for reverse?)
- Slow for big jumps

**Friction level:** Low (for small changes)

---

### Option 5: Segmented Buttons / Chips

```
Monday:   [0] [1] [2] [3] [4] [5+]
Tuesday:  [0] [1] [2] [3] [4] [5+]
```

**Pros:**
- One tap to set any value
- All options visible at once
- Very fast
- Clear what's selected

**Cons:**
- Takes horizontal space
- Limited range (can't easily show 0-8)
- Doesn't support decimals well

**Friction level:** Very Low (if range fits)

---

### Option 6: Inline Dropdown / Picker

```
Monday    [2 hrs ▼]
Tuesday   [3 hrs ▼]
```

**Pros:**
- Compact
- Supports any range
- Familiar pattern

**Cons:**
- Two taps (open dropdown, select value)
- Dropdown covers other content
- Slightly slower than direct input

**Friction level:** Medium

---

### Option 7: Hybrid - Stepper + Tap to Edit

```
Monday    [-] 2 hrs [+]   ← tap "2 hrs" to type directly
```

**Pros:**
- Quick adjustments with +/-
- Precise input if needed (tap number to type)
- Best of both worlds

**Cons:**
- Slightly more complex UI
- May not be obvious number is tappable

**Friction level:** Low

---

## Recommendation for Step  UI

**Best for MVP: Option 3 (Stepper Buttons)** or **Option 7 (Hybrid)**

**Why Stepper (+/-) works:**
- No keyboard = faster on mobile
- Precise increments (0.5 hr steps)
- Obvious how to use
- Low friction for typical edits (adjusting by 1-2 hours)

**Why Hybrid is even better:**
- Stepper for quick tweaks
- Tap number to type for big changes
- Covers all use cases

**Suggested Implementation:**
```
         [-] 2 hrs [+]
Monday   [-] 2 hrs [+]
Tuesday  [-] 3 hrs [+]
Wednesday[-] 2 hrs [+]
Thursday [-] 2 hrs [+]
Friday   [-] 1 hrs [+]
Saturday [-] 4 hrs [+]
Sunday   [-] 3 hrs [+]

         [Reset to Defaults]
```

- Increment: 0.5 hours per tap
- Range: 0 to 8 hours
- Tap the number to type directly (optional power-user feature)
- "Reset to Defaults" button for quick reset



