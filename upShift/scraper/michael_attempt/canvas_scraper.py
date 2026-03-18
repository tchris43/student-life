"""
canvas_scraper.py — Canvas Course Enumeration & Detail Scraper

Enumerates all Canvas courses via the REST API, reports role and term info,
determines in-scope status, and for in-scope courses fetches:
  - Syllabus text + links
  - All assignments with category, weight, points, due date, rubrics

Usage:
    from canvas_scraper import enumerate_canvas_courses, scrape_canvas_course

Requires cookies in cookies.secret.json (canvas key).
"""

import json
import re
import time
from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import urlencode
import requests

BASE_URL = "https://byu.instructure.com/api/v1"
COOKIE_FILE = Path(__file__).parent / "cookies.secret.json"

# ── Helpers ──────────────────────────────────────────────────────────────


def _load_canvas_cookies() -> str:
    """Load the Canvas cookie string from cookies.secret.json."""
    if not COOKIE_FILE.exists():
        raise FileNotFoundError(
            f"Missing {COOKIE_FILE}! Paste your cookies into cookies.secret.json."
        )
    data = json.loads(COOKIE_FILE.read_text(encoding="utf-8"))
    cookies = data.get("canvas", "")
    if not cookies:
        raise ValueError("No 'canvas' key found in cookies.secret.json")
    return cookies


def _canvas_fetch(endpoint: str, cookies: str) -> any:
    """
    Fetch from the Canvas API with proper headers.
    Strips the `while(1);` security prefix and parses JSON.
    """
    url = f"{BASE_URL}{endpoint}"
    headers = {
        "accept": "application/json+canvas-string-ids, application/json",
        "x-requested-with": "XMLHttpRequest",
        "Cookie": cookies,
    }

    resp = requests.get(url, headers=headers, timeout=30)

    if resp.status_code == 401:
        raise PermissionError(
            "Canvas returned 401 Unauthorized — your cookies have expired. "
            "Refresh them in cookies.secret.json."
        )
    resp.raise_for_status()

    # Strip the `while(1);` JSON hijacking prefix
    text = resp.text.lstrip()
    text = re.sub(r"^while\(1\);", "", text).strip()
    return json.loads(text)


def _canvas_fetch_all(endpoint: str, cookies: str) -> list:
    """
    Fetch all pages from a paginated Canvas API endpoint.
    Canvas uses Link headers for pagination.
    """
    results = []
    url = f"{BASE_URL}{endpoint}"
    headers = {
        "accept": "application/json+canvas-string-ids, application/json",
        "x-requested-with": "XMLHttpRequest",
        "Cookie": cookies,
    }

    while url:
        resp = requests.get(url, headers=headers, timeout=30)
        if resp.status_code == 401:
            raise PermissionError("Canvas 401 — cookies expired.")
        resp.raise_for_status()

        text = resp.text.lstrip()
        text = re.sub(r"^while\(1\);", "", text).strip()
        page_data = json.loads(text)

        if isinstance(page_data, list):
            results.extend(page_data)
        else:
            results.append(page_data)

        # Check for next page via Link header
        link_header = resp.headers.get("Link", "")
        url = None
        for part in link_header.split(","):
            if 'rel="next"' in part:
                url = part.split("<")[1].split(">")[0]
                break

        if url:
            time.sleep(0.15)  # Rate limit: 150ms between requests

    return results


# ── Course Enumeration ───────────────────────────────────────────────────


