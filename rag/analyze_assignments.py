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

from dotenv import load_dotenv
load_dotenv()

import ollama

# Import from Phase 1
from embed_content import query_chunks, stitch_full_fragments

# Config
CONTENT_FILE = Path(__file__).parent.parent / "course_content.json"
OUTPUT_FILE = Path(__file__).parent / "analyzed_assignments.json"
LLM_MODEL = "llama3.2"


def load_raw_assignments() -> List[Dict]:
    """Load only the 'assignment' type fragments from the unified content."""
    if not CONTENT_FILE.exists():
        print(f"❌ Error: {CONTENT_FILE} not found.")
        return []

    with open(CONTENT_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)

    # course_content.json is a list of fragments
    assignments = [f for f in data if f.get("type") == "assignment"]
    return assignments

def analyze_single_assignment(assignment: Dict) -> Dict:
    """
    Given one raw assignment, retrieve context and ask Ollama to analyze it.
    """
    title = assignment.get("title", "Untitled")
    course = assignment.get("courseName", "Unknown Course")
    desc = assignment.get("text", "")
    fragment_id = assignment.get("metadata", {}).get("fragment_id", "")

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
    prompt = f"""You are a former BYU student who has taken these classes. Your goal is to look at an assignment and determine the ACTUAL WORK required in order
    to help the students this semester understand how much work they will need to put in and when.

ASSIGNMENT:
Title: {title}
Course: {course}
Raw description: {desc}

RELEVANT COURSE CONTEXT (from syllabus, pages, modules):
{context_str}

TASK:
1. Identify the 'realWork': What is the primary physical/mental action? (e.g., "Read Chapter 4" vs "Take Exam")
2. Estimate 'estimatedHours': Total time for a student of average ability.
3. IF takes longer than one sitting (3 hours) THEN Break down into 'timeBlocks': 2-5 sub-tasks with their own estimates.
4. Classify 'type': 'study' (preparation), 'completion' (it's the core deliverable), or 'admin' (quick form).
5. Detect 'targetWeek': Which week does this specific item belong in or start in?
6. Logic Check: If the context shows this is just a submission placeholder for a multi-hour task (like an interview or exam), the 'realWork' should reflect the task, not the submission.

OUTPUT FORMAT:
Return ONLY a JSON object exactly like this:
{{
  "realWork": "string",
  "estimatedHours": float,
  "type": "study" | "completion" | "admin",
  "timeBlocks": [
    {{ "title": "string", "hours": float }}
  ],
  "targetWeek": int,
  "skipFromUI": boolean
}}

JSON RESPONSE:"""

    try:
        # Use Local LLM (Ollama) with JSON format mode
        response = ollama.generate(
            model=LLM_MODEL, 
            prompt=prompt,
            format="json"
        )
        analysis = json.loads(response['response'])
        
        # Merge back some original metadata
        analysis["originalTitle"] = title
        analysis["courseName"] = course
        analysis["id"] = fragment_id
        
        return analysis
    except Exception as e:
        print(f"   ❌ Error analyzing {title}: {e}")
        return {{ "error": str(e), "originalTitle": title }}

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
    })
