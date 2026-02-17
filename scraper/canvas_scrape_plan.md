# Canvas API Scrape Plan

> **Goal:** Scrape all grade-affecting data from Canvas LMS using session cookies — assignments, quizzes, tests, submissions, grades, syllabus, and grading weights — to power the Student Life scheduling extension.
>
> **Auth method:** Cookie-based session auth via `credentials: 'include'` from a Chrome extension content script running on `*.instructure.com`.
>
> **Base URL:** `https://byu.instructure.com/api/v1`

---

## Authentication: How Cookie Auth Works

Canvas uses two session cookies for authentication: `_csrf_token` and `canvas_session` (or `_legacy_normandy_session`). When a student is logged into Canvas in their browser, a **content script** injected on `*.instructure.com` pages can make `fetch()` calls to the Canvas REST API and the browser automatically attaches these cookies.

```js
// Content script approach — cookies are sent automatically
const response = await fetch("https://byu.instructure.com/api/v1/courses?per_page=50", {
  headers: {
    "accept": "application/json+canvas-string-ids, application/json",
    "x-requested-with": "XMLHttpRequest",  // Needed for Canvas to treat as API request
  },
  credentials: "include"  // Tells browser to send cookies
});
```

### Key Headers (from observed requests)

| Header | Value | Purpose |
|--------|-------|---------|
| `accept` | `application/json+canvas-string-ids, application/json` | Returns IDs as strings (safer for JS) |
| `x-requested-with` | `XMLHttpRequest` | Signals AJAX request; Canvas uses this for auth |
| `credentials` | `include` | Attaches session cookies automatically |

### Cookie Lifetime & Refresh
- Canvas session cookies typically last **several hours** (varies by institution).
- As long as the student has an active Canvas tab/session, the cookies are valid.
- If cookies expire → API returns `401 Unauthorized`. Detect this and prompt the student to visit Canvas to re-authenticate.
- **No API token needed** — this approach avoids asking students for Personal Access Tokens.

---

## Scrape Order & Endpoints

### Step 1: Get Active Courses

List all courses where the student is currently enrolled.

```
GET /api/v1/courses?enrollment_type=student
                    &enrollment_state=active
                    &include[]=total_scores
                    &include[]=syllabus_body
                    &include[]=term
                    &per_page=50
```

**Key fields returned per course:**

| Field | Use |
|-------|-----|
| `id` | Course ID for subsequent calls |
| `name` | Display name (e.g., "CS 452") |
| `course_code` | Short code |
| `syllabus_body` | Full syllabus HTML (if `include[]=syllabus_body`) |
| `term.name` | Semester name (e.g., "Winter 2026") |
| `term.start_at`, `term.end_at` | Term date boundaries |
| `enrollments[].computed_current_score` | Current overall grade % |
| `enrollments[].computed_current_grade` | Current letter grade |
| `enrollments[].computed_final_score` | Final grade % (treats missing as 0) |
| `enrollments[].computed_final_grade` | Final letter grade |

> **Note:** `include[]=total_scores` adds grade fields to each enrollment entry. The `computed_current_*` fields reflect submitted work only; `computed_final_*` treats unsubmitted as zero.

---

### Step 2: Get Assignment Groups (Categories + Weights)

For each course, fetch assignment groups to get **grading category weights** and all assignments nested under each group.

```
GET /api/v1/courses/:course_id/assignment_groups?include[]=assignments
                                                 &include[]=submission
                                                 &include[]=all_dates
                                                 &include[]=score_statistics
                                                 &override_assignment_dates=false
                                                 &per_page=50
```

> ⚡ **This is the power endpoint.** It returns assignment groups with nested assignments AND each assignment's submission status in a single call. This is what the sample in `canvas_assignments.md` uses.

**Key fields per assignment group:**

