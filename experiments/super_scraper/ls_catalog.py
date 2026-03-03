"""
ls_catalog.py — Snap-shot RAG Content Scraper (Learning Suite)

Crawls all active LS courses and builds a rich content catalog for vectorization.

For each course it collects:
  - Course metadata (name, ID, term dates)
  - Cleaned syllabus text + external links (e.g. Google Drive)
  - Schedule/calendar data (week-by-week topics)
  - Content/pages tab links and resources
  - Assignments with descriptions

Output: ls_content.json  (git-ignored, can be large)

Run: python experiments/super_scraper/ls_catalog.py
"""

import json
import re
import sys
import time
from pathlib import Path

try:
    import requests
except ImportError:
    print("pip install requests")
    sys.exit(1)

# ── Config ───────────────────────────────────────────────────────────────

ROOT = Path(__file__).parent.parent.parent
COOKIE_FILE = ROOT / "scraper" / "cookies.txt"
if not COOKIE_FILE.exists():
    print("❌ Missing cookies.txt! Paste your LS cookies into scraper/cookies.txt")
    sys.exit(1)
COOKIES = COOKIE_FILE.read_text().strip()

BASE = "https://learningsuite.byu.edu"
SESSION = requests.Session()
SESSION.headers.update({
    "Cookie": COOKIES,
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Connection": "close",
    "Accept": "text/html",
})


# ── Helpers ──────────────────────────────────────────────────────────────

def fetch(url):
    """Fetch a page from LS with timeout and no auto-redirects."""
    resp = SESSION.get(url, timeout=(5, 30), allow_redirects=False)
    
    # GUARD: If we get a login page or the subsession generator, our session expired
    if "location.href" in resp.text and "subsessionID" in resp.text:
        print("\n❌ CRITICAL: LS subsession expired! Aborting to prevent overwriting with empty data.")
        sys.exit(1)
        
    resp.raise_for_status()
    return resp.text


def clean_html(html):
    """Strip HTML tags and normalize whitespace for AI consumption."""
    if not html:
        return ""
    text = re.sub(r"<br\s*/?>", "\n", html, flags=re.IGNORECASE)
    text = re.sub(r"</p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</div>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n\s*\n", "\n\n", text)
    return text.strip()


def extract_urls(html):
    """Pull all external http/https URLs from HTML."""
    if not html:
        return []
    hrefs = re.findall(r'href=["\'](https?://[^"\'<>]+)["\']', html)
    raw = re.findall(r'https?://[^\s<>"\']+', html)
    seen = set()
    urls = []
    for u in hrefs + raw:
        u = u.rstrip(".,;)")
        if u not in seen and "learningsuite.byu.edu" not in u:
            seen.add(u)
            urls.append(u)
    return urls


def extract_json_var(html, var_name):
    """Extract a JS variable assignment like `let varName = [...];` from HTML."""
    m = re.search(rf'let\s+{var_name}\s*=\s*(\[[\s\S]*?\]);', html)
    if m:
        try:
            return json.loads(m.group(1))
        except json.JSONDecodeError:
            pass
    return None


def extract_datastore(html, key):
    """Extract LS datastore pattern like `datastore.key.reset([...]);`"""
    m = re.search(rf"datastore\.{key}\.reset\((\[.*?\])\);", html, re.DOTALL)
    if m:
        try:
            return json.loads(m.group(1))
        except json.JSONDecodeError:
            pass
    return []


def extract_var(html, name):
    """Extract a simple JS variable like `var name = 'value';`"""
    m = re.search(rf"{name}\s*=\s*['\"]([^'\"]+)['\"]", html)
    return m.group(1) if m else None


def build_url(course, tab):
    """Build a course tab URL."""
    return f"{BASE}/.{course['subsession']}/cid-{course['courseID']}/student/{tab}"


# ── Course Discovery ────────────────────────────────────────────────────

def get_courses():
    """Find all active courses and their subsession IDs."""
    print("📚 Fetching LS courses...")
    html = fetch(BASE)

    if "Central Authentication" in html or "#byuSignInButton" in html:
        print("❌ Cookies expired — got CAS login page. Refresh cookies.")
        sys.exit(1)

    # Find subsession ID from the loading page redirect
    m = re.search(r'location\.href\s*=\s*".*?\.([A-Za-z0-9]{4})"', html)
    if not m:
        m = re.search(r'global_subsessionID\s*=\s*"([^"]+)"', html)
    if not m:
        print("❌ Could not find subsession ID")
        Path(__file__).parent.joinpath("debug_splash.html").write_text(html, encoding="utf-8")
        sys.exit(1)

    subsession = m.group(1)
    print(f"   Subsession: {subsession}")

    # Fetch course list
    html = fetch(f"{BASE}/.{subsession}/student/top")
    courses = {}
    for m in re.finditer(
        r'href="\.([A-Za-z0-9]{4})/cid-([A-Za-z0-9_-]{12})/[^"]*"[^>]*>([\s\S]*?)</a>', html
    ):
        sub, cid, raw = m.group(1), m.group(2), m.group(3)
        name = re.sub(r"<[^>]+>", "", raw).strip()
        if len(name) > 2:
            if cid not in courses or len(name) > len(courses[cid]["name"]):
                courses[cid] = {"courseID": cid, "subsession": sub, "name": name}

    result = list(courses.values())
    for c in result:
        print(f"   ✅ {c['name']}")
    return result


