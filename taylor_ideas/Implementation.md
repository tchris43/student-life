# Implementation
## Step 1: Chrome Extension Setup
- **Approach**: Build a Chrome extension for data collection and UI
- **Storage**: Use `chrome.storage.local` for persistent local data storage
- **UI**: Expand popup window to full-page size (900×1200px) Do it by percent of screen for different sizes to accommodate the planner dashboard
- **Future Migration**: API calls will replace local storage later if cross-device sync is needed
- **Trade-offs**: Local-only storage means no cross-device sync initially, but simple to implement and easy to migrate to a backend later.

### Manifest Permissions
```json
{
  "permissions": [
    "storage"
  ],
  "host_permissions": [
    "*://*.instructure.com/*"
  ]
}
```
- **storage**: Required for `chrome.storage.local`
- **host_permissions for Canvas**: Required to make session-based API calls from popup using existing cookies
- User will see: "This extension can read and change your data on all instructure.com sites"

### Extra Notes
- Consider using Chrome sync storage for cross-device
- Maybe memoize the courses and store in the cloud


## Step 2: Scrape Required Data

### Platform-Specific Approaches

#### Canvas: Session-Based API Fetch (No Stored Token)
- **Approach**: Use Canvas REST API with session cookies (no token generation needed)
- **How it works**: Extension makes fetch requests with `credentials: 'include'`, browser sends existing Canvas session cookies
- **Manifest requirement**: `host_permissions` for `*://*.instructure.com/*`
- **User setup**: None! Just needs to be logged into Canvas

```javascript
// Example: Fetch courses using existing session
fetch('https://byu.instructure.com/api/v1/courses?enrollment_state=active', {
  credentials: 'include'
}).then(r => r.json())
```

**Pros:**
- No token generation or storage (eliminates privacy concerns)
- API reliability (structured JSON data)
- Works from popup (can fetch any Canvas data while user is logged in)
- Session expires when user logs out (automatic cleanup)

**Cons:**
- Only works while user has active Canvas session
- Need to handle "not logged in" state gracefully

#### Learning Suite: CSS Selector Scraping
- **Approach**: DOM scraping with CSS selectors (no API available)
- **How it works**: Content script injects into Learning Suite pages and reads DOM
- **Manifest requirement**: `content_scripts` matching `*://learningsuite.byu.edu/*`

**Selector Strategy:**
- Target stable attributes (data-testid, semantic roles) over styling classes
- Use multiple fallback selectors for robustness
- Page-specific scraping for different Learning Suite views

**Pros:**
- Works without any API
- No authentication concerns

**Cons:**
- Breaks when Learning Suite updates UI
- Need to maintain selector sets
- Limited to pages user has visited

---

### API Endpoints to Use (Canvas)
- `GET /courses?enrollment_state=active` — Get user's active courses
- `GET /courses/{id}/assignments` — Get assignments for each course
- `GET /courses/{id}/enrollments?user_id=self` — Get current grade/score in course
- `GET /users/self/submissions?include[]=assignment` — Track submission statuses and scores

### Data to Extract per Course
**Essential for MVP:**
- **Current grade** — Letter grade or percentage (from enrollments endpoint)
- **Course name** — For display
- **Course ID** — For linking assignments

**User Input (not scraped):**
- **Desired grade** — What grade the student wants (A, B+, etc.)

### Data to Extract per Assignment
**Essential for MVP:**
- **Name** — Assignment title
- **Due date** — When it's due (`due_at`)
- **Points possible** — Point value (identifies "big" assignments)
- **Submission status** — Key states:
  - `missing` — Past due, not submitted
  - `submitted` — Turned in, awaiting grade
  - `graded` — Has a score
  - `upcoming` — Not yet due, not submitted
- **Score** — Points earned (if graded)
- **Course info** — Which course it belongs to

**Less important for MVP (may add later):**
- Description (was for AI time estimation)
- Submission type
- Weighted category
- Credit hours

### Derived Insights (calculated from data)
- **Missing assignments** — Past due + not submitted
- **Grade gap** — Current grade vs. desired grade
- **Big upcoming assignments** — High points + due soon
- **Catch-up opportunities** — Missing work that can still be submitted

