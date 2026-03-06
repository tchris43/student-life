"""
ls_scraper.py — Learning Suite Course Enumeration & Detail Scraper

Enumerates all LS courses via HTML scraping, detects role and term,
and for each course fetches:
  - Syllabus text + links
  - All assignments with category, weight, points, due date
  - ICS calendar link

Usage:
    from ls_scraper import enumerate_ls_courses, scrape_ls_course

Requires cookies in cookies.secret.json (learning_suite key).

Key LS gotchas (from LEARNINGSUITE.md):
  - Base URL returns a 200 splash page with JS redirect (NOT a 302)
  - Subsession ID (.XXXX) rotates each session, embedded in every URL
  - Must use Connection: close and strict timeouts to prevent hangs
  - Data is embedded as inline JSON in <script> tags (datastore.X.reset([...]))
"""

import json
import re
import sys
import time
from pathlib import Path
from datetime import datetime
import requests

BASE = "https://learningsuite.byu.edu"
COOKIE_FILE = Path(__file__).parent / "cookies.secret.json"

# ── Helpers ──────────────────────────────────────────────────────────────


def _load_ls_cookies() -> str:
    """Load the LS cookie string from cookies.secret.json."""
    if not COOKIE_FILE.exists():
        raise FileNotFoundError(
            f"Missing {COOKIE_FILE}! Paste your cookies into cookies.secret.json."
        )
    data = json.loads(COOKIE_FILE.read_text(encoding="utf-8"))
    cookies = data.get("learning_suite", "")
    if not cookies:
        raise ValueError("No 'learning_suite' key found in cookies.secret.json")
    return cookies


def _create_session(cookies: str) -> requests.Session:
    """Create a requests session configured for LS."""
    session = requests.Session()
    session.headers.update({
        "Cookie": cookies,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Connection": "close",  # CRITICAL: LS hangs without this
        "Accept": "text/html",
    })
    return session


def _fetch(session: requests.Session, url: str) -> str:
    """Fetch a page from LS with timeout and no auto-redirects."""
    resp = session.get(url, timeout=(5, 30), allow_redirects=False)
    if resp.status_code in (301, 302, 303, 307):
        # Follow one redirect manually
        location = resp.headers.get("Location", "")
        if location.startswith("/"):
            location = BASE + location
        elif not location.startswith("http"):
            location = BASE + "/" + location
        resp = session.get(location, timeout=(5, 30), allow_redirects=False)
    return resp.text


