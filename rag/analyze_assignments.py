"""
rag/analyze_assignments.py — AI Engine for assignment decomposition.

This script:
1. Loads raw assignments from course_content.json.
2. For each assignment, retrieves top RAG context from ChromaDB.
3. Asks Gemini Flash to identify the "Real Work" and time estimates.
4. Outputs analyzed_assignments.json.
"""

import json
import os
import time
from pathlib import Path
from typing import List, Dict, Optional
from concurrent.futures import ThreadPoolExecutor

from google import genai
from dotenv import load_dotenv
load_dotenv()

# Import from Phase 1
from embed_content import query_chunks, stitch_full_fragments

# Config
CONTENT_FILE = Path(__file__).parent.parent / "experiments" / "super_scraper" / "course_content.json"
OUTPUT_FILE = Path(__file__).parent / "analyzed_assignments.json"
LLM_MODEL = "models/gemini-2.5-flash"


def load_raw_assignments() -> List[Dict]:
    """Load only the 'assignment' type fragments from the unified content."""
    if not CONTENT_FILE.exists():
        print(f"❌ Error: {CONTENT_FILE} not found at {CONTENT_FILE}")
        return []

    with open(CONTENT_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)

    # course_content.json is a list of courses, each with a 'fragments' list
    assignments = []
    for course in data:
        course_name = course.get("courseName", "Unknown Course")
        for frag in course.get("fragments", []):
            is_ls_assignment = frag.get("type") == "assignment"
            
            # Canvas labels assignments as 'module_item' with specific metadata
            is_canvas_assignment = (
                frag.get("type") == "module_item" and 
                frag.get("metadata", {}).get("itemType") in ["Assignment", "Quiz"]
            )

            if is_ls_assignment or is_canvas_assignment:
                # Ensure courseName is attached for context
                frag["courseName"] = course_name
                assignments.append(frag)
    return assignments

def analyze_single_assignment(assignment: Dict) -> Dict:
    """
    Given one raw assignment, retrieve context and ask Ollama to analyze it.
    """
    title = assignment.get("title", "Untitled")
    course = assignment.get("courseName", "Unknown Course")
    desc = assignment.get("text", "")
    fragment_id = assignment.get("metadata", {}).get("fragment_id", "")
    due_date = assignment.get("metadata", {}).get("dueDate", None)

    print(f"🧐 Analyzing: [{course}] {title}...")

    # 1. Retrieve RAG context
    # We query by the title + course for better alignment
    query_text = f"Course: {course}. Assignment: {title}. Details: {desc[:200]}"
    hits = query_chunks(query_text, n_results=5)
    fragments = stitch_full_fragments(hits)

    context_str = "\n\n".join([
        f"--- Source: {f['title']} ({f['type']}) ---\n{f['text']}"
        for f in fragments
    ])

    # 2. Design the Prompt
    prompt = f"""You are a former BYU student who has taken these classes. 
    Your goal is to look at each assignment and determine the ACTUAL WORK 
    required in order to help the students this semester understand how 
    much work they will need to put in and when. This will be used to estimate the time 
    spent on each assignment each week in the semser.

ASSIGNMENT:
Title: {title}
Course: {course}
Raw description: {desc}
Explicit Due Date: {due_date if due_date else "Not provided in metadata"}

RELEVANT COURSE CONTEXT (from syllabus, pages, modules):
{context_str}

TASK:
1. Identify the 'realWork': What is the primary physical/mental action? (e.g., "Read Chapter 4" vs "Take Exam")
2. Estimate 'estimatedHours': Total time for a student of average ability.
3. Activities are broken into time blocks that are 1 to 3 hours long usually. Each class would in general have at most one time block per day. Some learning activities need to be broken down across multiple days. Activities ignore reporting attendance, quick quizzes, surveys, or administrative tasks that take a few minutes. Activities focus on the one hour or larger work must be done in a week for a course. Activities help a student be ready for due dates, quizzes, and exams. They are segmented into high level time blocks for larger activities like a term paper, or a requirement to spend "n" hours studying. Activities are the work a successful student will do in the week for their course. Activities are more about learning and working.
4. Classify 'type': 'study' (preparation), 'completion' (it's the core deliverable), or 'admin' (quick form).
5. Detect 'targetWeek': Which week does this specific item belong in or start in?
6. Logic Check: Some items are a quick quiz or report, but the time is really in the studying, or working and learning. The time-blocks should talk about just the work or learning.
7. Identify 'dueDate': Based on the explicit due date above or the context, return the due date in YYYY-MM-DD format. If only a week is mentioned, use the Friday of that week (where Week 1 starts Jan 7, 2026).

OUTPUT FORMAT:
Return an array of JSON in this format (one for each realWork activity)
[{{
  "realWork": "string",
  "estimatedHours": float,
  "type": "study" | "completion" | "admin",
  "timeBlocks": [
    {{ "title": "string", "hours": float }}
  ],
  "targetWeek": int,
  "dueDate": "YYYY-MM-DD",
  "skipFromUI": boolean
}},...]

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
        analysis["id"] = fragment_id
        
        # Priority: If AI returned a dueDate use it, otherwise fallback to raw metadata if AI missed it
        if "dueDate" not in analysis or not analysis["dueDate"]:
            analysis["dueDate"] = due_date[:10] if due_date else None
        
        return analysis
    except Exception as e:
        print(f"   ❌ Error analyzing {title}: {e}")
        return { "error": str(e), "originalTitle": title }

def analyze_all():
    """Loop through all assignments and analyze them in parallel."""
    print("🧠 Starting High-Power Cloud Analysis...")
    t0 = time.time()
    
    # 0. Warm up the database (Avoid race condition in threads)
    from embed_content import get_collection
    print("🗄️  Warming up database collection...")
    get_collection()

    # 1. Load assignments
    all_assignments = load_raw_assignments()
    print(f"📋 Found {len(all_assignments)} assignments to analyze.")

    # 2. Parallel Process
    # We use 10 concurrent workers; with Gemini 1.5 Pro on a budget,
    # this will finish in seconds.
    results = []
    with ThreadPoolExecutor(max_workers=10) as executor:
        results = list(executor.map(analyze_single_assignment, all_assignments))

    # 3. Save Results
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    
    t_total = time.time() - t0
    print(f"\n✅ Analysis COMPLETE in {t_total:.1f}s")
    print(f"💾 Results saved to {OUTPUT_FILE}")

if __name__ == "__main__":
    import fire

    def test_one(title_fragment: str):
        """Test analysis on the first assignment matching the fragment."""
        all_assignments = load_raw_assignments()
        target = next((a for a in all_assignments if title_fragment.lower() in a["title"].lower()), None)

        if not target:
            print(f"❌ Assignment matching '{title_fragment}' not found.")
            return

        result = analyze_single_assignment(target)
        print("\n✨ ANALYSIS RESULT:")
        print(json.dumps(result, indent=2))

    fire.Fire({
        "test": test_one,
        "all": analyze_all
    })