# ── Tab Discovery ────────────────────────────────────────────────────────

def discover_tabs(course):
    """Find which tabs (nav items) a course has."""
    url = build_url(course, "home/dashboard")
    try:
        html = fetch(url)
        tabs = set(re.findall(r'student/(\w+)', html))
        # Filter to known useful tabs
        known_tabs = {'home', 'calendar', 'syllabus', 'pages', 'content',
                      'exam', 'gradebook', 'assignments', 'dashboard'}
        return sorted(tabs & known_tabs)
    except Exception as e:
        print(f"      ⚠️ Could not discover tabs: {e}")
        return []


# ── Syllabus Scraper ────────────────────────────────────────────────────

def scrape_syllabus(course):
    """
    Fetch the syllabus page and return cleaned text + external links.
    Strips out LS navigation, JS require() blocks, and footer boilerplate.
    """
    url = build_url(course, "syllabus")
    print(f"   📜 Fetching syllabus...")
    try:
        html = fetch(url)

        # Strategy: remove known LS boilerplate, then clean what's left
        # 1. Remove <script> and <style> blocks entirely
        cleaned = re.sub(r'<script[^>]*>[\s\S]*?</script>', '', html, flags=re.IGNORECASE)
        cleaned = re.sub(r'<style[^>]*>[\s\S]*?</style>', '', cleaned, flags=re.IGNORECASE)

        # 2. Remove the sidebar navigation
        cleaned = re.sub(r'<nav[\s\S]*?</nav>', '', cleaned, flags=re.IGNORECASE)

        # 3. Remove LS footer
        cleaned = re.sub(r'<footer[\s\S]*?</footer>', '', cleaned, flags=re.IGNORECASE)

        # 4. Remove the LS header/course-selector area
        cleaned = re.sub(r'<header[\s\S]*?</header>', '', cleaned, flags=re.IGNORECASE)

        # 5. Try to find just the main content area
        main_content = None
        # Look for a content div
        m = re.search(r'<div[^>]*class="[^"]*mainContent[^"]*"[^>]*>([\s\S]*?)(?=<footer|$)', cleaned)
        if m:
            main_content = m.group(1)
        else:
            # Fallback: grab the body
            m = re.search(r'<body[^>]*>([\s\S]*)</body>', cleaned, re.IGNORECASE)
            if m:
                main_content = m.group(1)
            else:
                main_content = cleaned

        syllabus_text = clean_html(main_content)
        
        # Strip common LS boilerplate phrases that leak through
        boilerplate = [
            "Learning Suite", "Dark Mode", "LS Help", "All Courses",
            "Messages", "Preferences", "Help", "Logout",
            "HomeExamsGradesScheduleSyllabus", "Home Exams Grades Schedule Syllabus",
        ]
        for phrase in boilerplate:
            syllabus_text = syllabus_text.replace(phrase, "")
        # Remove the course name / term / student name header lines
        # These appear as repeated lines at the top like:
        #   Winter 2026\n C S 393 – Collaborative...\n C S 393\n Winter 2026\n...
        lines = syllabus_text.split("\n")
        # Find where the real content starts (skip lines that are just course name/term/nav)
        content_start = 0
        for i, line in enumerate(lines):
            stripped = line.strip()
            if stripped and not any(x in stripped for x in ["Winter 20", "Spring 20", "Fall 20", "Summer 20", "Taylor", "Syllabus", course["name"][:15]]):
                # Check if this line has actual content (not just a nav item)
                if len(stripped) > 20 or "http" in stripped or "drive.google" in stripped:
                    content_start = i
                    break
        syllabus_text = "\n".join(lines[content_start:]).strip()
        syllabus_text = re.sub(r"\n\s*\n\s*\n", "\n\n", syllabus_text)
        
        syllabus_links = extract_urls(html)  # Get links from original HTML (before cleaning)

        # Detect "link-only" syllabi (like CS 393's Google Drive link)
        drive_links = [l for l in syllabus_links if "drive.google.com" in l or "docs.google.com" in l]

        return {
            "text": syllabus_text,
            "links": syllabus_links,
            "driveLinks": drive_links,
            "isLinkOnly": len(syllabus_text) < 200 and len(drive_links) > 0,
        }
    except Exception as e:
        print(f"      ⚠️ Could not fetch syllabus: {e}")
        return {"text": "", "links": [], "driveLinks": [], "isLinkOnly": False}