### Sync Strategy
- **Trigger**: On-demand (user clicks "Sync" button in popup)
- **Type**: Full sync (fetch all data each time for simplicity) --> Consider diff sync because canvas is pretty slow. Or Use last modified to make sure we've gotten everything new (maybe mdx canvas.) Probably not a huge issue of resyncing assignment dates.
- **Filtering**: Fetch all assignments, then filter out submitted ones before storing (only store pending work)
- **Session check**: Before syncing, verify user is logged into Canvas; if not, show "Please log into Canvas first"
- **Future optimization**: Consider incremental sync (only fetch changes) if performance becomes an issue

### Error Handling
- **Not logged in (401/403)**: Show friendly message "Please log into Canvas to sync"
- **Network error**: Show retry option
- **Rate limited**: Back off and retry

### Before Implementation
- ✅ Test session-based API fetch in browser console (see test instructions)
- Research Learning Suite page structure for selector strategy
- Verify which Canvas API endpoints return needed data

---

## Step 3: Structured Data Storage

**Approach**: Transform API data into plain objects, store in Chrome local storage

### Data Flow
1. **Fetch** — Call Canvas API endpoints (assignments, enrollments, courses)
2. **Transform** — Convert API responses into normalized plain objects
3. **Filter** — Remove graded/submitted assignments (only keep pending work)
4. **Store** — Save to `chrome.storage.local` (serialization is automatic)

### Object Structure

#### Courses
```javascript
{
  courses: [
    {
      id: "5678",
      name: "BIO 101",
      creditHours: 3,
      currentGrade: "B+",    // From Canvas enrollments API
      desiredGrade: "A"      // User input
    },
    {
      id: "5679",
      name: "CS 142",
      creditHours: 3,
      currentGrade: "A-",
      desiredGrade: "A"
    }
  ]
}
```

#### Assignments
```javascript
{
  assignments: [
    {
      id: "12345",
      title: "Essay on Climate Change",
      dueDate: "2026-02-15T23:59:59Z",
      description: "<p>Write a 5-page essay...</p>",
      pointsPossible: 100,
      score: null,              // Points earned (if graded)
      status: "upcoming",       // missing | submitted | graded | upcoming
      courseId: "5678",
      courseName: "BIO 101",
      submissionType: ["online_text_entry"],
      timeEstimate: null        // For future AI estimation
    }
  ],
  lastSyncTime: "2026-02-09T14:30:00Z"
}
```

**Assignment status values:**
- `missing` — Past due, not submitted
- `submitted` — Turned in, awaiting grade
- `graded` — Has a score
- `upcoming` — Not yet due, not submitted

#### Full Storage Structure
```javascript
// Everything stored in chrome.storage.local
{
  courses: [...],           // Array of course objects
  assignments: [...],       // Array of assignment objects
  availability: {...},      // User's weekly work hours (Step 5)
  lastSyncTime: "..."       // When data was last fetched
}
```
```

### Why Plain Objects
- Serialize/deserialize automatically with Chrome storage
- Easy to query with `filter()`, `find()`, `sort()`, etc.
- No class overhead or deserialization complexity
- Can add TypeScript interfaces later if needed

### Querying Stored Data
- Filter by course, due date, points, etc. using standard array methods
- Chrome handles JSON conversion automatically (no manual `JSON.stringify`/`parse`)

---

## Step 4: Gather User Availability

**Approach**: Get user input on how much time they have to work each week

### Default Values
- **MVP**: Arbitrary defaults (2 hrs weekdays, 3 hrs weekends)
- **Future**: Smart defaults based on:
  - Workload calculation ("You have 15 hrs of work, suggest 2.5 hrs/day")
  - Historical patterns ("You typically work 3 hrs on Tuesdays")

### UI Design
- **Input method**: Stepper buttons (+/-) for quick adjustments
- **Alternative**: Click directly on number to type exact value
- **Increment**: 0.5 hours per tap
- **Range**: 0 to 8 hours per day

### UI Layout
```
Monday     [-] 2 hrs [+]
Tuesday    [-] 2 hrs [+]
Wednesday  [-] 2 hrs [+]
Thursday   [-] 2 hrs [+]
Friday     [-] 2 hrs [+]
Saturday   [-] 3 hrs [+]
Sunday     [-] 3 hrs [+]

[Reset to Defaults]
```

### Behavior
- Always accessible from main dashboard ("Edit Availability" button)
- Changes save automatically (no "Save" button needed)
- Used to calculate if workload is realistic
- "Reset to Defaults" button to restore original values

### Data Structure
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

---

## Step 5: Analyze Academic Standing

*TODO: Implementation details needed*