| Field | Use |
|-------|-----|
| `id` | Group ID |
| `name` | Category name (e.g., "ZyBook", "Labs", "Exams") |
| `group_weight` | Category weight as % of total grade (e.g., 20.0) |
| `rules.drop_lowest` | Number of lowest scores dropped |
| `rules.drop_highest` | Number of highest scores dropped |
| `assignments[]` | Array of all assignments in this group |

**Key fields per assignment (nested):**

| Field | Use |
|-------|-----|
| `id` | Assignment ID |
| `name` | Title |
| `description` | HTML description (for AI context) |
| `due_at` | Due date (ISO 8601) |
| `lock_at` | Lock date (after this, no submissions accepted) |
| `unlock_at` | When assignment becomes available |
| `points_possible` | Max points |
| `grading_type` | `points`, `percent`, `letter_grade`, `gpa_scale`, `pass_fail`, `not_graded` |
| `submission_types[]` | `online_quiz`, `online_upload`, `online_text_entry`, `discussion_topic`, `external_tool`, etc. |
| `is_quiz_assignment` | Boolean — true for quizzes/tests |
| `has_submitted_submissions` | Boolean — has student submitted? |
| `workflow_state` | `published`, `unpublished`, `deleted` |
| `omit_from_final_grade` | Boolean — assignment doesn't count toward grade |
| `html_url` | Direct link to assignment page |
| `all_dates[]` | Array of due dates (for overrides/sections) |
| `module_ids[]` | Which modules this belongs to |
| `submission` (if included) | Nested submission object for the current user |

**Key fields in nested submission (when `include[]=submission`):**

| Field | Use |
|-------|-----|
| `score` | Raw score earned |
| `grade` | Translated grade (letter, etc.) |
| `submitted_at` | When the student submitted |
| `late` | Boolean — was it submitted after due date? |
| `missing` | Boolean — not submitted and past due |
| `excused` | Boolean — excused from this assignment |
| `late_policy_status` | `late`, `missing`, `extended`, or `none` |
| `points_deducted` | Points deducted by late policy |
| `seconds_late` | How many seconds late the submission was |
| `workflow_state` | `submitted`, `graded`, `pending_review`, `unsubmitted` |
| `attempt` | Submission attempt number |

---

### Step 3: Get Submissions for All Assignments (Batch)

The assignment_groups endpoint with `include[]=submission` gives you submissions inline. However, if you need more detail (like submission comments or rubric scores), use the bulk submissions endpoint:

```
GET /api/v1/courses/:course_id/students/submissions?student_ids[]=self
                                                     &per_page=100
                                                     &include[]=assignment
                                                     &include[]=rubric_assessment
                                                     &include[]=total_scores
```

**When to use this instead of the Step 2 approach:**
- When you need rubric breakdowns
- When you want to filter by `workflow_state` (e.g., only `graded` or `unsubmitted`)
- When you need submission history

> **Tip:** Pass `student_ids[]=self` — Canvas allows students to query only their own submissions.

**Extra filters available:**

| Param | Values | Use |
|-------|--------|-----|
| `workflow_state` | `submitted`, `unsubmitted`, `graded`, `pending_review` | Filter by submission state |
| `submitted_since` | ISO 8601 datetime | Only submissions after a date |
| `graded_since` | ISO 8601 datetime | Only recently graded submissions (for incremental updates) |
| `grading_period_id` | period ID | Limit to a grading period |

---

### Step 4: (Optional) Get Quizzes Separately

Canvas quizzes show up as assignments (with `is_quiz_assignment: true` and `submission_types: ["online_quiz"]`), so Step 2 already captures them. However, for quiz-specific details (time limit, number of questions, allowed attempts), you can hit the Quizzes API:

```
GET /api/v1/courses/:course_id/quizzes?per_page=50
```

**Useful quiz-specific fields:**

| Field | Use |
|-------|-----|
| `time_limit` | Time limit in minutes |
| `question_count` | Number of questions |
| `allowed_attempts` | Number of allowed attempts (-1 = unlimited) |
| `quiz_type` | `practice_quiz`, `assignment`, `graded_survey`, `survey` |
| `due_at` | Due date |
| `lock_at` | When quiz closes |