def _clean_html(html: str) -> str:
    """Strip HTML tags and normalize whitespace."""
    if not html:
        return ""
    text = re.sub(r"<br\s*/?>", "\n", html, flags=re.IGNORECASE)
    text = re.sub(r"</p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</div>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("&nbsp;", " ").replace("&quot;", '"')
    text = text.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n\s*\n", "\n\n", text)
    return text.strip()


def _extract_urls(html: str) -> list[str]:
    """Extract external URLs from HTML."""
    if not html:
        return []
    urls = []
    seen = set()
    for match in re.finditer(r'href=["\']?(https?://[^"\'\s>]+)', html):
        url = match.group(1)
        if url not in seen and "learningsuite.byu.edu" not in url:
            seen.add(url)
            urls.append(url)
    return urls


def _extract_json_var(html: str, var_name: str) -> list | None:
    """Extract a JS variable like `let varName = [...];` from HTML."""
    pattern = rf"(?:let|var)\s+{re.escape(var_name)}\s*=\s*(\[[\s\S]*?\]);"
    m = re.search(pattern, html)
    if m:
        try:
            return json.loads(m.group(1))
        except json.JSONDecodeError:
            return None
    return None


def _extract_datastore(html: str, key: str) -> list | None:
    """Extract LS datastore pattern like `datastore.key.reset([...]);`"""
    pattern = rf"datastore\.{re.escape(key)}\.reset\((\[[\s\S]*?\])\);"
    m = re.search(pattern, html)
    if m:
        try:
            return json.loads(m.group(1))
        except json.JSONDecodeError:
            return None
    return None


def _extract_global_var(html: str, name: str) -> str | None:
    """Extract a global JS variable like `var global_X = 'value'`."""
    pattern = rf"global_{re.escape(name)}\s*=\s*['\"]([^'\"]+)['\"]"
    m = re.search(pattern, html)
    return m.group(1) if m else None


def _build_url(course: dict, tab: str) -> str:
    """Build a course tab URL."""
    return f"{BASE}/.{course['subsession']}/cid-{course['courseID']}/student/{tab}"


# ── Course Enumeration ───────────────────────────────────────────────────


def _find_subsession(html: str) -> str | None:
    """Extract the subsession ID from the LS loading/splash page."""
    # Try 1: location.href redirect in loading page
    m = re.search(r'location\.href\s*=\s*".*?\.([A-Za-z0-9]{4})"', html)
    if m:
        return m.group(1)
    # Try 2: global_subsessionID on a full page
    m = re.search(r'global_subsessionID\s*=\s*"([^"]+)"', html)
    if m:
        return m.group(1)
    # Try 3: any .XXXX/ pattern
    m = re.search(r'\.([A-Za-z0-9]{4})[/"]', html)
    if m:
        return m.group(1)
    return None


def enumerate_ls_courses(cookies: str | None = None) -> list[dict]:
    """
    Enumerate all LS courses and detect role/term info.
    Returns a list of course dicts.
    """
    if cookies is None:
        cookies = _load_ls_cookies()

    session = _create_session(cookies)
    print("📚 Fetching LS courses...")

    # Step 1: Hit base URL to get subsession ID
    html = _fetch(session, BASE)

    if "Central Authentication" in html or "#byuSignInButton" in html:
        raise PermissionError(
            "LS cookies expired — got CAS login page. Refresh cookies in cookies.secret.json."
        )

    subsession = _find_subsession(html)
    if not subsession:
        debug_path = Path(__file__).parent / "debug_splash.html"
        debug_path.write_text(html, encoding="utf-8")
        raise RuntimeError(
            f"Could not find subsession ID. Splash page dump: {debug_path}"
        )

    print(f"  🔑 Subsession: {subsession}")

    # Step 2: Fetch the course list page
    top_url = f"{BASE}/.{subsession}/student/top"
    html = _fetch(session, top_url)
    print(f"  📄 Course list page: {len(html)} bytes")

    # Step 3: Parse courses from HTML links
    # Pattern: href=".XXXX/cid-YYYYYYYYYYYY/student/home/assignments"
    courses = {}
    for m in re.finditer(
        r'href="\.([A-Za-z0-9]{4})/cid-([A-Za-z0-9_-]{12})/[^"]*"[^>]*>([\s\S]*?)</a>',
        html,
    ):
        sub, cid, raw = m.group(1), m.group(2), m.group(3)
        name = re.sub(r"<[^>]+>", "", raw).strip()
        # Clean up whitespace
        name = re.sub(r"\s+", " ", name).strip()
        if len(name) > 2:
            if cid not in courses or len(name) > len(courses[cid]["name"]):
                courses[cid] = {
                    "courseID": cid,
                    "subsession": sub,
                    "name": name,
                }

    # Step 4: Extract term info from the page header
    # The dropdown shows "Winter 2026" etc.
    term_match = re.search(
        r'(?:uppercase\s+text-gray1["\']?>|class="text-highlight[^"]*">)\s*'
        r'((?:Winter|Spring|Summer|Fall)\s+\d{4})',
        html,
    )
    term_name = term_match.group(1) if term_match else "Unknown"

    # Step 5: For each course, fetch its home page to get role + term dates
    results = []
    for cid, c in courses.items():
        c["subsession"] = subsession  # Use current subsession, not the one from links

        # Fetch the course home to get role + term dates
        try:
            home_url = _build_url(c, "home")
            course_html = _fetch(session, home_url)
            time.sleep(0.3)  # Be polite

            # Detect role
            app_id = _extract_global_var(course_html, "appID")
            enrollment_div = re.search(
                r'id="studentEnrollmentId"[^>]*>(.*?)</div>', course_html
            )
            enrollment_text = enrollment_div.group(1).strip() if enrollment_div else ""

            # Determine role
            if enrollment_text == "INSTRUCTOR":
                role = "instructor"
            elif app_id == "student":
                role = "student"
            elif app_id:
                role = app_id
            else:
                role = "unknown"

            # Check for "Back to Instructor View" link
            if "Back to Instructor View" in course_html:
                role = "instructor"  # User is an instructor viewing as student

            # Extract term dates
            first_day = _extract_global_var(course_html, "firstDayOfPeriod")
            last_day = _extract_global_var(course_html, "lastDayOfPeriod")

            # Parse MM/DD/YYYY to YYYY-MM-DD
            term_start = None
            term_end = None
            if first_day:
                try:
                    dt = datetime.strptime(first_day, "%m/%d/%Y")
                    term_start = dt.strftime("%Y-%m-%d")
                except ValueError:
                    term_start = first_day
            if last_day:
                try:
                    dt = datetime.strptime(last_day, "%m/%d/%Y")
                    term_end = dt.strftime("%Y-%m-%d")
                except ValueError:
                    term_end = last_day

            # Extract term from course page header
            course_term = re.search(
                r'(?:uppercase\s+text-gray1["\']?>|class="text-highlight[^"]*">)\s*'
                r'((?:Winter|Spring|Summer|Fall)\s+\d{4})',
                course_html,
            )
            if course_term:
                term_name_course = course_term.group(1)
            else:
                term_name_course = term_name

        except Exception as e:
            print(f"    ⚠️  Could not fetch details for {c['name']}: {e}")
            role = "unknown"
            term_start = None
            term_end = None
            term_name_course = term_name

        # Determine in-scope: if the course shows up on the active page, it's
        # generally in-scope. But we'll also check term dates if available.
        in_scope = True  # LS only shows active courses
        if term_start:
            try:
                start_dt = datetime.strptime(term_start, "%Y-%m-%d")
                now = datetime.now()
                from datetime import timedelta
                if start_dt < now - timedelta(days=180):
                    in_scope = False  # Very old course
            except ValueError:
                pass

        ics_link = f"https://learningsuite.byu.edu/iCalFeed/ical.php?courseID={cid}"

        print(f"  ✅ [{role:>10}] {c['name']} ({term_name_course})")

        results.append({
            "courseID": cid,
            "name": c["name"],
            "subsession": subsession,
            "role": role,
            "term": term_name_course,
            "termStart": term_start,
            "termEnd": term_end,
            "inScope": in_scope,
            "icsLink": ics_link,
        })

    print(f"\n  📊 Total: {len(results)} courses")
    return results


# ── Per-Course Detail ────────────────────────────────────────────────────


def scrape_ls_course(
    course_info: dict, cookies: str | None = None
) -> dict:
    """
    Fetch full detail for a single LS course.
    Returns a dict with syllabus, assignments (with categories/weights/points).
    """
    if cookies is None:
        cookies = _load_ls_cookies()

    session = _create_session(cookies)
    cid = course_info["courseID"]
    course_name = course_info["name"]
    subsession = course_info["subsession"]

    course = {"courseID": cid, "subsession": subsession, "name": course_name}
    print(f"\n  🔍 Scraping LS course: {course_name} (ID: {cid})")

    # 1. Fetch syllabus
    print(f"    📜 Fetching syllabus...")
    syllabus_text = ""
    syllabus_links = []
    is_link_only = False

    try:
        syllabus_url = _build_url(course, "syllabus")
        html = _fetch(session, syllabus_url)
        time.sleep(0.3)

        # The syllabus content is in <main id="mainContent">
        main_match = re.search(
            r'<main[^>]*id="mainContent"[^>]*>([\s\S]*?)</main>',
            html,
            re.IGNORECASE,
        )
        if main_match:
            raw_syllabus = main_match.group(1)
        else:
            # Fallback: try to find content area
            raw_syllabus = html

        # Strip navigation/JS boilerplate
        # Remove require([...]) blocks
        raw_syllabus = re.sub(
            r"require\(\[[\s\S]*?\]\);?", "", raw_syllabus
        )
        # Remove <script> blocks
        raw_syllabus = re.sub(
            r"<script[\s\S]*?</script>", "", raw_syllabus, flags=re.IGNORECASE
        )

        syllabus_text = _clean_html(raw_syllabus)
        syllabus_links = _extract_urls(raw_syllabus)

        # Detect link-only syllabi
        is_link_only = bool(syllabus_links) and len(syllabus_text) < 100

        print(f"    ✅ Syllabus: {len(syllabus_text)} chars, {len(syllabus_links)} links")

    except Exception as e:
        print(f"    ⚠️  Could not fetch syllabus: {e}")

    # 2. Fetch assignments page
    print(f"    📝 Fetching assignments...")
    assignments = []
    categories_list = []

    try:
        assignments_url = _build_url(course, "home/assignments")
        html = _fetch(session, assignments_url)
        time.sleep(0.3)

        # Extract categories from datastore.categories.reset([...])
        raw_categories = _extract_datastore(html, "categories")
        if raw_categories:
            categories_list = raw_categories
            print(f"    ✅ {len(categories_list)} categories found")
        else:
            print(f"    ⚠️  No categories found in datastore")

        # Build category lookup
        cat_lookup = {}
        for cat in categories_list:
            cat_lookup[cat.get("id", "")] = {
                "name": cat.get("title", "Uncategorized"),
                "weight": cat.get("weight", 0),
                "extraCredit": cat.get("extraCredit", False),
            }

        # Try to extract rubric data from the assignments page
        # LS sometimes embeds rubric data in datastore patterns
        rubric_lookup = {}
        raw_rubrics = _extract_datastore(html, "rubrics")
        raw_rubric_criteria = _extract_datastore(html, "rubricCriteria")
        if raw_rubrics:
            print(f"    📐 Found {len(raw_rubrics)} rubrics in datastore")
            for rub in raw_rubrics:
                rub_id = rub.get("id", "")
                assignment_id = rub.get("assignmentID", rub.get("assignmentId", ""))
                rubric_data = {
                    "title": rub.get("title", rub.get("name", "")),
                    "pointsPossible": rub.get("points", rub.get("pointsPossible", 0)),
                    "criteria": [],
                }
                # Match criteria to this rubric
                if raw_rubric_criteria:
                    for crit in raw_rubric_criteria:
                        if crit.get("rubricID", crit.get("rubricId", "")) == rub_id:
                            rubric_data["criteria"].append({
                                "description": crit.get("description", crit.get("name", "")),
                                "points": crit.get("points", 0),
                                "ratings": [],  # LS may not expose rating levels
                            })
                if assignment_id:
                    rubric_lookup[assignment_id] = rubric_data
        else:
            print(f"    ℹ️  No rubric datastore found (LS may not expose rubrics)")

        # Extract assignments from datastore.assignments.reset([...])
        raw_assignments = _extract_datastore(html, "assignments")
        if raw_assignments:
            for a in raw_assignments:
                cat_id = a.get("categoryID", "")
                cat_info = cat_lookup.get(cat_id, {
                    "name": "Uncategorized",
                    "weight": 0,
                    "extraCredit": False,
                })

                a_id = a.get("id", "")
                assignments.append({
                    "name": a.get("name", ""),
                    "category": cat_info["name"],
                    "categoryWeight": cat_info["weight"],
                    "points": a.get("points", 0),
                    "weight": a.get("weight", 0),
                    "dueDate": a.get("dueDate"),
                    "fullDueTime": a.get("fullDueTime", ""),
                    "type": a.get("type", "assignment"),
                    "description": _clean_html(a.get("description", "")),
                    "extraCredit": a.get("extraCredit", False),
                    "allowLateSubmission": a.get("allowLateSubmission", False),
                    "latePenalty": a.get("latePenalty"),
                    "onlineSubmission": a.get("onlineSubmission", ""),
                    "graded": a.get("graded", True),
                    "rubric": rubric_lookup.get(a_id),
                })

            print(f"    ✅ {len(assignments)} assignments found")
        else:
            print(f"    ⚠️  No assignments found in datastore")

    except Exception as e:
        print(f"    ⚠️  Could not fetch assignments: {e}")

    return {
        "course": course_name,
        "courseID": cid,
        "platform": "ls",
        "syllabus": {
            "text": syllabus_text,
            "links": syllabus_links,
            "isLinkOnly": is_link_only,
        },
        "assignments": assignments,
        "categories": categories_list,
    }


# ── CLI ──────────────────────────────────────────────────────────────────


if __name__ == "__main__":
    courses = enumerate_ls_courses()
    print(json.dumps(courses, indent=2, default=str))
