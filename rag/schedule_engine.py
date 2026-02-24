"""
rag/schedule_engine.py — Phase 3: Scheduling Engine

Piece 1: Time Budget Calculator
Logic: 
1. Identify assignments due in a specific week (Mon-Sat).
2. Sum their AI-estimated 'estimatedHours'.
3. Calculate the 'Daily Budget' (Weekly Total / 6).
"""

import json
import hashlib
from datetime import datetime, timedelta
from pathlib import Path
from typing import List, Dict

# ── Config ──────────────────────────────────────────────────────────────────
DIR = Path(__file__).parent
ANALYZED_FILE = DIR / "analyzed_assignments.json"
OUTPUT_FILE = DIR / "blueprint.json"

# Semester boundaries (User decision: Jan 7 - April 22)
SEMESTER_START = datetime(2026, 1, 7)
SEMESTER_END   = datetime(2026, 4, 22)

# User Decisions from Piece 1 review:
BUSY_DAY_THRESHOLD = 6.0   # Warn if day > 6h

def load_data() -> List[Dict]:
    """Load the analyzed assignments."""
    if not ANALYZED_FILE.exists():
        print(f"❌ Error: {ANALYZED_FILE} not found.")
        return []
    with open(ANALYZED_FILE, "r", encoding="utf-8") as f:
        return json.load(f)

def get_week_boundaries(ref_date: datetime) -> (datetime, datetime):
    """Mon-Sat week boundaries for the given date."""
    monday = ref_date - timedelta(days=ref_date.weekday())
    saturday = monday + timedelta(days=5)
    monday = monday.replace(hour=0, minute=0, second=0, microsecond=0)
    saturday = saturday.replace(hour=23, minute=59, second=59, microsecond=999999)
    return monday, saturday

def calculate_urgency(item: Dict, now: datetime) -> float:
    """
    Priority Formula: estimated_hours / available_hours_until_due
    Score >= 1.0 means it's 'On Fire'.
    """
    due_str = item.get("dueDate")
    if not due_str: return 0.0
    
    due_dt = datetime.strptime(due_str[:10], "%Y-%m-%d")
    # Add time to due_dt for more accurate 'on fire' calculation if needed
    due_dt = due_dt.replace(hour=23, minute=59)
    
    time_left = due_dt - now
    hours_left = max(0.1, time_left.total_seconds() / 3600.0)
    
    return item.get("estimatedHours", 0.0) / hours_left

