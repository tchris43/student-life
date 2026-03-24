"""
rag/analyze_assignments.py — AI Engine for assignment decomposition.

This script:
1. Loads assignments from Michael's scraper output (*_canvas.json, *_ls.json).
2. For each assignment, retrieves top RAG context from ChromaDB.
3. Sends each assignment + context + rubric to Gemini for time estimation.
4. Outputs analyzed_assignments.json for the scheduling engine.

Usage:
    python rag/analyze_assignments.py all       # analyze all assignments
    python rag/analyze_assignments.py test "Redis"  # test one assignment
"""

import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
load_dotenv()

from google import genai

sys.path.insert(0, os.path.dirname(__file__))
from embed_content import (
    query_chunks,
    stitch_full_fragments,
    _find_latest_scraper_output,
    _format_rubric,
)

# Config
DIR = Path(__file__).parent
OUTPUT_FILE = DIR / "analyzed_assignments.json"
LLM_MODEL = "models/gemini-2.5-flash"


def load_raw_assignments(scraper_output_dir: Path = None) -> List[Dict]:
    """Load all assignments from Michael's scraper output."""
    if scraper_output_dir is None:
        scraper_output_dir = _find_latest_scraper_output()

    print(f"📂 Loading assignments from: {scraper_output_dir.name}")

    course_files = [
        f for f in scraper_output_dir.glob("*.json")
        if not f.name.endswith("_enumeration.json")
    ]

    all_assignments = []
    for course_file in course_files:
        data = json.loads(course_file.read_text(encoding="utf-8"))
        course_name = data.get("course", "Unknown")
        course_id = data.get("courseId", data.get("courseID", ""))
        platform = data.get("platform", "unknown")
        syllabus_text = data.get("syllabus", {}).get("text", "")

        for a in data.get("assignments", []):
            a["courseName"] = course_name
            a["courseId"] = str(course_id)
            a["platform"] = platform
            a["syllabus_text"] = syllabus_text
            # Normalize due date field name
            due = a.get("dueDate")
            if due and "T" in str(due):
                a["dueDate"] = due[:10]  # Keep just YYYY-MM-DD
            elif due and " " in str(due):
                a["dueDate"] = due[:10]
            a["title"] = a.get("name", "Untitled")
            a["text"] = a.get("description", "")
            all_assignments.append(a)

    print(f"   📋 {len(all_assignments)} total assignments across {len(course_files)} courses")
    return all_assignments