# ── Schedule/Calendar Scraper ────────────────────────────────────────────

def scrape_schedule(course):
    """
    Fetch the calendar/schedule tab and extract week-by-week topic data.
    LS stores schedule items in embedded JS variables.
    """
    url = build_url(course, "calendar")
    print(f"   📅 Fetching schedule...")
    try:
        html = fetch(url)

        # Save debug HTML for inspection
        debug_path = Path(__file__).parent / f"debug_ls_calendar_{course['courseID']}.html"
        debug_path.write_text(html, encoding="utf-8")

        # LS calendar page uses these JS variables:
        #   let eventArray = [...];   (the schedule events)
        #   let columns = [...];      (category columns like "Practice", "Exams")
        schedule_items = extract_json_var(html, "eventArray")
        if not schedule_items:
            schedule_items = extract_json_var(html, "scheduleItems")
        if not schedule_items:
            schedule_items = extract_json_var(html, "calendarItems")
        
        # Also grab columns (categories for the schedule)
        columns = extract_json_var(html, "columns") or []

        # Also try to find any schedule-like table in the HTML
        if not schedule_items:
            # Look for table rows that might contain schedule data
            rows = re.findall(r'<tr[^>]*>([\s\S]*?)</tr>', html)
            if len(rows) > 2:  # more than just a header
                schedule_items = []
                for row in rows:
                    cells = re.findall(r'<td[^>]*>([\s\S]*?)</td>', row)
                    if cells:
                        schedule_items.append({
                            "cells": [clean_html(c) for c in cells]
                        })

        if schedule_items:
            print(f"      ✅ Found {len(schedule_items)} schedule events")
            if columns:
                print(f"      📊 Schedule columns: {', '.join(c.get('title','?') for c in columns)}")
        else:
            # Fallback: extract any visible text content from the schedule page
            page_text = clean_html(html)
            # Remove common LS boilerplate from the text
            for phrase in ["Learning Suite", "Dark Mode", "LS Help", "All Courses", "Messages", "Preferences", "Help", "Logout"]:
                page_text = page_text.replace(phrase, "")
            page_text = re.sub(r"\n\s*\n\s*\n", "\n\n", page_text).strip()

            if len(page_text) > 100:
                print(f"      ⚠️ No structured data, but found {len(page_text)} chars of text")
                return {"items": [], "rawText": page_text}
            else:
                print(f"      ⚠️ No schedule data found")

        return {"items": schedule_items or [], "columns": columns, "rawText": None}
    except Exception as e:
        print(f"      ⚠️ Could not fetch schedule: {e}")
        return {"items": [], "rawText": None}


# ── Content/Pages Tab Scraper ─────────────────────────────────────────────

def scrape_content_tab(course, tab_name="pages"):
    """
    Fetch the content/pages tab and extract resource links and text.
    Tab name varies by course: could be 'pages', 'content', or 'learningpath'.
    """
    url = build_url(course, tab_name)
    print(f"   📄 Fetching {tab_name} tab...")
    try:
        html = fetch(url)

        # Save debug HTML
        debug_path = Path(__file__).parent / f"debug_ls_{tab_name}_{course['courseID']}.html"
        debug_path.write_text(html, encoding="utf-8")

        resources = []

        # 1. Try to extract structured data from JS variables
        for var_name in ["pathUnits", "contentItems", "pages", "pageItems", "learningPathUnits"]:
            items = extract_json_var(html, var_name)
            if items:
                print(f"      ✅ Found {len(items)} items in '{var_name}'")
                for item in items:
                    if isinstance(item, dict):
                        resources.append({
                            "title": item.get("title") or item.get("name") or "Untitled",
                            "description": clean_html(item.get("description", "")),
                            "type": item.get("type", "unknown"),
                            "links": extract_urls(json.dumps(item)),
                            "source": var_name,
                        })
                break  # Found structured data, no need to continue

        # 2. Fallback: extract links from the HTML
        if not resources:
            links = []
            for m in re.finditer(r'href=["\'](https?://[^"\']+)["\'][^>]*>([\s\S]*?)</a>', html):
                href, text = m.group(1), clean_html(m.group(2))
                if "learningsuite.byu.edu" not in href and len(text) > 1:
                    links.append({"name": text, "url": href})

            # Also check for file download links (internal LS links)
            for m in re.finditer(r'href=["\'](/[^"\']*download[^"\']*)["\'][^>]*>([\s\S]*?)</a>', html):
                href, text = m.group(1), clean_html(m.group(2))
                links.append({"name": text, "url": f"{BASE}{href}"})

            if links:
                print(f"      ✅ Found {len(links)} links")
                for link in links:
                    resources.append({
                        "title": link["name"],
                        "description": "",
                        "type": "link",
                        "links": [link["url"]],
                        "source": "html",
                    })
            else:
                print(f"      ⚠️ No resources found in {tab_name} tab")

        return resources
    except Exception as e:
        print(f"      ⚠️ Could not fetch {tab_name} tab: {e}")
        return []


