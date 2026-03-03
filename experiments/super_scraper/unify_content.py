"""
unify_content.py — Merge Canvas + LS scraped content into a unified schema

Takes canvas_content.json and ls_content.json and produces course_content.json
with a flat list of "fragments" per course, ready for chunking and embedding.

Each fragment has:
  - type: syllabus | page | schedule_item | assignment | resource
  - title: human-readable label
  - text: the content to embed
  - source: canvas | ls
  - metadata: extra info (date, module, links, etc.)

Run: python experiments/super_scraper/unify_content.py
"""

import json
import re
from pathlib import Path

DIR = Path(__file__).parent
CANVAS_FILE = DIR / "canvas_content.json"
LS_FILE = DIR / "ls_content.json"
OUTPUT_FILE = DIR / "course_content.json"


def clean_html(html):
    """Quick HTML cleanup for schedule items that still have tags."""
    if not html:
        return ""
    text = re.sub(r"<[^>]+>", "", html)
    text = text.replace("&nbsp;", " ").replace("&amp;", "&")
    return re.sub(r"\s+", " ", text).strip()


# ── Canvas → Fragments ─────────────────────────────────────────────────────

def convert_canvas(canvas_data):
    """Convert a Canvas course object into unified fragments."""
    fragments = []

    # 1. Syllabus
    if canvas_data.get("syllabusText"):
        fragments.append({
            "type": "syllabus",
            "title": "Course Syllabus",
            "text": canvas_data["syllabusText"],
            "source": "canvas",
            "metadata": {}
        })

    # 2. Module pages (the bulk of the content)
    for mod in canvas_data.get("modules", []):
        for item in mod.get("items", []):
            if item.get("pageText"):
                fragments.append({
                    "type": "page",
                    "title": item["title"],
                    "text": item["pageText"],
                    "source": "canvas",
                    "metadata": {
                        "module": mod["name"],
                        "modulePosition": mod.get("position"),
                        "itemType": item.get("type"),
                    }
                })
            elif item.get("type") in ("Assignment", "Quiz", "Discussion"):
                # Even without page text, the title + module context is useful
                fragments.append({
                    "type": "module_item",
                    "title": item["title"],
                    "text": f"{item['title']} (in {mod['name']})",
                    "source": "canvas",
                    "metadata": {
                        "module": mod["name"],
                        "modulePosition": mod.get("position"),
                        "itemType": item.get("type"),
                    }
                })

    return {
        "courseId": canvas_data["courseId"],
        "courseName": canvas_data["courseName"],
        "courseCode": canvas_data.get("courseCode"),
        "platform": "canvas",
        "term": canvas_data.get("term"),
        "fragments": fragments,
    }


# ── LS → Fragments ─────────────────────────────────────────────────────────

def convert_ls(ls_data):
    """Convert an LS course object into unified fragments."""
    fragments = []

    # 1. Syllabus
    syl = ls_data.get("syllabus", {})
    if syl.get("text"):
        fragments.append({
            "type": "syllabus",
            "title": "Course Syllabus",
            "text": syl["text"],
            "source": "ls",
            "metadata": {
                "links": syl.get("links", []),
                "driveLinks": syl.get("driveLinks", []),
                "isLinkOnly": syl.get("isLinkOnly", False),
            }
        })

    # 2. Schedule items (week-by-week topics)
    schedule = ls_data.get("schedule", {})
    for item in schedule.get("items", []):
        name = clean_html(item.get("name", ""))
        if name:
            fragments.append({
                "type": "schedule_item",
                "title": name,
                "text": f"{item.get('column', 'Topic')}: {name} ({item.get('serverDate', 'no date')})",
                "source": "ls",
                "metadata": {
                    "date": item.get("serverDate"),
                    "column": item.get("column"),
                }
            })

    # 3. Assignments
    for a in ls_data.get("assignments", []):
        desc = a.get("description", "")
        # Build a richer text combining name + category + description
        text_parts = [a["name"]]
        if a.get("category"):
            text_parts.append(f"Category: {a['category']}")
        if desc:
            text_parts.append(desc)
        if a.get("dueDate"):
            text_parts.append(f"Due: {a['dueDate']}")

        fragments.append({
            "type": "assignment",
            "title": a["name"],
            "text": " | ".join(text_parts),
            "source": "ls",
            "metadata": {
                "dueDate": a.get("dueDate"),
                "points": a.get("points"),
                "category": a.get("category"),
            }
        })

    # 4. Content/resources
    for r in ls_data.get("content", []):
        text = r.get("title", "")
        if r.get("description"):
            text += f" — {r['description']}"
        fragments.append({
            "type": "resource",
            "title": r.get("title", "Untitled"),
            "text": text,
            "source": "ls",
            "metadata": {
                "links": r.get("links", []),
                "resourceType": r.get("type"),
            }
        })

    return {
        "courseId": ls_data["courseId"],
        "courseName": ls_data["courseName"],
        "courseCode": None,
        "platform": "ls",
        "term": f"{ls_data.get('termStart', '?')} – {ls_data.get('termEnd', '?')}",
        "fragments": fragments,
    }