> **Recommendation:** For the MVP, the assignment data from Step 2 is sufficient. Quiz details can be fetched in a later iteration if the AI needs time-limit info for time estimation.

---

## Pagination

Canvas paginates responses (default 10, max 100 items per page). Two strategies:

### Strategy A: Set `per_page=100` and Follow `Link` Headers
```
Link: <https://byu.instructure.com/api/v1/courses/33212/assignments?page=2&per_page=100>; rel="next"
```

```js
async function fetchAllPages(url) {
  let results = [];
  let nextUrl = url;
  
  while (nextUrl) {
    const res = await fetch(nextUrl, { headers: HEADERS, credentials: "include" });
    const data = await res.json();
    results = results.concat(data);
    
    // Parse Link header for next page
    const link = res.headers.get("Link") || "";
    const match = link.match(/<([^>]+)>;\s*rel="next"/);
    nextUrl = match ? match[1] : null;
  }
  return results;
}
```

### Strategy B: Use `per_page=50` (BYU's Observed Default)
The sample request in `canvas_assignments.md` uses `per_page=50`, which is what Canvas's own UI uses. For typical course sizes (10-30 assignments per course), a single page is usually enough.

> **Recommendation:** Start with `per_page=50`. Only implement multi-page fetching if you encounter courses with 50+ assignments per group.

---

## Recommended Minimal Scrape (3 API Calls Per Course)

For the MVP, you can get everything needed from just **3 calls per course** (plus 1 initial call for courses):

| # | Endpoint | Gets You |
|---|----------|----------|
| **0** | `GET /api/v1/courses?...&include[]=total_scores&include[]=syllabus_body&include[]=term` | All courses + grades + syllabus + term dates |
| **1** | `GET /api/v1/courses/:id/assignment_groups?include[]=assignments&include[]=submission&include[]=all_dates` | All categories, assignments, due dates, weights, and submission status in one shot |

**That's it — 1 + N calls** (where N = number of courses). Everything needed for the extension's scheduling and priority system comes from these two endpoint patterns.

### Optional Extras (Not Needed for MVP)

| Endpoint | When to Add |
|----------|-------------|
| `GET /api/v1/courses/:id/quizzes` | If AI needs quiz time-limit for estimation |
| `GET /api/v1/courses/:id/students/submissions?...&include[]=rubric_assessment` | If you want rubric detail for grade projection |
| `GET /api/v1/courses/:id/modules?include[]=items` | If you want to show module progress |
| `GET /api/v1/courses/:id/enrollments?user_id=self` | For detailed enrollment info (credit hours not available in Canvas API — may need manual input) |

---

## Data Mapping: Canvas → Extension Schema

Based on the data shape in `mvp_plan.md`, here's where each field comes from:

```
Extension Field           ← Canvas Source
─────────────────────────────────────────────────────────────
id                        ← assignment.id
source                    ← "canvas" (hardcoded)
courseId                  ← course.id
courseName                ← course.name
title                     ← assignment.name
description               ← assignment.description (HTML)
dueDate                   ← assignment.due_at
points                    ← assignment.points_possible
categoryName              ← assignment_group.name
categoryWeight            ← assignment_group.group_weight / 100
categoryTotalPoints       ← Σ(assignments in group).points_possible  [computed]
creditHours               ← NOT IN CANVAS API — must be user-input or hardcoded
submissionType            ← assignment.submission_types[0]
submitted                 ← submission.workflow_state !== "unsubmitted"
                            OR assignment.has_submitted_submissions
late                      ← submission.late
missing                   ← submission.missing
excused                   ← submission.excused
score                     ← submission.score
grade                     ← submission.grade
latePolicy.pointsDeducted ← submission.points_deducted
latePolicy.secondsLate    ← submission.seconds_late
latePolicy.status         ← submission.late_policy_status
estimatedHours            ← null (filled by AI service later)
type                      ← null (filled by AI service later)
subTasks                  ← null (filled by AI service later)
userTimeAdjustment        ← 0 (user adjusts later)
```

