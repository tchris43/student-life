# How the LS Scraper Works — A Complete Walkthrough

> This doc explains cookies, fetching, scraping, how `ls_scraper.js` works line by line, how Canvas is different, and how to keep iterating.

---

## Part 1: The Big Picture — Why This Is Hard

When you log into Learning Suite in your browser, you see your assignments. Easy. But your Chrome extension needs to see them too — **without you manually copy-pasting anything**. The problem: Learning Suite doesn't offer an API (a door for programs to walk through). Canvas does. So we need two different strategies.

### Canvas: Has an API ✅
Canvas exposes REST API endpoints like:
```
https://byu.instructure.com/api/v1/courses/33212/assignment_groups?include[]=assignments
```
You hit that URL, and Canvas hands back clean JSON data — structured, predictable, documented. This is like ordering from a restaurant menu. You ask for item #5, you get item #5.

Your `sample_api/canvas_assignments.md` file shows exactly what Canvas returns — a big JSON array of assignment objects with fields like `name`, `due_at`, `points_possible`, etc. This sample data is **your reference** for knowing what fields exist and what they look like.

### Learning Suite: No API, Must Scrape 🔧
Learning Suite has no API. So instead, we do something cleverer: we look at the **actual HTML page** that LS sends to your browser, and we find the data buried inside it.

It turns out LS embeds structured data (JSON arrays) directly in `<script>` tags in the HTML. This is like finding the restaurant's ingredient list taped to the back of the menu — it's not meant for you, but it's there and it's useful.

Your `sample_api/learningsuite_assignements.md` shows what that full HTML page looks like — so you can study the structure and understand what your scraper needs to find in it.

---

## Part 2: Cookies — What They Are and Why You Need Them

### The Problem
When you visit `learningsuite.byu.edu`, BYU's login system (CAS) verifies you're a real student. After that, Learning Suite gives your browser a **cookie** — a small piece of text that essentially says "this person already logged in, let them through."

Every time your browser makes another request to LS, it automatically sends that cookie along. LS checks it and says "yep, I recognize you" and gives you your data.

### What a Cookie Actually Is
A cookie is just a key-value pair stored by your browser:
```
PHPSESSID=lr6hbmm4jvqk1ch012r3nuh0ne7a6j8m...
```
- **Key**: `PHPSESSID` (PHP Session ID — LS runs on PHP)
- **Value**: A long random string that identifies your session

Your browser sends this with every request via a `Cookie:` header. It's like a wristband at an event — you show it, they let you in without checking your ID again.

### Why the Scraper Needs Cookies
When you run `ls_scraper.js` (with Node.js, outside the browser), there's **no browser session** — so there's no automatic cookie. You have to manually copy your cookie from the browser and paste it into `cookies.txt`, then the scraper reads it and attaches it to every request it makes.

### How to Get Your Cookies
1. Open Learning Suite in Chrome
2. Open DevTools (F12)
3. Go to **Network** tab
4. Click on any request to `learningsuite.byu.edu`
5. In the **Headers** section, find the `Cookie:` line
6. Copy the entire value
7. Paste it into `scraper/cookies.txt`

### Cookie Lifespan
- `PHPSESSID` expires after **2 hours** of inactivity
- When it expires, the scraper will get a CAS login page instead of data
- You'll need to refresh your cookies (log into LS again, copy again)

### Why This Won't Matter in the Extension
In the final Chrome extension, the **content script** runs inside the browser tab where you're already logged in. Cookies are automatic — `credentials: 'include'` tells `fetch()` to send them. No `cookies.txt` needed. The scraper prototype is just for development/testing.

---

## Part 3: `ls_scraper.js` — Line by Line

### Setup (Lines 1-26)
```javascript
const fs = require("fs");
```
Imports Node's file system module — we need it to read `cookies.txt` and write the output JSON.

```javascript
if (!fs.existsSync("cookies.txt")) {
    console.error("Missing cookies.txt! ...");
    process.exit(1);
}
const COOKIES = fs.readFileSync("cookies.txt", "utf8").trim();
```
Reads your cookies from the file. If the file doesn't exist, it exits with an error. `.trim()` removes any trailing newline.

