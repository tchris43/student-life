"""
rag/pipeline.py — Full pipeline coordinator.

Orchestrates:
  1. run_scraper.run() → scraped JSON files for all Canvas + LS courses
  2. estimator.estimate_course(path) for each course file (concurrent)
  3. schedule_engine.generate_blueprint(all_analyzed) → blueprint.json

Called by api_server.py when the popup hits POST /api/run.
"""

import asyncio
import sys
import time
from pathlib import Path

# Add scraper to path so run_scraper can import canvas_scraper / ls_scraper
SCRAPER_DIR = Path(__file__).resolve().parent.parent / "scraper" / "michael_attempt"
sys.path.insert(0, str(SCRAPER_DIR))

from estimator import estimate_course
from schedule_engine import generate_blueprint

# Status object updated throughout the run so the popup can poll it
status = {
    "running": False,
    "stage": "idle",        # idle | scraping | estimating | scheduling | done | error
    "progress": "",
    "courses_total": 0,
    "courses_done": 0,
    "cost": 0.0,
    "elapsed": 0.0,
    "last_run": None,
    "error": None,
}


def _set(stage: str, progress: str = ""):
    status["stage"] = stage
    status["progress"] = progress


async def run_pipeline():
    """Run the full scrape → estimate → schedule pipeline. Updates `status` throughout."""
    import run_scraper  # imported here to avoid circular deps / path issues

    status["running"] = True
    status["error"] = None
    t0 = time.time()

    try:
        # ── 1. Scrape ────────────────────────────────────────────────────────
        _set("scraping", "Running Canvas + LS scrapers...")
        print("🔄 [Pipeline] Starting scraper...")
        output_dir: Path = run_scraper.run(do_canvas=True, do_ls=True)
        print(f"✅ [Pipeline] Scraper done → {output_dir.name}")

        # ── 2. Find per-course JSON files ────────────────────────────────────
        course_files = [
            f for f in output_dir.glob("*.json")
            if not f.name.endswith("_enumeration.json")
        ]

        if not course_files:
            raise ValueError(f"No course JSON files found in {output_dir}")

        status["courses_total"] = len(course_files)
        status["courses_done"] = 0
        _set("estimating", f"Estimating {len(course_files)} courses...")

        # ── 3. Estimate all courses concurrently ─────────────────────────────
        async def estimate_one(path: Path):
            result = await estimate_course(path)
            status["courses_done"] += 1
            _set("estimating",
                 f"Estimated {status['courses_done']}/{status['courses_total']} courses")
            return result or []

        all_results = await asyncio.gather(*(estimate_one(f) for f in course_files))
        all_analyzed = [item for course_list in all_results for item in course_list]

        print(f"✅ [Pipeline] Estimation complete — {len(all_analyzed)} total assignments")

        # ── 4. Schedule ──────────────────────────────────────────────────────
        _set("scheduling", "Generating schedule blueprint...")
        generate_blueprint(data=all_analyzed)

        elapsed = round(time.time() - t0, 1)
        from datetime import datetime
        status.update({
            "stage": "done",
            "progress": f"Synced • {len(all_analyzed)} assignments across {len(course_files)} courses",
            "elapsed": elapsed,
            "last_run": datetime.now().isoformat(),
            "cost": 0.0,  # TODO: aggregate from estimator results
        })
        print(f"🎉 [Pipeline] Done in {elapsed}s")

    except Exception as e:
        import traceback
        traceback.print_exc()
        status.update({
            "stage": "error",
            "progress": str(e),
            "error": str(e),
        })
        print(f"❌ [Pipeline] Error: {e}")
    finally:
        status["running"] = False