def generate_blueprint(ref_date: datetime = None):
    """
    Piece 2: Generate the day-by-day plan for the current week.
    """
    if ref_date is None:
        ref_date = datetime.now()
        if ref_date < SEMESTER_START or ref_date > SEMESTER_END:
            ref_date = datetime(2026, 2, 23)
            
    mon, sat = get_week_boundaries(ref_date)
    data = load_data()
    
    # 1. Filter and compute urgency
    week_tasks = []
    for item in data:
        if "error" in item or item.get("skipFromUI"): continue
        due_str = item.get("dueDate")
        if not due_str: continue
        
        due_dt = datetime.strptime(due_str[:10], "%Y-%m-%d")
        if mon <= due_dt <= sat:
            # Urgency is the same for all sub-tasks of the same parent
            # Generate a stable ID if missing
            if not item.get("id"):
                item["id"] = hashlib.md5(f"{item['courseName']}{item['originalTitle']}".encode()).hexdigest()[:8]
            
            urgency = calculate_urgency(item, mon)
            
            blocks = item.get("timeBlocks", [])
            if blocks:
                total_blocks = len(blocks)
                for idx, b in enumerate(blocks):
                    sub_item = item.copy()
                    sub_item["realWork"] = f"{item.get('realWork', item['originalTitle'])}: {b.get('title', 'Work')}"
                    sub_item["estimatedHours"] = b.get("hours", 1.0)
                    sub_item["urgency"] = urgency
                    sub_item["blockIndex"] = idx + 1
                    sub_item["totalBlocks"] = total_blocks
                    week_tasks.append(sub_item)
            else:
                item["urgency"] = urgency
                item["blockIndex"] = 1
                item["totalBlocks"] = 1
                week_tasks.append(item)
            
    # 2. Sort by urgency (On-fire tasks first)
    week_tasks.sort(key=lambda x: x["urgency"], reverse=True)
    
    # 3. Calculate Uniform Daily Target (Total / 6)
    total_weekly_hours = sum(t.get("estimatedHours", 0.0) for t in week_tasks)
    daily_target = total_weekly_hours / 6.0
    
    # 4. Place tasks (Deadline-Aware, Uniform Smooth)
    blueprint = defaultdict(list)
    day_totals = defaultdict(float)
    
    for item in week_tasks:
        hours = item.get("estimatedHours", 0.0)
        task_name = item.get("realWork", item["originalTitle"])
        task_type = item.get("type", "study")
        due_str = item.get("dueDate")
        due_dt = datetime.strptime(due_str[:10], "%Y-%m-%d")
        
        # Determine day search order based on user decision (C):
        # Study -> Search Mon -> Due_Date
        # Completion -> Search Due_Date -> Mon
        if task_type == "study":
            # Search Mondays and Tuesdays first
            day_range = range(6) # 0 to 5 (Mon-Sat)
        else:
            # Search Saturdays and Fridays first (backwards from due date)
            # Find the index of the due date in our Mon-Sat range (0-5)
            # mon is Monday (0). if due is Wed (2), we search 2, 1, 0.
            due_offset = (due_dt - mon).days
            due_offset = min(5, max(0, due_offset)) # Clamp to Mon-Sat
            day_range = range(due_offset, -1, -1)
            
        placed = False
        for day_offset in day_range:
            target_date = mon + timedelta(days=day_offset)
            date_str = target_date.strftime("%Y-%m-%d")
            
            # 1. Respect the due date (Don't schedule after it)
            if target_date > due_dt:
                continue
            
            # 2. Daily target cap (Uniform Smooth)
            if day_totals[date_str] + hours <= daily_target + 0.5:
                blueprint[date_str].append({
                    "id": item.get("id", "unk"),
                    "task": task_name,
                    "original": item.get("originalTitle", ""),
                    "reasoning": item.get("reasoning", ""),
                    "hours": hours,
                    "course": item["courseName"],
                    "urgency": round(item["urgency"], 2),
                    "type": task_type,
                    "due": due_str,
                    "blockIndex": item.get("blockIndex", 1),
                    "totalBlocks": item.get("totalBlocks", 1)
                })
                day_totals[date_str] += hours
                placed = True
                break
        
        if not placed:
            # If no day is under target, put it on the current emptiest day
            # that is NOT after the due date.
            valid_days = [mon + timedelta(days=i) for i in range(6) if (mon + timedelta(days=i)) <= due_dt]
            if not valid_days: # Fallback just in case due date is before Monday
                valid_days = [mon]
            
            best_day = min(valid_days, key=lambda d: day_totals[d.strftime("%Y-%m-%d")])
            best_day_str = best_day.strftime("%Y-%m-%d")
            
            blueprint[best_day_str].append({
                "id": item.get("id", "unk"),
                "task": task_name,
                "original": item.get("originalTitle", ""),
                "reasoning": item.get("reasoning", ""),
                "hours": hours,
                "course": item["courseName"],
                "urgency": round(item["urgency"], 2),
                "type": task_type,
                "due": due_str,
                "blockIndex": item.get("blockIndex", 1),
                "totalBlocks": item.get("totalBlocks", 1)
            })
            day_totals[best_day_str] += hours

    # 5. Print and Save
    print(f"\n📊 WEEKLY TOTAL: {round(total_weekly_hours, 1)}h")
    print(f"🎯 TARGET LOAD:  {round(daily_target, 2)}h/day")
    print(f"\n📅 DAILY BLUEPRINT ({mon.strftime('%b %d')} - {sat.strftime('%b %d')})")

    for day_offset in range(6):
        d = mon + timedelta(days=day_offset)
        ds = d.strftime("%Y-%m-%d")
        total = day_totals[ds]
        status = "🔥 BUSY DAY" if total >= BUSY_DAY_THRESHOLD else "✅"
        print(f"\n{d.strftime('%A (%b %d)')}: {round(total, 1)}h {status}")
        for t in blueprint[ds]:
            print(f"  - [{t['course']}] {t['task']} ({t['hours']}h)")

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(blueprint, f, indent=2)
    print(f"\n💾 Blueprint saved to {OUTPUT_FILE}")

if __name__ == "__main__":
    from collections import defaultdict
    generate_blueprint()