```javascript
const HEADERS = {
    accept: "text/html,...",
    "accept-language": "en-US,en;q=0.9",
    cookie: COOKIES,
    "user-agent": "Mozilla/5.0 ...",
};
```
These are the HTTP headers sent with every request. The important one is `cookie: COOKIES` — this is how we pretend to be your browser session.

### Helper Functions (Lines 28-47)

#### `fetchPage(url)` — Makes a web request
```javascript
async function fetchPage(url) {
    const res = await fetch(url, { headers: HEADERS, redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
    return res.text();
}
```
This is the core action: **fetch a web page**. It's like typing a URL in your browser, except programmatically. `fetch()` is a built-in function that:
1. Sends an HTTP GET request to the URL
2. Attaches our headers (including the cookie)
3. Follows any redirects (LS does a lot of redirecting)
4. Returns the HTML text of the page

`async/await` means "this takes time (network request), so wait for it to finish before continuing."

#### `extractJSON(html, key)` — Finds embedded data
```javascript
function extractJSON(html, key) {
    const re = new RegExp("datastore\\." + key + "\\.reset\\((\\[.*?\\])\\);", "s");
    const m = html.match(re);
    if (!m) return [];
    try { return JSON.parse(m[1]); }
    catch (e) { return []; }
}
```
**This is the heart of the scraper.** Learning Suite embeds data in its HTML like this:
```javascript
datastore.categories.reset([{...}, {...}, ...]);
datastore.assignments.reset([{...}, {...}, ...]);
datastore.scores.reset([{...}, {...}, ...]);
```
The regex `datastore\.categories\.reset\((\[.*?\])\)` captures everything between the parentheses — which is a JSON array. Then `JSON.parse()` turns that string into actual JavaScript objects you can work with.

Think of it as: the HTML page is a big document, and somewhere in the middle is a treasure chest (the JSON array). The regex is the map that finds the treasure chest, and `JSON.parse` opens it.

#### `extractVar(html, name)` — Finds simple variables
```javascript
function extractVar(html, name) {
    const m = html.match(new RegExp(name + "\\s*=\\s*['\"]([^'\"]+)['\"]"));
    return m ? m[1] : null;
}
```
LS also has simple variable assignments in the page like:
```javascript
var global_firstDayOfPeriod = '01/07/2026'
```
This function extracts those values with a simpler regex.

### Step 1: Discover Courses (Lines 49-90)

```javascript
async function getCourses() {
    const baseHtml = await fetchPage(BASE);
```
Fetches the LS homepage. If your cookies are valid, you get the dashboard. If expired, you get the CAS login page.

```javascript
    if (baseHtml.includes("Central Authentication") || baseHtml.includes("#byuSignInButton")) {
        console.error("x  Cookies expired -- got CAS login page.");
        process.exit(1);
    }
```
**Cookie validation check.** If the HTML contains CAS login elements, your cookies are dead. This is the most common failure — just refresh your cookies.

```javascript
    const subMatch = baseHtml.match(/\.([A-Za-z0-9]{4})\//);
    const subsession = subMatch ? subMatch[1] : null;
```
LS uses a **subsession ID** — a 4-character code (like `SU4e`) that rotates each time you log in. Every URL on LS includes it: `/.SU4e/student/top`. The scraper finds it in the page.

```javascript
    const courses = new Map();
    const re = /href="\.([A-Za-z0-9]{4})\/cid-([A-Za-z0-9_-]{12})\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
```
The course list page has links like:
```html
<a href=".SU4e/cid-HYCZtyCt7UO9/student/home">CS 393 – Collaborative Probl Solving</a>
```
The regex extracts:
- Group 1: subsession (`SU4e`)
- Group 2: course ID (`HYCZtyCt7UO9`)  
- Group 3: course name (with HTML stripped)

### Step 2: Scrape One Course (Lines 92-147)

```javascript
async function scrapeCourse(course) {
    const url = BASE + "/." + course.subsession + "/cid-" + course.courseID + "/student/home/assignments";
    const html = await fetchPage(url);
```
Builds the URL to the course's assignments page and fetches it. This is the page that contains all the embedded JSON.

