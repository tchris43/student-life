"""
LearningSuite Scraper Prototype
================================
Fetches assignment data from LearningSuite using provided cookies.
Extracts the embedded JSON (categories, assignments, scores) from each course.

Usage:  python ls_scraper.py

Put your cookies in scraper/cookies.txt (one line, gitignored).
"""

import json
import re
import sys
from pathlib import Path

try:
    import requests
except ImportError:
    print("pip install requests")
    sys.exit(1)

# ── Cookies ─────────────────────────────────────────────────────────────
COOKIE_FILE = Path(__file__).parent / "cookies.txt"
if not COOKIE_FILE.exists():
    print("Missing cookies.txt! Paste your LS cookies into scraper/cookies.txt (one line).")
    sys.exit(1)
COOKIES = COOKIE_FILE.read_text().strip()

BASE = "https://learningsuite.byu.edu"

SESSION = requests.Session()
SESSION.headers.update({
    "Cookie": COOKIES,
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Connection": "close",          # prevent LS from keeping connection open
    "Accept": "text/html",
})


def fetch(url):
    """Fetch a page from LS. Uses timeout and no auto-redirects to prevent hangs."""
    resp = SESSION.get(url, timeout=(5, 30), allow_redirects=False)
    resp.raise_for_status()
    return resp.text


def extract_json(html, key):
    m = re.search(rf"datastore\.{key}\.reset\((\[.*?\])\);", html, re.DOTALL)
    if not m:
        return []
    try:
        return json.loads(m.group(1))
    except json.JSONDecodeError as e:
        print(f"  x parse {key}: {e}")
        return []


def extract_var(html, name):
    m = re.search(rf"{name}\s*=\s*['\"]([^'\"]+)['\"]", html)
    return m.group(1) if m else None


def clean_html(html):
    """Strip HTML tags and normalize whitespace for AI consumption."""
    if not html:
        return ""
    text = re.sub(r"<br\s*/?>\s*", "\n", html, flags=re.IGNORECASE)
    text = re.sub(r"</p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</div>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n\s*\n", "\n\n", text)
    return text.strip()


def extract_urls(html):
    """Pull all http/https URLs from HTML (href attributes + raw text)."""
    if not html:
        return []
    # Get URLs from href attributes
    hrefs = re.findall(r'href=["\']([^"\'>]+)["\']', html)
    # Get raw URLs in text
    raw = re.findall(r'https?://[^\s<>"\')]+', html)
    # Dedupe while preserving order, skip LS internal links
    seen = set()
    urls = []
    for u in hrefs + raw:
        if u.startswith("http") and u not in seen and "learningsuite.byu.edu" not in u:
            seen.add(u)
            urls.append(u)
    return urls


def get_courses():
    print("Fetching base URL...")
    html = fetch(BASE)

    if "Central Authentication" in html or "#byuSignInButton" in html:
        print("Cookies expired - got CAS login. Refresh cookies.")
        sys.exit(1)

    # ── Find the subsession ID ──
    # LS returns a loading/splash page with a JS redirect like:
    #   window.name = 'learningsuite_tab_'+"uP6t";
    #   location.href = "\/.\/.uP6t";
    # The scraper can't execute JS, so we parse the subsession out of it.
    subsession = None

    # Try 1: location.href in the loading page JS redirect
    m = re.search(r'location\.href\s*=\s*".*?\.([A-Za-z0-9]{4})"', html)
    if m:
        subsession = m.group(1)
        print(f"  Found subsession from loading page redirect: {subsession}")

    # Try 2: global_subsessionID on a full page (if we skipped the loading page)
    if not subsession:
        m = re.search(r'global_subsessionID\s*=\s*"([^"]+)"', html)
        if m:
            subsession = m.group(1)
            print(f"  Found subsession from global var: {subsession}")

    # Try 3: any .XXXX/ or .XXXX" pattern (broadest fallback)
    if not subsession:
        m = re.search(r'\.([A-Za-z0-9]{4})[/"]', html)
        if m:
            subsession = m.group(1)
            print(f"  Found subsession from URL pattern: {subsession}")

    if not subsession:
        print("Could not find subsession. Dumping page to debug_response.html")
        Path("debug_response.html").write_text(html, encoding="utf-8")
        sys.exit(1)

    # Now fetch the actual course list page
    html = fetch(f"{BASE}/.{subsession}/student/top")
    print(f"  Fetched course list page ({len(html)} bytes)")

    courses = {}
    for m in re.finditer(
        r'href="\.([A-Za-z0-9]{4})/cid-([A-Za-z0-9_-]{12})/[^"]*"[^>]*>([\s\S]*?)</a>',
        html,
    ):
        sub, cid, raw = m.group(1), m.group(2), m.group(3)
        name = re.sub(r"<[^>]+>", "", raw).strip()
        if len(name) > 2:
            if cid not in courses or len(name) > len(courses[cid]["name"]):
                courses[cid] = {"courseID": cid, "subsession": sub, "name": name}

    return list(courses.values())


