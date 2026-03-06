"""
rag/schedule_engine.py — Backward-from-Due-Date Scheduling Engine

Algorithm:
  For each assignment, work BACKWARD from the due date:
  1. Single block (≤3h): Place on the day before the due date (due date is the buffer).
  2. Multi-block: Start placing blocks from (due_date - 1) backward.
     - One block per day, Mon-Sat only (skip Sundays).
     - After every 2 consecutive work days, insert a buffer day (skip it).
     - Pattern: work, work, buffer, work, work, buffer, ...
  3. No daily max — if two assignments land on the same day, that's fine.
"""

import json
import hashlib
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Dict
from collections import defaultdict

# ── Config ──────────────────────────────────────────────────────────────────
DIR = Path(__file__).parent
ANALYZED_FILE = DIR / "analyzed_assignments.json"
OUTPUT_FILE = DIR / "blueprint.json"

# Semester boundaries
SEMESTER_START = datetime(2026, 1, 7)
SEMESTER_END   = datetime(2026, 4, 22)


def load_data() -> List[Dict]:
    """Load the analyzed assignments."""
    if not ANALYZED_FILE.exists():
        print(f"❌ Error: {ANALYZED_FILE} not found.")
        return []
    with open(ANALYZED_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def _skip_sundays_backward(date: datetime) -> datetime:
    """Move the date backward to skip Sundays."""
    while date.weekday() == 6:  # 6 = Sunday
        date -= timedelta(days=1)
    return date


def _previous_workday(date: datetime) -> datetime:
    """Move one day backward, skipping Sundays."""
    date -= timedelta(days=1)
    return _skip_sundays_backward(date)


def _schedule_assignment_backward(due_date: datetime, num_blocks: int) -> List[datetime]:
    """
    Schedule blocks backward from the due date.

    Rules:
      - The due date itself is always a buffer (never schedule work on it).
      - For 1 block: place on the day before the due date.
      - For N blocks: place one per day working backward from (due_date - 1),
        inserting a buffer day after every 2 consecutive work days.
      - Sundays are always skipped (not counted as work or buffer days).

    Returns a list of dates for each block, ordered by date (earliest first).
    """
    if num_blocks == 0:
        return []

    # Start placing from the day before the due date
    cursor = _previous_workday(due_date)

    placed = []
    consecutive_work = 0

    for _ in range(num_blocks):
        # Place a block on the current cursor day
        placed.append(cursor)
        consecutive_work += 1

        # If we've placed 2 consecutive work days and still have more blocks,
        # skip a buffer day before continuing
        if consecutive_work >= 2 and len(placed) < num_blocks:
            cursor = _previous_workday(cursor)  # buffer day (skipped)
            consecutive_work = 0

        # Move to the previous workday for the next block
        if len(placed) < num_blocks:
            cursor = _previous_workday(cursor)

    # Return in chronological order (earliest first)
    placed.reverse()
    return placed


def generate_blueprint(ref_date: datetime = None, data: List[Dict] = None):
    """
    Generate the day-by-day plan using backward-from-due-date scheduling.
    """
    if data is None:
        data = load_data()

    if ref_date is None:
        ref_date = datetime.now()

    blueprint = defaultdict(list)

    for item in data:
        if "error" in item and item["error"]:
            print(f"  ⏭ Skipping {item.get('originalTitle')} due to error: {item['error']}")
            continue
            
        if item.get("skipFromUI"):
            print(f"  ⏭ Skipping {item.get('originalTitle')} (skipFromUI=True)")
            continue

        due_str = item.get("dueDate")
        if not due_str:
            print(f"  ⏭ Skipping {item.get('originalTitle')} (No Due Date)")
            continue

        due_dt = datetime.strptime(due_str[:10], "%Y-%m-%d")
        print(f"  ⚙ Processing {item.get('originalTitle')} (Due {due_str[:10]})")

        # Generate a stable ID if missing
        original_title = item.get("originalTitle", item.get("realWork", "Unknown"))
        course_name = item.get("courseName", "Unknown")
        item_id = item.get("id") or hashlib.md5(
            f"{course_name}{original_title}".encode()
        ).hexdigest()[:8]

        task_type = item.get("type", "study")

        # Get time blocks from the analyzed data
        blocks = item.get("timeBlocks", [])
        if blocks:
            # Multi-block assignment
            num_blocks = len(blocks)
            scheduled_dates = _schedule_assignment_backward(due_dt, num_blocks)

            for idx, (block, sched_date) in enumerate(zip(blocks, scheduled_dates)):
                date_str = sched_date.strftime("%Y-%m-%d")
                blueprint[date_str].append({
                    "id": item_id,
                    "task": f"{item.get('realWork', original_title)}: {block.get('title', 'Work')}",
                    "original": original_title,
                    "reasoning": item.get("reasoning", ""),
                    "hours": block.get("hours", 1.0),
                    "course": course_name,
                    "type": task_type,
                    "due": due_str[:10],
                    "blockIndex": idx + 1,
                    "totalBlocks": num_blocks,
                })
        else:
            # Single task — estimate hours to decide block count
            total_hours = item.get("estimatedHours", 1.0)

            if total_hours <= 3.0:
                # Fits in one sitting — place on the day before due date
                scheduled_dates = _schedule_assignment_backward(due_dt, 1)
                date_str = scheduled_dates[0].strftime("%Y-%m-%d")
                blueprint[date_str].append({
                    "id": item_id,
                    "task": item.get("realWork", original_title),
                    "original": original_title,
                    "reasoning": item.get("reasoning", ""),
                    "hours": total_hours,
                    "course": course_name,
                    "type": task_type,
                    "due": due_str[:10],
                    "blockIndex": 1,
                    "totalBlocks": 1,
                })
            else:
                # Break into ~3h blocks
                remaining = total_hours
                block_list = []
                while remaining > 0:
                    block_hours = min(3.0, remaining)
                    block_list.append(block_hours)
                    remaining -= block_hours

                num_blocks = len(block_list)
                scheduled_dates = _schedule_assignment_backward(due_dt, num_blocks)

                for idx, (hours, sched_date) in enumerate(zip(block_list, scheduled_dates)):
                    date_str = sched_date.strftime("%Y-%m-%d")
                    work_label = item.get("realWork", original_title)
                    blueprint[date_str].append({
                        "id": item_id,
                        "task": f"{work_label} (Part {idx + 1}/{num_blocks})",
                        "original": original_title,
                        "reasoning": item.get("reasoning", ""),
                        "hours": hours,
                        "course": course_name,
                        "type": task_type,
                        "due": due_str[:10],
                        "blockIndex": idx + 1,
                        "totalBlocks": num_blocks,
                    })

    # Sort blueprint by date
    sorted_blueprint = dict(sorted(blueprint.items()))

    # Print summary
    total_hours = sum(
        t["hours"] for tasks in sorted_blueprint.values() for t in tasks
    )
    print(f"\n📊 TOTAL SCHEDULED: {round(total_hours, 1)}h across {len(sorted_blueprint)} days")

    for date_str in sorted(sorted_blueprint.keys()):
        tasks = sorted_blueprint[date_str]
        day_total = sum(t["hours"] for t in tasks)
        dt = datetime.strptime(date_str, "%Y-%m-%d")
        print(f"\n{dt.strftime('%A (%b %d)')}: {round(day_total, 1)}h")
        for t in tasks:
            print(f"  - [{t['course']}] {t['task']} ({t['hours']}h)")

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(sorted_blueprint, f, indent=2)
    print(f"\n💾 Blueprint saved to {OUTPUT_FILE}")

    return sorted_blueprint


if __name__ == "__main__":
    generate_blueprint()