```javascript
    const categories = extractJSON(html, "categories");
    const assignments = extractJSON(html, "assignments");
    const scores = extractJSON(html, "scores");
```
Extracts the three data arrays from the page. **Categories** are grade buckets (Homework 40%, Exams 30%, etc.). **Assignments** are individual items. **Scores** are your grades.

```javascript
    const catMap = {};
    for (const c of categories) catMap[c.id] = c;
```
Builds a lookup table so we can find a category by ID. Each assignment has a `categoryID` field — this lets us attach the category weight/name to each assignment.

The return object maps each assignment to a clean structure with all the fields we need:
```javascript
return {
    id: a.id,
    name: a.name,
    dueDate: a.dueDate,
    points: a.points,
    categoryWeight: cat.weight || null,
    category: cat.title || a.categoryID,
    description: a.description,
    allowLateSubmission: a.allowLateSubmission,
    latePenalty: a.latePenalty,
    score: score,
    // ...etc
};
```

### Main Function (Lines 149-183)
Ties it all together: get courses → scrape each one → save everything to `ls_data_taylor.json`.

---

## Part 4: Why the Sample API Files Matter

The `sample_api/` folder contains **real responses** from Canvas and LS. Think of them as:

| Purpose | Analogy |
|---------|---------|
| **Know what data is available** | Reading the packaging before opening the box |
| **Design your data schema** | You can't decide what to store until you know what exists |
| **Debug the scraper** | Compare scraper output to the original to see if you're missing anything |
| **Develop without being online** | You can study the data structure without logging into LS |

For example, looking at the LS sample, you can see that assignments have `allowLateSubmission`, `latePenalty`, `extraCredit` fields — things you might not have known about without seeing the raw data.

---

## Part 5: How to Iterate on the Scraper

### Running It
```bash
cd scraper
node ls_scraper.js
```
If it works, you get `ls_data_taylor.json` with all your course data.

### Common Failures and Fixes

| Symptom | Cause | Fix |
|---------|-------|-----|
| "Cookies expired -- got CAS login page" | `PHPSESSID` expired | Refresh cookies from browser DevTools |
| "Missing cookies.txt!" | File doesn't exist | Create it and paste cookies |
| "No courses found" | Subsession parsing failed | Check if LS changed their HTML structure |
| "HTTP 403" | LS rejecting the request | Cookie might be incomplete — copy the whole string |
| Empty categories/assignments arrays | `extractJSON` regex didn't match | LS may have changed the `datastore.X.reset()` pattern |

### Things to Test and Verify
1. **Run it and check the output JSON** — open `ls_data_taylor.json` and verify it has your real courses and assignments
2. **Compare to what you see in LS** — do the assignment names, due dates, and point values match?
3. **Check for missing fields** — is `description` populated? Is `categoryWeight` a real number?
4. **Test with multiple courses** — make sure it handles more than one LS course
5. **Test with an expired cookie** — verify it fails gracefully with the error message

### Next Steps for the Scraper
1. **Confirm data completeness** — does the scraper get everything the MVP needs? Cross-check against the data schema in `mvp_plan.md`
2. **Build the Canvas equivalent** — similar concept but using the REST API instead of HTML scraping (much easier — structured JSON comes back directly)
3. **Move logic into a content script** — when it's time to build the Chrome extension, the same `extractJSON` logic works, but `fetchPage` becomes unnecessary because the content script *is already on the page*

---

## Part 6: Scraping vs. API — A Comparison

|  | Canvas (API) | Learning Suite (Scraping) |
|--|-------------|--------------------------|
| **How it works** | Request a URL, get clean JSON back | Request a URL, get an HTML page, dig through it for data |
| **Reliability** | High — APIs are stable contracts | Lower — HTML can change without warning |
| **Data format** | Structured JSON | JSON buried inside `<script>` tags in HTML |
| **Authentication** | Session cookie (same as scraping) | Session cookie via `PHPSESSID` |
| **In the extension** | Content script calls `fetch()` with `credentials: 'include'` | Content script reads `document` or `fetch()`es the page and runs regex |
| **Documentation** | Canvas has public API docs | No docs — we reverse-engineered the structure |

The key insight: **both approaches end up with the same thing** — a JSON object per assignment with title, due date, points, etc. The difference is just how much work it takes to get there.