def _determine_in_scope(term: dict | None, now: datetime) -> bool:
    """
    Determine if a course is in-scope based on its term dates.
    Rules:
      - If we have both start_at and end_at: in-scope if now is between
        (start - 30 days) and end_at.
      - If we only have end_at: in-scope if end_at is in the future.
      - If we have neither: not in-scope.
    """
    if not term:
        return False

    start_str = term.get("start_at")
    end_str = term.get("end_at")

    # Make now timezone-aware if it isn't
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    from datetime import timedelta

    # Parse end date
    term_end = None
    if end_str:
        try:
            term_end = datetime.fromisoformat(end_str.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            pass

    # Parse start date
    term_start = None
    if start_str:
        try:
            term_start = datetime.fromisoformat(start_str.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            pass

    # If we have both dates, use the full range check
    if term_start and term_end:
        grace_start = term_start - timedelta(days=30)
        return grace_start <= now <= term_end

    # If we only have end_at, course is in-scope if it hasn't ended yet
    if term_end:
        return now <= term_end

    # No useful date info — can't determine scope
    return False


def enumerate_canvas_courses(cookies: str | None = None) -> list[dict]:
    """
    Enumerate all Canvas courses the user is enrolled in.
    Returns a list of course dicts with role, term, and inScope flag.
    Does NOT filter by role — reports all enrollments.
    """
    if cookies is None:
        cookies = _load_canvas_cookies()

    print("📚 Fetching Canvas courses...")

    # Fetch courses WITHOUT restricting enrollment_type so we see all roles
    params = urlencode({
        "enrollment_state": "active",
        "per_page": "100",
    })
    # Add array includes separately
    includes = "include[]=total_scores&include[]=syllabus_body&include[]=term&include[]=enrollments"
    endpoint = f"/courses?{params}&{includes}"

    courses = _canvas_fetch_all(endpoint, cookies)

    if not courses:
        print("❌ No courses returned. Check your cookies.")
        return []

    now = datetime.now(timezone.utc)
    results = []

    for c in courses:
        # Determine role from enrollments
        enrollments = c.get("enrollments", [])
        roles = list(set(e.get("type", "unknown") for e in enrollments))
        # Simplify role names: StudentEnrollment -> student, etc.
        role_map = {
            "StudentEnrollment": "student",
            "TeacherEnrollment": "teacher",
            "TaEnrollment": "ta",
            "ObserverEnrollment": "observer",
            "DesignerEnrollment": "designer",
        }
        roles = [role_map.get(r, r) for r in roles]
        primary_role = roles[0] if roles else "unknown"

        term = c.get("term", {})
        term_name = term.get("name", "Unknown") if term else "Unknown"
        term_start = term.get("start_at", None) if term else None
        term_end = term.get("end_at", None) if term else None

        in_scope = _determine_in_scope(term, now)

        # Format dates for output
        start_date = None
        end_date = None
        if term_start:
            try:
                start_date = datetime.fromisoformat(
                    term_start.replace("Z", "+00:00")
                ).strftime("%Y-%m-%d")
            except ValueError:
                start_date = term_start
        if term_end:
            try:
                end_date = datetime.fromisoformat(
                    term_end.replace("Z", "+00:00")
                ).strftime("%Y-%m-%d")
            except ValueError:
                end_date = term_end

        scope_icon = "✅" if in_scope else "⬜"
        print(f"  {scope_icon} [{primary_role:>8}] {c.get('name', '?')} ({term_name})")

        results.append({
            "id": c.get("id"),
            "name": c.get("name", ""),
            "courseCode": c.get("course_code", ""),
            "role": primary_role,
            "allRoles": roles,
            "term": term_name,
            "termStart": start_date,
            "termEnd": end_date,
            "inScope": in_scope,
            "icsLink": None,  # Populated below if available
        })

    # Try to get the ICS calendar feed URL
    # Canvas exposes it via /users/self/settings or a calendar feed endpoint
    try:
        # Try the calendar feed endpoint first
        user_profile = _canvas_fetch("/users/self/profile", cookies)
        user_id = user_profile.get("id", "")
        if user_id:
            # Canvas calendar feeds follow a predictable URL pattern
            # but require enabling via the API first
            pass

        user_settings = _canvas_fetch("/users/self/settings", cookies)
        if "calendar_feed_url" in user_settings:
            ics_url = user_settings["calendar_feed_url"]
            for r in results:
                r["icsLink"] = ics_url
    except Exception:
        print("  ⚠️  Could not fetch ICS calendar link")

    print(f"\n  📊 Total: {len(results)} courses, "
          f"{sum(1 for r in results if r['inScope'])} in scope")
    return results


# ── Per-Course Detail ────────────────────────────────────────────────────


def _clean_html(html: str) -> str:
    """Strip HTML tags and normalize whitespace for clean text."""
    if not html:
        return ""
    text = re.sub(r"<br\s*/?>", "\n", html, flags=re.IGNORECASE)
    text = re.sub(r"</p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"</div>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("&nbsp;", " ")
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
        if url not in seen and "instructure.com" not in url:
            seen.add(url)
            urls.append(url)
    return urls


def scrape_canvas_course(course_info: dict, cookies: str | None = None) -> dict:
    """
    Fetch full detail for a single Canvas course.
    Returns a dict with syllabus, assignments (with categories/weights/points).
    """
    if cookies is None:
        cookies = _load_canvas_cookies()

    course_id = course_info["id"]
    course_name = course_info["name"]
    print(f"\n  🔍 Scraping Canvas course: {course_name} (ID: {course_id})")

    # 1. Get the syllabus (already included in course data, but fetch fresh)
    try:
        course_detail = _canvas_fetch(
            f"/courses/{course_id}?include[]=syllabus_body&include[]=term",
            cookies,
        )
        raw_syllabus = course_detail.get("syllabus_body", "")
    except Exception as e:
        print(f"    ⚠️  Could not fetch course detail: {e}")
        raw_syllabus = ""

    syllabus_text = _clean_html(raw_syllabus)
    syllabus_links = _extract_urls(raw_syllabus)
    is_link_only = bool(syllabus_links) and len(syllabus_text) < 100

    # 2. Get assignment groups with nested assignments
    print(f"    📝 Fetching assignment groups...")
    try:
        groups = _canvas_fetch_all(
            f"/courses/{course_id}/assignment_groups?"
            "include[]=assignments&include[]=submission"
            "&override_assignment_dates=false&per_page=100",
            cookies,
        )
    except Exception as e:
        print(f"    ⚠️  Could not fetch assignments: {e}")
        groups = []

    # 3. Fetch rubrics for the course
    print(f"    📐 Fetching rubrics...")
    rubric_lookup = {}  # assignment_id -> rubric data
    try:
        rubrics = _canvas_fetch_all(
            f"/courses/{course_id}/rubrics?per_page=100",
            cookies,
        )
        for r in rubrics:
            # Each rubric has an association linking it to an assignment
            assoc_id = r.get("rubric_id", r.get("id"))
            # Fetch full rubric with criteria details
            try:
                full_rubric = _canvas_fetch(
                    f"/courses/{course_id}/rubrics/{assoc_id}?include[]=assignment_associations",
                    cookies,
                )
                criteria = []
                for c_item in full_rubric.get("data", []):
                    criterion = {
                        "description": c_item.get("description", ""),
                        "points": c_item.get("points", 0),
                        "ratings": [
                            {
                                "description": rt.get("description", ""),
                                "points": rt.get("points", 0),
                            }
                            for rt in c_item.get("ratings", [])
                        ],
                    }
                    criteria.append(criterion)

                rubric_data = {
                    "title": full_rubric.get("title", ""),
                    "pointsPossible": full_rubric.get("points_possible", 0),
                    "criteria": criteria,
                }

                # Map to associated assignments
                for assoc in full_rubric.get("associations", []):
                    aid = assoc.get("association_id")
                    if aid:
                        rubric_lookup[str(aid)] = rubric_data

                # Also check if rubric itself has an assignment association
                if full_rubric.get("assignment_id"):
                    rubric_lookup[str(full_rubric["assignment_id"])] = rubric_data

                time.sleep(0.15)  # Rate limit
            except Exception as e:
                print(f"    ⚠️  Could not fetch rubric {assoc_id}: {e}")

        print(f"    ✅ {len(rubric_lookup)} rubrics mapped to assignments")
    except Exception as e:
        print(f"    ⚠️  Could not fetch rubrics: {e}")

    # 4. Build assignment list with rubric data
    assignments = []
    for group in groups:
        category_name = group.get("name", "Uncategorized")
        category_weight = group.get("group_weight", 0)

        for a in group.get("assignments", []):
            aid = str(a.get("id", ""))
            # Also check if the assignment has inline rubric data
            inline_rubric = None
            if a.get("rubric"):
                inline_rubric = {
                    "title": a.get("rubric_settings", {}).get("title", ""),
                    "pointsPossible": a.get("rubric_settings", {}).get("points_possible", 0),
                    "criteria": [
                        {
                            "description": c_item.get("description", ""),
                            "points": c_item.get("points", 0),
                            "ratings": [
                                {
                                    "description": rt.get("description", ""),
                                    "points": rt.get("points", 0),
                                }
                                for rt in c_item.get("ratings", [])
                            ],
                        }
                        for c_item in a.get("rubric", [])
                    ],
                }

            assignments.append({
                "name": a.get("name", ""),
                "category": category_name,
                "categoryWeight": category_weight,
                "points": a.get("points_possible", 0),
                "dueDate": a.get("due_at"),
                "type": a.get("submission_types", []),
                "description": _clean_html(a.get("description", "")),
                "htmlUrl": a.get("html_url", ""),
                "isQuiz": a.get("is_quiz_assignment", False),
                "gradingType": a.get("grading_type", ""),
                "published": a.get("published", True),
                "rubric": rubric_lookup.get(aid) or inline_rubric,
            })

    print(f"    ✅ {len(assignments)} assignments across {len(groups)} categories")

    return {
        "course": course_name,
        "courseId": course_id,
        "courseCode": course_info.get("courseCode", ""),
        "platform": "canvas",
        "syllabus": {
            "text": syllabus_text,
            "links": syllabus_links,
            "isLinkOnly": is_link_only,
        },
        "assignments": assignments,
    }


# ── CLI ──────────────────────────────────────────────────────────────────


if __name__ == "__main__":
    courses = enumerate_canvas_courses()
    print(json.dumps(courses, indent=2, default=str))
