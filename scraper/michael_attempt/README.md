# 📋 Scraper Exploration Report

**Date:** March 3, 2026 &nbsp;|&nbsp; **Author:** Michael (with AI assist)

## 🎯 What This Does

Scripts that pull your courses from **Canvas** and **Learning Suite**, figure out your role (student/TA/instructor), filter to the current semester, and output structured JSON with syllabi and assignments.

There are two versions:
1. **Python scripts** — standalone, run from the command line, output to timestamped folders
2. **JS content script** — drop into a Chrome extension, auto-runs when you visit Canvas or LS

## 📁 Files

| File | What it does |
|------|-------------|
| `course_scraper.js` | 🌟 **Chrome extension content script** — works on both Canvas + LS, stores data in `chrome.storage.local` |
| `run_scraper.py` | Python orchestrator — runs both scrapers, outputs to `output_<timestamp>/` |
| `canvas_scraper.py` | Python Canvas scraper — uses the REST API |
| `ls_scraper.py` | Python LS scraper — parses HTML pages |
| `cookies.secret.json` | Auth cookies for Python scripts (gitignored) |
| `prompting_history.md` | 📝 How this was built — prompting strategies and conversation flow |

---

## 🌟 Chrome Extension Version (`course_scraper.js`)

This is the version you'll actually use in the extension. It's a single file that:

1. **Detects which site you're on** from the URL (Canvas vs LS)
2. **Scrapes only that platform's data** (courses, roles, syllabi, assignments)
3. **Stores everything in `chrome.storage.local`** so the popup can read it
4. **Throttles to once per hour** — won't re-scrape if it ran recently
5. **Only writes if data changed** — compares new vs existing JSON to avoid pointless writes

### Manifest setup

```json
{
  "permissions": ["storage"],
  "content_scripts": [{
    "matches": ["*://byu.instructure.com/*", "*://learningsuite.byu.edu/*"],
    "js": ["course_scraper.js"]
  }]
}
```

### Storage keys (readable from popup, background, anywhere)

| Key | What's in it |
|-----|-------------|
| `scraper_canvas_enumeration` | List of all Canvas courses with role + term |
| `scraper_canvas_courses` | Detailed syllabus + assignments for in-scope courses |
| `scraper_canvas_enumeration_meta` | `{ lastFetched, lastChanged }` timestamps |
| `scraper_ls_enumeration` | List of all LS courses with role + term |
| `scraper_ls_courses` | Detailed syllabus + assignments |
| `scraper_ls_enumeration_meta` | `{ lastFetched, lastChanged }` timestamps |

### Reading data from the popup

```js
chrome.storage.local.get(["scraper_canvas_courses", "scraper_ls_courses"], (data) => {
  console.log("Canvas:", data.scraper_canvas_courses);
  console.log("LS:", data.scraper_ls_courses);
});
```

---

## 🧪 Testing (without a Chrome extension)

You can test `course_scraper.js` right in the browser console. No extension needed!

**Step 1:** Open Canvas (`byu.instructure.com`) or LS (`learningsuite.byu.edu`), press F12 → Console

**Step 2:** Paste this shim (fakes `chrome.storage.local` using `localStorage`):

```js
window.chrome = window.chrome || {};
chrome.storage = chrome.storage || {};
chrome.runtime = chrome.runtime || {};
chrome.storage.local = {
    get(keys, cb) {
        const result = {};
        for (const k of keys) { const v = localStorage.getItem(k); if (v) result[k] = JSON.parse(v); }
        cb(result);
    },
    set(obj, cb) {
        for (const [k, v] of Object.entries(obj)) localStorage.setItem(k, JSON.stringify(v));
        if (cb) cb();
    }
};
```

**Step 3:** Paste the entire contents of `course_scraper.js`

**Step 4:** Check the results:
```js
JSON.parse(localStorage.getItem("scraper_canvas_enumeration"))
JSON.parse(localStorage.getItem("scraper_canvas_courses"))
```

### ✅ Tested & verified (March 3, 2026)

| What | Result |
|------|--------|
| Canvas enumeration | ✅ 4 courses found, correct roles (teacher/student), correct terms |
| Canvas in-scope filter | ✅ CS 452 correctly identified (handles null `start_at` dates) |
| Canvas per-course scrape | ✅ 48 assignments with full descriptions, categories, weights |
| Canvas syllabus | ✅ Full text + 5 extracted links |
| LS enumeration | ✅ CS 393 found, role = instructor detected |
| LS per-course scrape | ✅ 48 assignments, 6 categories with weights |
| LS syllabus | ✅ Google Drive link extracted |
| Console shim test | ✅ Works on both Canvas and LS |
| Throttle logic | ✅ Skips scrape if < 1 hour since last run |
| Change detection | ✅ Only writes to storage when data differs |

---

## 🐍 Python Version

**Run:** `.venv\Scripts\python.exe scraper\michael_attempt\run_scraper.py`

Requires `cookies.secret.json` with your session cookies (see the Python files for format). Outputs to timestamped folders:

```
output_2026-03-03_151130/
├── canvas_enumeration.json        ← All Canvas courses
├── learningsuite_enumeration.json ← All LS courses
├── CS_452_canvas.json             ← Per-course detail
└── C_S_393_ls.json                ← Per-course detail
```

---

## ✅ What's New vs Original Scrapers

| Feature | Before | Now |
|---------|--------|-----|
| 🎭 **Role detection** | ❌ None | ✅ Canvas: enrollment type. LS: `global_appID` + hidden divs |
| 📅 **Semester filtering** | ❌ None | ✅ Uses term dates, handles null start dates |
| 📋 **Structured JSON** | Raw HTML dumps | ✅ Clean schema per platform |
| 🔄 **Pagination** | First page only | ✅ Full Link-header pagination |
| 🛡️ **Error handling** | Crashes | ✅ Graceful partial results |
| ⏱️ **Smart caching** | N/A | ✅ Throttle + change detection |

## 🔑 Key Discoveries

- **Canvas `while(1);`** — every API response starts with this security prefix, must be stripped
- **Canvas null term dates** — `start_at` is often null, we fall back to checking `end_at` only
- **LS role indicators** — `global_appID`, `studentEnrollmentId` div, and "Instructor View" link
- **LS term dates** — embedded as `global_firstDayOfPeriod` / `global_lastDayOfPeriod`
- **LS subsession ID** — rotates every session, extracted automatically from splash page
- **LS cookies expire ~2 hours** — manual refresh needed (cookie automation requires admin on Windows)
- **Canvas ICS** — not needed, the REST API gives us all assignment/calendar data directly