def analyze_single_assignment(assignment: Dict) -> Dict:
    """
    Given one assignment, retrieve RAG context and ask Gemini to analyze it.
    """
    title = assignment.get("title", "Untitled")
    course = assignment.get("courseName", "Unknown Course")
    desc = assignment.get("text", "")
    due_date = assignment.get("dueDate")
    rubric = assignment.get("rubric")
    rubric_text = _format_rubric(rubric) if rubric else "No rubric available"
    points = assignment.get("points", 0)
    category = assignment.get("category", "")

    print(f"🧐 Analyzing: [{course}] {title}...")

    # 1. Retrieve RAG context
    query_text = f"Course: {course}. Assignment: {title}. Details: {desc[:200]}"
    hits = query_chunks(query_text, n_results=5)
    fragments = stitch_full_fragments(hits)

    context_str = "\n\n".join([
        f"--- Source: {f['title']} ({f['type']}) ---\n{f['text']}"
        for f in fragments
    ])

    # 2. Build the prompt
    prompt = f"""You are a former BYU student who has taken these classes. 
    Your goal is to look at each assignment and determine the ACTUAL WORK 
    required in order to help the students this semester understand how 
    much work they will need to put in and when. This will be used to estimate the time 
    spent on each assignment each week in the semester.

ASSIGNMENT:
Title: {title}
Course: {course}
Category: {category}
Points: {points}
Raw description: {desc}
Explicit Due Date: {due_date if due_date else "Not provided in metadata"}

RUBRIC:
{rubric_text}

RELEVANT COURSE CONTEXT (from syllabus, pages, modules):
{context_str}

TASK:
1. Identify the 'realWork': What is the primary physical/mental action? (e.g., "Read Chapter 4" vs "Take Exam")
2. Estimate 'estimatedHours': Total time for a student of average ability. Use the rubric to gauge complexity.
3. Activities are broken into time blocks that are 1 to 3 hours long usually. Each class would in general have at most one time block per day. Some learning activities need to be broken down across multiple days. Activities ignore reporting attendance, quick quizzes, surveys, or administrative tasks that take a few minutes. Activities focus on the one hour or larger work must be done in a week for a course. Activities help a student be ready for due dates, quizzes, and exams. They are segmented into high level time blocks for larger activities like a term paper, or a requirement to spend "n" hours studying. Activities are the work a successful student will do in the week for their course. Activities are more about learning and working.
4. Classify 'type': 'study' (preparation), 'completion' (it's the core deliverable), or 'admin' (quick form).
5. Detect 'targetWeek': Which week does this specific item belong in or start in?
6. Logic Check: Some items are a quick quiz or report, but the time is really in the studying, or working and learning. The time-blocks should talk about just the work or learning.
7. Identify 'dueDate': Based on the explicit due date above or the context, return the due date in YYYY-MM-DD format. If only a week is mentioned, use the Friday of that week (where Week 1 starts Jan 7, 2026).

OUTPUT FORMAT:
Return a JSON object in this format:
{{
  "realWork": "string",
  "estimatedHours": float,
  "type": "study" | "completion" | "admin",
  "timeBlocks": [
    {{ "title": "string", "hours": float }}
  ],
  "targetWeek": int,
  "dueDate": "YYYY-MM-DD",
  "skipFromUI": boolean
}}

JSON RESPONSE:"""

    try:
        api_key = os.environ.get("GOOGLE_API_KEY")
        client = genai.Client(api_key=api_key)

        response = client.models.generate_content(
            model=LLM_MODEL,
            contents=prompt,
            config={
                'response_mime_type': 'application/json',
            }
        )
        analysis = json.loads(response.text)
        
        # Merge back some original metadata
        analysis["originalTitle"] = title
        analysis["courseName"] = course
        analysis["id"] = assignment.get("courseId", "")
        
        # Priority: If AI returned a dueDate use it, otherwise fallback to raw metadata
        if "dueDate" not in analysis or not analysis["dueDate"]:
            analysis["dueDate"] = due_date[:10] if due_date else None
        
        return analysis
    except Exception as e:
        print(f"   ❌ Error analyzing {title}: {e}")
        return { "error": str(e), "originalTitle": title }


def analyze_all() -> None:
    """Loop through all assignments and analyze them in parallel."""
    assignments = load_raw_assignments()
    
    # Filter out assignments that are likely admin/noise
    meaningful = [
        a for a in assignments
        if a.get("text", "").strip() or a.get("rubric")
    ]
    print(f"   🎯 {len(meaningful)} assignments have descriptions or rubrics (filtering from {len(assignments)})")
    
    results = []
    errors = 0
    
    with ThreadPoolExecutor(max_workers=3) as executor:
        futures = {executor.submit(analyze_single_assignment, a): a for a in meaningful}
        
        for future in as_completed(futures):
            result = future.result()
            results.append(result)
            if "error" in result:
                errors += 1
            time.sleep(0.5)  # Rate limit

    # Also include assignments without descriptions as admin items
    for a in assignments:
        if a not in meaningful:
            results.append({
                "originalTitle": a.get("title", ""),
                "courseName": a.get("courseName", ""),
                "dueDate": a.get("dueDate"),
                "estimatedHours": 0.25,
                "type": "admin",
                "skipFromUI": True,
                "realWork": a.get("title", ""),
                "timeBlocks": [],
            })

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    
    print(f"\n✅ Analyzed {len(results)} assignments ({errors} errors)")
    print(f"💾 Saved to {OUTPUT_FILE}")


if __name__ == "__main__":
    import fire

    def test_one(title_fragment: str):
        """Test analysis on the first assignment matching the fragment."""
        all_assignments = load_raw_assignments()
        target = next(
            (a for a in all_assignments if title_fragment.lower() in a["title"].lower()),
            None,
        )
        if not target:
            print(f"Could not find assignment: {title_fragment}")
            return
        
        result = analyze_single_assignment(target)
        print(json.dumps(result, indent=2, ensure_ascii=False))

    fire.Fire({
        "test": test_one,
        "all": analyze_all,
    })