def scrape_syllabus_html(course):
    """Fetch the syllabus page for a course and return raw HTML."""
    url = f"{BASE}/.{course['subsession']}/cid-{course['courseID']}/student/syllabus"
    print(f"  Fetching syllabus: {url}")
    try:
        html = fetch(url)
        # Try to extract just the syllabus content div
        m = re.search(r'<div[^>]*id="syllabus[^"]*"[^>]*>(.*?)</div>\s*</div>', html, re.DOTALL)
        if m:
            return m.group(1)
        # Fallback: main content area
        m = re.search(r'<div[^>]*class="[^"]*content[^"]*"[^>]*>(.*?)</div>\s*(?:</div>\s*)*<footer', html, re.DOTALL)
        if m:
            return m.group(1)
        # Last resort: whole body
        m = re.search(r'<body[^>]*>(.*?)</body>', html, re.DOTALL)
        if m:
            return m.group(1)
        return html
    except Exception as e:
        print(f"  ⚠️ Could not fetch syllabus: {e}")
        return ""


def scrape_course(course):
    url = f"{BASE}/.{course['subsession']}/cid-{course['courseID']}/student/home/assignments"
    print(f"  Fetching: {url}")
    html = fetch(url)

    categories = extract_json(html, "categories")
    assignments = extract_json(html, "assignments")
    scores = extract_json(html, "scores")

    cat_map = {c["id"]: c for c in categories}
    score_map = {s.get("gbAssignmentID", s.get("assignmentID")): s for s in scores}

    print(f"  Found {len(categories)} categories, {len(assignments)} assignments, {len(scores)} scores")

    # Fetch syllabus
    syllabus_html = scrape_syllabus_html(course)
    syllabus_text = clean_html(syllabus_html) if syllabus_html else ""
    syllabus_links = extract_urls(syllabus_html) if syllabus_html else []
    if syllabus_text:
        print(f"  ✅ Syllabus: {len(syllabus_text)} chars, {len(syllabus_links)} links")
    else:
        print(f"  ⚠️ No syllabus content found")

    return {
        "course": course["name"],
        "courseID": course["courseID"],
        "syllabus_text": syllabus_text,
        "syllabus_links": syllabus_links,
        "termStart": extract_var(html, "global_firstDayOfPeriod"),
        "termEnd": extract_var(html, "global_lastDayOfPeriod"),
        "categories": [
            {"id": c["id"], "title": c["title"], "weight": c["weight"],
             "extraCredit": c["extraCredit"], "lowScoresToDrop": c["lowScoresToDrop"]}
            for c in categories
        ],
        "assignments": [
            {"id": a["id"], "name": a["name"], "dueDate": a["dueDate"],
             "fullDueTime": a["fullDueTime"], "points": a["points"], "weight": a["weight"],
             "categoryWeight": (cat_map.get(a["categoryID"]) or {}).get("weight"),
             "category": (cat_map.get(a["categoryID"]) or {}).get("title", a["categoryID"]),
             "description": a["description"], "description_text": clean_html(a["description"]),
             "extraCredit": a["extraCredit"],
             "allowLateSubmission": a["allowLateSubmission"], "latePenalty": a["latePenalty"],
             "onlineSubmission": a["onlineSubmission"], "type": a["type"],
             "score": score_map.get(a.get("gbAssignmentID"))}
            for a in assignments
        ],
    }


def main():
    print("=== LearningSuite Scraper ===\n")

    courses = get_courses()
    print(f"\nFound {len(courses)} course(s):")
    for c in courses:
        print(f"  - {c['name']}")

    if not courses:
        print("No courses found. Check cookies.")
        sys.exit(1)

    all_data = {"courses": [{"name": c["name"], "courseID": c["courseID"]} for c in courses], "courseData": []}

    for course in courses:
        print(f"\n== Scraping: {course['name']} ==")
        try:
            all_data["courseData"].append(scrape_course(course))
        except Exception as e:
            print(f"  x Error: {e}")

    output_file = Path(__file__).parent / "ls_data.json"
    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(all_data, f, indent=2, ensure_ascii=False)

    total = sum(len(d["assignments"]) for d in all_data["courseData"])
    print(f"\n=== Done! Saved to ls_data.json ===")
    print(f"Total: {total} assignments across {len(courses)} course(s)")


if __name__ == "__main__":
    main()