### Identifying Tests/Exams vs. Homework

Canvas doesn't have a first-class "exam" or "test" type. Use heuristics:

| Signal | Likely Type |
|--------|------------|
| `is_quiz_assignment == true` | Quiz / Test |
| `submission_types` includes `online_quiz` | Quiz / Test |
| `assignment_group.name` contains "exam", "test", "quiz", "midterm", "final" | Test / Exam |
| `submission_types` includes `online_upload`, `online_text_entry` | Homework / Paper |
| `submission_types` includes `discussion_topic` | Discussion |
| `submission_types` includes `external_tool` | External tool (ZyBook, etc.) |

> The AI service should handle type detection from the title + description as the primary method, with these signals as hints.

---

## Syllabus

The syllabus is returned as HTML in the `syllabus_body` field when you `include[]=syllabus_body` on the courses endpoint (Step 1). This gives you the instructor's raw syllabus content.

**What's in it:** Grading policies, late work policies, office hours, textbook info — useful context for the AI to reference when estimating time or detecting late policies.

**Canvas also has a Syllabus page** that lists upcoming assignments in chronological order. This is just a UI view computed from the assignments data you already get in Step 2, so no separate API call needed.

---

## Error Handling

| Scenario | Detection | Action |
|----------|-----------|--------|
| Session expired | HTTP 401 | Show badge/notification: "Visit Canvas to refresh session" |
| Rate limiting | HTTP 403 with rate-limit headers | Back off, retry after `X-Rate-Limit-Remaining` depletes. Canvas allows ~150 requests/10s for users; our 1+N calls won't hit this. |
| Course not available | HTTP 404 | Skip course, log warning |
| Network error | fetch throws | Retry once, then show error state |
| Canvas down | HTTP 5xx | Show "Canvas unavailable" message |

### Rate Limit Headers
Canvas returns these headers on every response:
- `X-Rate-Limit-Remaining` — remaining requests in current window
- `X-Request-Cost` — cost of the current request

For a student with 5 courses, we make ~6 API calls total. This is well within Canvas's limits.

---

## Implementation Notes

### When to Scrape
- **On page visit:** Content script detects any `*.instructure.com` URL → triggers scrape
- **Debounce:** Don't re-scrape if last scrape was < 5 minutes ago (use `chrome.storage.local` timestamp)
- **Incremental option:** Use `graded_since` param on submissions endpoint to only fetch recent grade changes (future optimization)

### Content Script Manifest
```json
{
  "content_scripts": [{
    "matches": ["*://*.instructure.com/*"],
    "js": ["canvas_scraper.js"],
    "run_at": "document_idle"
  }]
}
```

### CORS Note
Because the content script runs in the context of the `*.instructure.com` page, same-origin requests to `/api/v1/*` work without CORS issues. The browser sends cookies automatically.

### Things Canvas API Does NOT Provide
- **Credit hours** — not available via API. Must be manually set by student or inferred from course code.
- **Late submission policies** — Canvas has a course-level `late_policy` but it's only accessible to teachers, not students. Students can only see the *effects* (points_deducted, seconds_late) on their own submissions.
- **Estimated time** — obviously. That's what the AI service is for.

---

## Summary: What We're Scraping

| Data Category | Endpoint | Fields |
|---------------|----------|--------|
| **Courses** | `GET /api/v1/courses` | id, name, term, current grade, syllabus |
| **Assignment Groups** (Grade Categories) | `GET /api/v1/courses/:id/assignment_groups` | name, weight, drop rules |
| **Assignments** | (nested in assignment_groups response) | name, description, due_at, points, type, module |
| **Submissions** (Grades) | (nested via `include[]=submission`) | score, grade, late, missing, excused, points_deducted |
| **Syllabus** | (included in courses response) | Raw HTML body |
| **Quizzes** (future) | `GET /api/v1/courses/:id/quizzes` | time_limit, question_count, allowed_attempts |