# ── Assignment Scraper ─────────────────────────────────────────────────────

def scrape_assignments(course):
    """Fetch assignments + categories from the assignments page."""
    url = build_url(course, "home/assignments")
    print(f"   📝 Fetching assignments...")
    try:
        html = fetch(url)

        categories = extract_datastore(html, "categories")
        assignments = extract_datastore(html, "assignments")
        scores = extract_datastore(html, "scores")

        cat_map = {c["id"]: c for c in categories}
        score_map = {s.get("gbAssignmentID", s.get("assignmentID")): s for s in scores}

        print(f"      ✅ {len(assignments)} assignments in {len(categories)} categories")

        result = []
        for a in assignments:
            cat = cat_map.get(a.get("categoryID"), {})
            result.append({
                "id": a["id"],
                "name": a["name"],
                "dueDate": a.get("dueDate"),
                "points": a.get("points"),
                "category": cat.get("title", "Unknown"),
                "description": clean_html(a.get("description", "")),
                "type": a.get("type"),
            })

        return {
            "termStart": extract_var(html, "global_firstDayOfPeriod"),
            "termEnd": extract_var(html, "global_lastDayOfPeriod"),
            "categories": [{"title": c["title"], "weight": c["weight"]} for c in categories],
            "assignments": result,
        }
    except Exception as e:
        print(f"      ⚠️ Could not fetch assignments: {e}")
        return {"termStart": None, "termEnd": None, "categories": [], "assignments": []}


# ── Main ─────────────────────────────────────────────────────────────────

def main():
    print("🚀 LS Content Scraper — RAG Pipeline\n")

    courses = get_courses()
    if not courses:
        print("❌ No courses found. Check cookies.")
        sys.exit(1)

    catalog = []

    for course in courses:
        print(f"\n{'─' * 60}")
        print(f"🎓 {course['name']} (ID: {course['courseID']})")
        print(f"{'─' * 60}")

        # Discover available tabs
        tabs = discover_tabs(course)
        print(f"   📋 Available tabs: {', '.join(tabs)}")
        
        # GUARD: No tabs means something is wrong (maybe course is unpublished or API changed)
        if not tabs:
            print(f"      ❌ No tabs discovered! Skipping course {course['name']} to prevent saving an empty skeleton.")
            continue

        # Scrape syllabus
        syllabus = scrape_syllabus(course)
        if syllabus["text"]:
            preview = syllabus["text"][:80].replace("\n", " ")
            print(f"      ✅ Syllabus: {len(syllabus['text'])} chars — \"{preview}...\"")
            if syllabus["isLinkOnly"]:
                print(f"      📎 Link-only syllabus: {syllabus['driveLinks']}")
        time.sleep(0.15)

        # Scrape schedule
        schedule = scrape_schedule(course)
        time.sleep(0.15)

        # Scrape content/pages tab (if available)
        content = []
        content_tabs = [t for t in tabs if t in ("pages", "content", "learningpath")]
        for tab in content_tabs:
            content.extend(scrape_content_tab(course, tab))
            time.sleep(0.15)

        # Scrape assignments
        assignment_data = scrape_assignments(course)
        time.sleep(0.15)

        catalog.append({
            "courseId": course["courseID"],
            "courseName": course["name"],
            "tabs": tabs,
            "syllabus": syllabus,
            "schedule": schedule,
            "content": content,
            "termStart": assignment_data["termStart"],
            "termEnd": assignment_data["termEnd"],
            "categories": assignment_data["categories"],
            "assignments": assignment_data["assignments"],
            "counts": {
                "assignments": len(assignment_data["assignments"]),
                "scheduleItems": len(schedule.get("items", [])),
                "contentResources": len(content),
            },
        })

    # Save output
    out_path = Path(__file__).parent / "ls_content.json"
    out_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False), encoding="utf-8")

    total_assignments = sum(c["counts"]["assignments"] for c in catalog)
    total_schedule = sum(c["counts"]["scheduleItems"] for c in catalog)
    total_content = sum(c["counts"]["contentResources"] for c in catalog)

    print(f"\n{'═' * 60}")
    print(f"✅ Done! Saved to: ls_content.json")
    print(f"   {len(catalog)} courses | {total_assignments} assignments | {total_schedule} schedule items | {total_content} resources")
    print(f"{'═' * 60}")


if __name__ == "__main__":
    main()