# ── Structural Checks ──────────────────────────────────────────────────────

def check_unified(courses):
    """Verify data quality of the generated fragments."""
    errors = []
    for c in courses:
        # Every course should have at least a syllabus or assignments
        types = {f["type"] for f in c["fragments"]}
        if not types.intersection({"syllabus", "assignment"}):
            errors.append(f'{c["courseName"]}: no syllabus or assignments found')

        # No empty text fragments (these are useless for RAG)
        empty = [f for f in c["fragments"] if not f.get("text", "").strip()]
        if empty:
            errors.append(f'{c["courseName"]}: {len(empty)} fragments with empty text')

        # Assignments should have due dates
        assignments = [f for f in c["fragments"] if f["type"] == "assignment"]
        missing_dates = [a for a in assignments if not a["metadata"].get("dueDate")]
        if missing_dates:
            errors.append(f'{c["courseName"]}: {len(missing_dates)} assignments missing due dates')

    return errors


# ── Main ─────────────────────────────────────────────────────────────────

def main():
    print("🔀 Unifying Canvas + LS content...\n")

    courses = []

    # Load Canvas data
    if CANVAS_FILE.exists():
        canvas_data = json.loads(CANVAS_FILE.read_text(encoding="utf-8"))
        print(f"📘 Canvas: {len(canvas_data)} courses")
        for c in canvas_data:
            unified = convert_canvas(c)
            courses.append(unified)
            print(f"   ✅ {unified['courseName']}: {len(unified['fragments'])} fragments")
    else:
        print("⚠️  No canvas_content.json found — skipping Canvas")

    # Load LS data
    if LS_FILE.exists():
        ls_data = json.loads(LS_FILE.read_text(encoding="utf-8"))
        print(f"\n📗 Learning Suite: {len(ls_data)} courses")
        for c in ls_data:
            unified = convert_ls(c)
            courses.append(unified)
            print(f"   ✅ {unified['courseName']}: {len(unified['fragments'])} fragments")
    else:
        print("⚠️  No ls_content.json found — skipping LS")

    # Summary stats
    total_fragments = sum(len(c["fragments"]) for c in courses)
    by_type = {}
    for c in courses:
        for f in c["fragments"]:
            by_type[f["type"]] = by_type.get(f["type"], 0) + 1

    print(f"\n{'═' * 50}")
    print(f"📊 Total: {len(courses)} courses, {total_fragments} fragments")
    print(f"   By type: {json.dumps(by_type, indent=6)}")

    # Save
    OUTPUT_FILE.write_text(json.dumps(courses, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\n💾 Saved to: {OUTPUT_FILE.name}")
    print(f"{'═' * 50}")

    # --- Verification vs Snapshot ---
    print("\n🔍 Checking against snapshot (2026-03-03)...")
    snapshot_path = DIR / "snapshots" / "2026-03-03" / "course_content.json"
    
    if snapshot_path.exists():
        old_data = json.loads(snapshot_path.read_text(encoding="utf-8"))
        
        def core_count(c): 
            return len([f for f in c.get('fragments', []) if f['type'] in ('syllabus', 'schedule_item', 'assignment')])
            
        old_map = {c["courseName"]: core_count(c) for c in old_data}
        
        for c in courses:
            name = c["courseName"]
            n_cnt = core_count(c)
            if name in old_map:
                o_cnt = old_map[name]
                if o_cnt != n_cnt:
                    print(f"⚠️  {name}: core items {o_cnt} → {n_cnt}")
                else:
                    print(f"✅ {name}: core items {n_cnt} (unchanged)")
            else:
                print(f"➕ {name}: new course added ({n_cnt} core items)")
    else:
        print(f"⚠️  No snapshot found at {snapshot_path}")
    
    # --- Structural Checks ---
    print(f"\n{'-' * 30}")
    print("\n🏗️  Running structural checks...")
    errors = check_unified(courses)
    if errors:
        print("❌ Found structural issues:")
        for err in errors:
            print(f"   - {err}")
    else:
        print("✅ All structural checks passed.")

    print(f"\n{'-' * 30}\n")


if __name__ == "__main__":
    main()
