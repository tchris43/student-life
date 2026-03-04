# 🧠 Prompting History

How this scraper was built through iterative AI-assisted prompting.

**Date:** March 3, 2026 &nbsp;|&nbsp; **Session length:** ~2 hours

---

## 1️⃣ Starting Point: "Move the scrapers forward"

Michael pointed to an existing `scraper_idea.md` design doc and asked the AI to review it and create an implementation plan. The repo already had earlier scraper prototypes (`ls_catalog.py`, `canvas_catalog.mjs`, `canvas_api.js`) but they lacked role detection, semester filtering, and structured output.

**Key prompt:** *"Please take a look and update the plan for review"*

---

## 2️⃣ Plan Refinement via Inline Comments

Rather than approving the first plan, Michael left **inline comments** directly on the implementation plan artifact:

- *"It would be good to note the current semester and what semester the course returned from this API is targeting"* → Added semester-aware filtering logic
- *"Not sure I see you claiming that these can enumerate courses or identify the role within the course"* → Added LS role detection as a research task
- *"I want the json to know about the role as possible but not filter based on it"* → Roles are reported, never used for filtering
- Provided `cookies.secret.json` and a HAR file for real data context

**Strategy:** Incremental feedback on the plan before writing any code.

---

## 3️⃣ Python Scrapers Built & Tested

Three Python scripts were built: `canvas_scraper.py`, `ls_scraper.py`, `run_scraper.py`. First run revealed two bugs:

- **Canvas `inScope` all false** — term `start_at` was null for all courses. Fixed by falling back to end-date-only check.
- **Canvas ICS links null** — investigated but then Michael noted: *"We don't need canvas ICS because we have an API to fetch everything right?"* → Eliminated the problem entirely.

**Strategy:** Run early, debug with real data, cut scope when a feature isn't needed.

---

## 4️⃣ Cookie Automation Attempt

Michael asked: *"Is it possible to create a script to get the cookies?"*

AI assessed confidence at ~75% and tried two approaches:
1. `rookiepy` — failed (needs Rust compiler)
2. `browser_cookie3` — installed but needed admin privileges on Windows
3. Direct SQLite read — Chrome had the DB locked

**Key prompt:** *"What is your confidence level?"* — Michael asked for an honest assessment before committing time. After two failed approaches, Michael said *"Well ok let's give up on the cookie script"* and redirected to documentation.

**Strategy:** Ask for confidence before starting uncertain work. Cut losses quickly.

---

## 5️⃣ Chrome Extension JS Port

Michael asked for a Chrome extension-ready JS version. Then refined it with **rapid inline feedback:**

- *"We'll have one content.js for both sites. So the script should detect what site it is on"* → Added `detectSite()` auto-detection
- *"The json storage should just go into local storage for now"* → Switched to `localStorage`
- *"Maybe since it is small we could use chrome local storage so the popup can have access"* → AI caught that `localStorage` is per-origin (popup can't read it!) and suggested `chrome.storage.local` instead
- *"Do you have any suggestions for this approach?"* → AI suggested once-per-hour throttle + change detection

**Key prompt:** *"How about only once per hour? And only replace the data if a hash of the data is different. What do you think, what is your confidence?"*

AI proposed a simpler alternative: **skip the hash, compare JSON strings directly, track two timestamps** (`lastFetched` vs `lastChanged`). Michael responded: *"Your idea is better, please do it."*

**Strategy:** Ask for suggestions, evaluate them, pick the best approach regardless of who suggested it.

---

## 6️⃣ Console Testing Without an Extension

Michael asked how to test without building a Chrome extension. AI provided a `chrome.storage.local` shim using `localStorage` that could be pasted into the browser console. Tested and verified on both Canvas and LS.

---

## 📌 Key Prompting Patterns Used

| Pattern | Example |
|---------|---------|
| **Inline plan critique** | Comments directly on the implementation plan artifact |
| **Confidence check** | *"What is your confidence level?"* before uncertain work |
| **Quick pivots** | *"Let's give up on the cookie script"* — cut losses, redirect |
| **Ask for suggestions** | *"Do you have any suggestions?"* — opened the door for AI to improve the design |
| **Accept better ideas** | *"Your idea is better, please do it"* — ego-free collaboration |
| **Scope reduction** | *"We don't need canvas ICS"* — eliminated unnecessary complexity |
| **Rapid iteration** | Multiple inline comments refined the JS in real-time |
