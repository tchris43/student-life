"""
run_scraper.py — Orchestrator for Canvas + LS Scraping

Runs both scrapers and saves structured JSON outputs into a timestamped folder:
  output_YYYY-MM-DD_HHMMSS/
    ├── canvas_enumeration.json
    ├── learningsuite_enumeration.json
    ├── CS_260_canvas.json
    ├── CS_393_ls.json
    └── ...

Usage:
    python scraper/michael_attempt/run_scraper.py
    python scraper/michael_attempt/run_scraper.py --canvas-only
    python scraper/michael_attempt/run_scraper.py --ls-only
"""

import json
import re
import sys
import time
from pathlib import Path
from datetime import datetime

# Add parent to path for imports
sys.path.insert(0, str(Path(__file__).parent))

from canvas_scraper import enumerate_canvas_courses, scrape_canvas_course
from ls_scraper import enumerate_ls_courses, scrape_ls_course


def _sanitize_filename(name: str) -> str:
    """Convert a course name to a safe filename."""
    # Take just the course code part (e.g., "C S 260" from "C S 260 - Web Programming")
    # Or the full name if no dash separator
    parts = name.split(" – ")  # LS uses em dash
    if len(parts) == 1:
        parts = name.split(" - ")  # Canvas uses regular dash
    short_name = parts[0].strip()
    # Replace spaces and special chars
    safe = re.sub(r"[^\w\s-]", "", short_name)
    safe = re.sub(r"\s+", "_", safe).strip("_")
    return safe


def run(
    do_canvas: bool = True,
    do_ls: bool = True,
    scrape_details: bool = True,
) -> Path:
    """
    Run the full scraping pipeline.
    Returns the path to the output directory.
    """
    timestamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    output_dir = Path(__file__).parent / f"output_{timestamp}"
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"\n{'═' * 60}")
    print(f"  📸 Snap-shot Scraper — {timestamp}")
    print(f"  📁 Output: {output_dir}")
    print(f"{'═' * 60}\n")

    # ── Canvas ───────────────────────────────────────────────────────

    if do_canvas:
        print(f"\n{'─' * 60}")
        print("  🎨 CANVAS")
        print(f"{'─' * 60}")

        try:
            canvas_courses = enumerate_canvas_courses()

            # Save enumeration
            enum_path = output_dir / "canvas_enumeration.json"
            enum_path.write_text(
                json.dumps(canvas_courses, indent=2, default=str),
                encoding="utf-8",
            )
            print(f"\n  💾 Saved: {enum_path.name}")

            # Scrape in-scope courses
            if scrape_details:
                in_scope = [c for c in canvas_courses if c["inScope"]]
                print(f"\n  🔍 Scraping detail for {len(in_scope)} in-scope courses...")

                for course in in_scope:
                    try:
                        detail = scrape_canvas_course(course)
                        safe_name = _sanitize_filename(course["name"])
                        detail_path = output_dir / f"{safe_name}_canvas.json"
                        detail_path.write_text(
                            json.dumps(detail, indent=2, default=str),
                            encoding="utf-8",
                        )
                        print(f"  💾 Saved: {detail_path.name}")
                        time.sleep(0.5)  # Rate limit
                    except Exception as e:
                        print(f"  ❌ Failed to scrape {course['name']}: {e}")

        except PermissionError as e:
            print(f"\n  ❌ {e}")
        except Exception as e:
            print(f"\n  ❌ Canvas error: {e}")
            import traceback
            traceback.print_exc()

    # ── Learning Suite ───────────────────────────────────────────────

    if do_ls:
        print(f"\n{'─' * 60}")
        print("  📘 LEARNING SUITE")
        print(f"{'─' * 60}")

        try:
            ls_courses = enumerate_ls_courses()

            # Save enumeration
            enum_path = output_dir / "learningsuite_enumeration.json"
            enum_path.write_text(
                json.dumps(ls_courses, indent=2, default=str),
                encoding="utf-8",
            )
            print(f"\n  💾 Saved: {enum_path.name}")

            # Scrape all courses (LS only shows active ones)
            if scrape_details:
                print(f"\n  🔍 Scraping detail for {len(ls_courses)} courses...")

                for course in ls_courses:
                    try:
                        detail = scrape_ls_course(course)
                        safe_name = _sanitize_filename(course["name"])
                        detail_path = output_dir / f"{safe_name}_ls.json"
                        detail_path.write_text(
                            json.dumps(detail, indent=2, default=str),
                            encoding="utf-8",
                        )
                        print(f"  💾 Saved: {detail_path.name}")
                        time.sleep(0.5)  # Be polite
                    except Exception as e:
                        print(f"  ❌ Failed to scrape {course['name']}: {e}")

        except PermissionError as e:
            print(f"\n  ❌ {e}")
        except Exception as e:
            print(f"\n  ❌ LS error: {e}")
            import traceback
            traceback.print_exc()

    # ── Summary ──────────────────────────────────────────────────────

    output_files = sorted(output_dir.glob("*.json"))
    print(f"\n{'═' * 60}")
    print(f"  ✅ Done! {len(output_files)} files in {output_dir.name}/")
    for f in output_files:
        size_kb = f.stat().st_size / 1024
        print(f"     📄 {f.name} ({size_kb:.1f} KB)")
    print(f"{'═' * 60}\n")

    return output_dir


if __name__ == "__main__":
    args = sys.argv[1:]
    do_canvas = "--ls-only" not in args
    do_ls = "--canvas-only" not in args
    no_details = "--enumerate-only" in args

    run(do_canvas=do_canvas, do_ls=do_ls, scrape_details=not no_details)
