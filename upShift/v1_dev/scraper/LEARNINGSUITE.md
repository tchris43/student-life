# LearningSuite Scraping — Technical Notes

## Overview

LearningSuite (LS) is BYU's non-Canvas LMS. It has no public API — data must be
extracted from the HTML pages, which embed structured JSON inline in `<script>` tags.

Authentication is via BYU CAS + Duo 2FA. Once authenticated, the session is
maintained by a `PHPSESSID` cookie.

---

## URL Structure & Redirects

### Base URL
```
https://learningsuite.byu.edu
```
Hitting this URL while authenticated returns a **loading/splash page** that
contains a **JavaScript redirect** (not an HTTP 302). The page sets the
**subsession ID** — a random 4-character code that is part of every LS URL:

```
https://learningsuite.byu.edu/.XXXX/student/top
                                ^^^^
                            subsession ID (changes per session)
```

> **Important:** The subsession ID is different each session. It's embedded in
> every LS link and must be included in all requests. If you use the wrong one,
> LS returns an error or redirects to the base URL.
>
> **Scraper gotcha:** The base URL does NOT do an HTTP 302 redirect. It returns
> a 200 with a loading page that uses `location.href` in JS to redirect. The
> scraper must parse the subsession from this JS, not follow HTTP redirects.

### Course List (Top Page)
```
https://learningsuite.byu.edu/.XXXX/student/top
```
Contains links to each enrolled course. Course links contain a 12-character course ID:
```
.XXXX/cid-HYCZtyCt7UO9/student/home/assignments
           ^^^^^^^^^^^^
           course ID (stable across sessions)
```

### Assignments Page
```
https://learningsuite.byu.edu/.XXXX/cid-COURSE_ID/student/home/assignments
```
This is the gold mine — it contains **all assignment data as inline JSON**.

---

## Embedded Data Format

LS renders a Vue.js app. The assignments page includes a `<script>` block that
calls `datastore.*.reset([...])` with JSON arrays for:

### Categories (grade categories with weights)
```js
datastore.categories.reset([
  {
    "id": "-mvjMpwLyNoW",
    "courseID": "HYCZtyCt7UO9",
    "title": "Extra Credit Offer Report",
    "weight": 12,
    "equalAssignWeight": true,
    "lowScoresToDrop": 0,
    "extraCredit": true,
    ...
  },
  ...
]);
```

### Assignments (full assignment details)
```js
datastore.assignments.reset([
  {
    "id": "0b4EH7kdlfxd",
    "courseID": "HYCZtyCt7UO9",
    "categoryID": "W4fe1k2zBdCh",      // links to a category
    "name": "Mock Interview 6 Report",
    "description": "<p>Who did you do your mock interview with?</p>...",
    "dueDate": "2026-02-14 23:59:00",
    "fullDueTime": "Saturday, Feb 14 at 11:59pm",
    "points": 1,
    "weight": 25,
    "extraCredit": false,
    "allowLateSubmission": true,
    "lateSubmissionLimit": null,         // null = no limit
    "latePenalty": null,                 // null = no penalty specified
    "onlineSubmission": "file",          // submission type
    "type": "assignment",
    "gbAssignmentID": "Igh954ae4NaW",   // gradebook assignment ID (for score lookup)
    ...
  },
  ...
]);
```

### Scores (student's scores, only present for the authenticated student)
```js
datastore.scores.reset([...]);
```

### Key Global Variables
```js
var global_courseID = 'HYCZtyCt7UO9';
var global_subsessionID = 'XXXX';
var global_firstDayOfPeriod = '01/07/2026';
var global_lastDayOfPeriod = '04/22/2026';
```

---

## Extraction Strategy

The scraper uses regex to extract JSON from the inline script tags:
```
datastore.<key>.reset(<JSON_ARRAY>);
```

This works because:
1. LS is **not a SPA** — each page is a full HTML document
2. The JSON is **server-rendered** (not loaded via AJAX)
3. The data structure has been **stable** (LS doesn't change frequently)

---

## Authentication Notes

- **PHPSESSID** is the critical cookie for LS session auth
- Sessions expire after ~2 hours (`global_sessionMaxLifetime = 7200`)
- The subsession ID rotates each session — cannot be hardcoded
- For the Chrome extension, the content script will have access to cookies
  automatically via `credentials: 'include'` — no cookie copying needed

### Getting Cookies for the Scraper
1. Open **learningsuite.byu.edu** in Chrome (not sa.byu.edu or byu.edu)
2. Open DevTools (F12) → **Network** tab
3. Refresh the page
4. Click any request to `learningsuite.byu.edu`
5. Copy the `Cookie:` value from **Request Headers**
6. Paste into `scraper/cookies.txt`

> **Common mistake:** Copying cookies from Chrome's Application tab grabs ALL
> cookies for all byu.edu subdomains. The Network tab approach gives only the
> cookies sent to that specific domain.

---

## Redirect & Connection Behavior

```
GET learningsuite.byu.edu
  → 200 loading/splash page             (JS redirect via location.href)
  → parse subsession from: location.href = "\/.\/.XXXX"

GET /.XXXX/student/top
  → 200 HTML with course list            (links contain cid-YYYYYYY)

GET /.XXXX/cid-YYYYYYY/student/home/assignments
  → 200 HTML with inline JSON            (categories, assignments, scores)
```

### ⚠️ Connection Hanging (Critical for Scraper)
LS uses chunked transfer encoding and keeps connections open. Both Node.js
`fetch` and Python `requests` will **hang indefinitely** if you:
- Use `redirect: 'follow'` (Node) or `allow_redirects=True` (Python)
- Don't set a timeout
- Don't send `Connection: close` header

**Required settings for the scraper:**
```python
# Python
resp = SESSION.get(url, timeout=(5, 30), allow_redirects=False)
SESSION.headers['Connection'] = 'close'
```
```javascript
// Node.js
fetch(url, { headers: { ...HEADERS, Connection: 'close' }, redirect: 'manual' })
```

In the Chrome extension, this won't be an issue — the browser handles
connections and cookies natively.

---

## Other Useful Pages

| Page | URL Pattern | Data |
|------|-------------|------|
| Dashboard | `/.XXXX/cid-YYY/student/home/dashboard` | Overview |
| Grades | `/.XXXX/cid-YYY/student/gradebook` | Grade breakdown |
| Schedule | `/.XXXX/cid-YYY/student/calendar` | Calendar events |
| Syllabus | `/.XXXX/cid-YYY/student/syllabus` | Syllabus content |

---

## Sample Data

See `scraper/sample_api/learningsuite_assignements.md` for a full
raw HTML response from the assignments page (instructor view, C S 393).
Cookies have been removed — see `scraper/cookies.txt` (gitignored).
